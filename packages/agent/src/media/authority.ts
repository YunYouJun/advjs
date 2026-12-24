import type { MediaJobAdmissionDecision, MediaJobAdmissionRequest, MediaJobAdmissionState } from './contracts'
import { DEFAULT_VERIFIER_ROOT, isSafeVerifierReadPath, isSafeVerifierWritePath } from '../verifier/paths'
import { deepFreezeMedia, MediaLifecycleError, readNonEmptyString, readNonNegativeInt } from './contracts'

export const JOINT_AUTHORITY_TOOLS = Object.freeze([
  'read-project',
  'edit-story',
  'edit-character',
  'edit-project',
  'stage-media',
  'adopt-media',
  'adopt-voice-take',
  'edit-voice-settings',
  'run-verifier',
  'dispatch-media-job',
] as const)
export type JointAuthorityTool = typeof JOINT_AUTHORITY_TOOLS[number]

export const JOINT_AUTHORITY_ARTIFACT_KINDS = Object.freeze([
  'story',
  'character',
  'project',
  'media-image',
  'media-voice-take',
  'voice-settings',
  'verification-report',
  'advisory',
] as const)
export type JointAuthorityArtifactKind = typeof JOINT_AUTHORITY_ARTIFACT_KINDS[number]

export const JOINT_HOST_CAPABILITIES = Object.freeze([
  'read-source',
  'create-source',
  'modify-source',
  'delete-source',
  'catalog-media',
  'voice-take',
  'voice-settings',
  'media-staging',
  'candidate-preview',
  'managed-media-dispatch',
] as const)
export type JointHostCapability = typeof JOINT_HOST_CAPABILITIES[number]

export interface JointAuthorityRequest {
  /** Registered server capability ID or `'manual-import'` for offline author imports. */
  readonly capability: string
  /** Optional authoritative allowlist of capabilities enabled by the server. */
  readonly allowedCapabilities?: readonly string[]
  readonly tool: JointAuthorityTool
  readonly artifactKind: JointAuthorityArtifactKind
  readonly paths: readonly string[]
  readonly root?: string
  readonly hostCapabilities: readonly JointHostCapability[]
}

export interface JointAuthorityDecision {
  readonly allowed: boolean
  readonly requiredHostCapabilities: readonly JointHostCapability[]
  readonly missingHostCapabilities: readonly JointHostCapability[]
  readonly deniedReason?: string
}

const TOOL_ALLOWED_ARTIFACTS: Readonly<Record<JointAuthorityTool, readonly JointAuthorityArtifactKind[]>> = Object.freeze({
  'read-project': Object.freeze(['advisory', 'verification-report'] as const),
  'edit-story': Object.freeze(['story'] as const),
  'edit-character': Object.freeze(['character'] as const),
  'edit-project': Object.freeze(['project', 'story', 'character'] as const),
  'stage-media': Object.freeze(['media-image', 'media-voice-take'] as const),
  'adopt-media': Object.freeze(['media-image'] as const),
  'adopt-voice-take': Object.freeze(['media-voice-take'] as const),
  'edit-voice-settings': Object.freeze(['voice-settings'] as const),
  'run-verifier': Object.freeze(['verification-report'] as const),
  'dispatch-media-job': Object.freeze(['media-image', 'media-voice-take'] as const),
})

const READ_ONLY_TOOLS = new Set<JointAuthorityTool>(['read-project', 'run-verifier'])
const VOICE_SETTINGS_FILES = new Set(['audio/pronunciation.json', 'audio/voice-profiles.json'])

function relativeToRoot(path: string, root: string): string | undefined {
  const prefix = `${root}/`
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined
}

function isCatalogPath(path: string, root: string): boolean {
  if (path === 'assets.json')
    return true
  const rel = relativeToRoot(path, root)
  if (!rel)
    return false
  return rel === 'assets.json' || /^assets\/.+\.json$/.test(rel)
}

function isScenePath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && /^scenes\/[^/]+\.md$/.test(rel))
}

function isCharacterPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && /^characters\/[^/]+\.(?:character\.)?md$/.test(rel))
}

function isChapterPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && /^chapters\/.+\.(?:adv\.md|chapter\.json)$/.test(rel))
}

function isVoiceSettingsPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && VOICE_SETTINGS_FILES.has(rel))
}

function isVoiceLedgerPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return rel === 'audio/voice-ledger.json'
}

/**
 * Derive host capabilities required for a given tool, artifact kind, and path set.
 * Replaces legacy partner-name lookups with orthogonal capability × tool × path × artifact × host checks (S6).
 */
export function deriveRequiredHostCapabilities(input: {
  tool: JointAuthorityTool
  artifactKind: JointAuthorityArtifactKind
  paths: readonly string[]
  root?: string
  operations?: Readonly<Record<string, 'create' | 'modify' | 'delete'>>
}): readonly JointHostCapability[] {
  const root = input.root ?? DEFAULT_VERIFIER_ROOT
  const needed = new Set<JointHostCapability>()

  if (READ_ONLY_TOOLS.has(input.tool)) {
    needed.add('read-source')
    if (input.tool === 'run-verifier')
      needed.add('candidate-preview')
    return Object.freeze([...needed].sort())
  }

  if (input.tool === 'stage-media')
    needed.add('media-staging')
  if (input.tool === 'dispatch-media-job') {
    needed.add('managed-media-dispatch')
    needed.add('media-staging')
  }

  if (input.artifactKind === 'media-image')
    needed.add('catalog-media')
  if (input.artifactKind === 'media-voice-take') {
    needed.add('catalog-media')
    needed.add('voice-take')
  }
  if (input.artifactKind === 'voice-settings')
    needed.add('voice-settings')
  if (input.artifactKind === 'story')
    needed.add('candidate-preview')

  for (const path of input.paths) {
    const op = input.operations?.[path] ?? 'modify'
    if (op === 'create')
      needed.add('create-source')
    else if (op === 'delete')
      needed.add('delete-source')
    else
      needed.add('modify-source')

    if (isCatalogPath(path, root))
      needed.add('catalog-media')
    if (isVoiceLedgerPath(path, root))
      needed.add('voice-take')
    if (isVoiceSettingsPath(path, root))
      needed.add('voice-settings')
  }

  return Object.freeze([...needed].sort())
}

function validateToolPathScope(
  tool: JointAuthorityTool,
  artifactKind: JointAuthorityArtifactKind,
  path: string,
  root: string,
): string | undefined {
  if (READ_ONLY_TOOLS.has(tool)) {
    return isSafeVerifierReadPath(path, root)
      ? undefined
      : `Read path is not allowed: ${path}`
  }

  if (!isSafeVerifierWritePath(path, root))
    return `Write path is not allowed for ${tool}: ${path}`

  if (tool === 'edit-story') {
    return isChapterPath(path, root)
      ? undefined
      : `edit-story may only modify chapter files: ${path}`
  }
  if (tool === 'edit-character') {
    return isCharacterPath(path, root)
      ? undefined
      : `edit-character may only modify character files: ${path}`
  }
  if (tool === 'edit-voice-settings') {
    return isVoiceSettingsPath(path, root)
      ? undefined
      : `edit-voice-settings may only modify pronunciation or voice-profiles JSON: ${path}`
  }
  if (tool === 'adopt-media') {
    if (artifactKind !== 'media-image')
      return `adopt-media only accepts media-image artifacts, got ${artifactKind}`
    return isCatalogPath(path, root) || isScenePath(path, root)
      ? undefined
      : `adopt-media may only write catalog or scene binding files: ${path}`
  }
  if (tool === 'adopt-voice-take') {
    if (artifactKind !== 'media-voice-take')
      return `adopt-voice-take only accepts media-voice-take artifacts, got ${artifactKind}`
    return isCatalogPath(path, root) || isVoiceLedgerPath(path, root)
      ? undefined
      : `adopt-voice-take may only write catalog or voice-ledger files: ${path}`
  }
  if (tool === 'stage-media' || tool === 'dispatch-media-job') {
    return isCatalogPath(path, root) || isScenePath(path, root) || isVoiceLedgerPath(path, root) || isCharacterPath(path, root) || isChapterPath(path, root)
      ? undefined
      : `Path is outside media brief/staging scope: ${path}`
  }
  // edit-project allows validated writable project paths, except smuggling voice-take / media through generic edits without matching artifactKind
  if ((isCatalogPath(path, root) || isVoiceLedgerPath(path, root)) && artifactKind !== 'project')
    return `Generic artifact ${artifactKind} cannot write catalog or voice ledger: ${path}`
  if (isVoiceSettingsPath(path, root) && artifactKind !== 'project')
    return `Generic artifact ${artifactKind} cannot write voice settings: ${path}`
  return undefined
}

/**
 * Evaluate S6 joint authority across capability × tool × paths × artifactKind × hostCapabilities.
 */
export function evaluateJointAuthority(
  request: JointAuthorityRequest,
  operations?: Readonly<Record<string, 'create' | 'modify' | 'delete'>>,
): JointAuthorityDecision {
  const root = request.root ?? DEFAULT_VERIFIER_ROOT
  const requiredHostCapabilities = deriveRequiredHostCapabilities({
    tool: request.tool,
    artifactKind: request.artifactKind,
    paths: request.paths,
    root,
    operations,
  })
  const hostSet = new Set(request.hostCapabilities)
  const missingHostCapabilities = Object.freeze(
    requiredHostCapabilities.filter(cap => !hostSet.has(cap)),
  )

  if (!JOINT_AUTHORITY_TOOLS.includes(request.tool)) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Unknown tool: ${String(request.tool)}`,
    })
  }
  if (!JOINT_AUTHORITY_ARTIFACT_KINDS.includes(request.artifactKind)) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Unknown artifact kind: ${String(request.artifactKind)}`,
    })
  }
  if (typeof request.capability !== 'string' || !request.capability.trim()) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: 'Missing capability identifier',
    })
  }
  if (request.allowedCapabilities && request.capability !== 'manual-import' && !request.allowedCapabilities.includes(request.capability)) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Capability is not enabled by server allowlist: ${request.capability}`,
    })
  }
  if (!TOOL_ALLOWED_ARTIFACTS[request.tool].includes(request.artifactKind)) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Tool ${request.tool} cannot produce artifact kind ${request.artifactKind}`,
    })
  }
  if (!READ_ONLY_TOOLS.has(request.tool) && request.paths.length === 0) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Mutating tool ${request.tool} requires at least one validated target path`,
    })
  }
  for (const path of request.paths) {
    const scopeError = validateToolPathScope(request.tool, request.artifactKind, path, root)
    if (scopeError) {
      return deepFreezeMedia({
        allowed: false,
        requiredHostCapabilities,
        missingHostCapabilities,
        deniedReason: scopeError,
      })
    }
  }
  if (missingHostCapabilities.length > 0) {
    return deepFreezeMedia({
      allowed: false,
      requiredHostCapabilities,
      missingHostCapabilities,
      deniedReason: `Missing required host capabilities: ${missingHostCapabilities.join(', ')}`,
    })
  }
  return deepFreezeMedia({
    allowed: true,
    requiredHostCapabilities,
    missingHostCapabilities,
  })
}

export function assertJointAuthority(
  request: JointAuthorityRequest,
  operations?: Readonly<Record<string, 'create' | 'modify' | 'delete'>>,
): JointAuthorityDecision {
  const decision = evaluateJointAuthority(request, operations)
  if (!decision.allowed)
    throw new MediaLifecycleError('invalid_authority', decision.deniedReason ?? 'Joint authority denied')
  return decision
}

/**
 * Enforce account-level concurrency, budget, reconciliation, and feature-gate admission
 * for async media jobs. Manual imports and query/cancel/reconcile operations remain usable
 * even when new managed generation is disabled.
 */
export function evaluateMediaJobAdmission(
  state: MediaJobAdmissionState,
  request: MediaJobAdmissionRequest,
): MediaJobAdmissionDecision {
  try {
    readNonEmptyString(state.accountId, 'state.accountId')
    readNonEmptyString(state.applicationId, 'state.applicationId')
    readNonEmptyString(state.projectId, 'state.projectId')
    readNonEmptyString(request.accountId, 'request.accountId')
    readNonEmptyString(request.applicationId, 'request.applicationId')
    readNonEmptyString(request.projectId, 'request.projectId')
    readNonNegativeInt(state.activeJobCount, 'state.activeJobCount')
    readNonNegativeInt(state.maxConcurrentJobs, 'state.maxConcurrentJobs')
    readNonNegativeInt(state.availableMicroPoints, 'state.availableMicroPoints')
    readNonNegativeInt(state.reservedMicroPoints, 'state.reservedMicroPoints')
  }
  catch {
    return Object.freeze({ allowed: false, reason: 'invalid_request' })
  }

  if (state.accountId !== request.accountId
    || state.applicationId !== request.applicationId
    || state.projectId !== request.projectId) {
    return Object.freeze({ allowed: false, reason: 'boundary_mismatch' })
  }

  // Query, cancel, and reconcile MUST remain reachable when generation is disabled.
  if (request.operation !== 'dispatch')
    return Object.freeze({ allowed: true, reason: 'allowed' })

  // Manual imports never require managed generation or account budget admission.
  if (request.origin === 'manual-import')
    return Object.freeze({ allowed: true, reason: 'allowed' })

  if (request.origin !== 'managed-job')
    return Object.freeze({ allowed: false, reason: 'invalid_request' })

  if (!state.generationEnabled)
    return Object.freeze({ allowed: false, reason: 'generation_disabled' })

  if (state.hasReconcileRequired)
    return Object.freeze({ allowed: false, reason: 'reconcile_required' })

  if (state.maxConcurrentJobs <= 0 || state.activeJobCount >= state.maxConcurrentJobs)
    return Object.freeze({ allowed: false, reason: 'concurrency_limit' })

  const estimated = request.estimatedMicroPoints
  if (estimated !== undefined) {
    if (!Number.isSafeInteger(estimated) || estimated < 0)
      return Object.freeze({ allowed: false, reason: 'invalid_request' })
    if (estimated > state.availableMicroPoints)
      return Object.freeze({ allowed: false, reason: 'balance_insufficient' })
  }
  else if (state.availableMicroPoints <= 0) {
    return Object.freeze({ allowed: false, reason: 'balance_insufficient' })
  }

  return Object.freeze({ allowed: true, reason: 'allowed' })
}
