import type { MediaJobAdmissionDecision, MediaJobAdmissionRequest, MediaJobAdmissionState } from './contracts'
import { isSafeVerifierReadPath, isSafeVerifierWritePath } from '../verifier/paths'
import {
  deepFreezeMedia,
  MEDIA_ORIGIN_KINDS,
  MediaLifecycleError,
  normalizeStrictMediaRoot,
  readBoolean,
  readMember,
  readNonEmptyString,
  readNonNegativeInt,
  readPlainArray,
  readPlainRecord,
} from './contracts'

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
  'media-music',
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
  /** Authoritative allowlist of capabilities enabled by the server. Required for managed capabilities. */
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
  'stage-media': Object.freeze(['media-image', 'media-music', 'media-voice-take'] as const),
  'adopt-media': Object.freeze(['media-image', 'media-music'] as const),
  'adopt-voice-take': Object.freeze(['media-voice-take'] as const),
  'edit-voice-settings': Object.freeze(['voice-settings'] as const),
  'run-verifier': Object.freeze(['verification-report'] as const),
  'dispatch-media-job': Object.freeze(['media-image', 'media-music', 'media-voice-take'] as const),
})

/** Explicit capability → permitted tools mapping (S6). Null-prototype prevents inherited-property lookups. */
const CAPABILITY_ALLOWED_TOOLS: Readonly<Record<string, readonly JointAuthorityTool[]>> = Object.freeze(Object.assign(Object.create(null), {
  'manual-import': Object.freeze(['stage-media', 'adopt-media', 'adopt-voice-take', 'edit-voice-settings', 'run-verifier', 'read-project'] as const),
  'generate-outline': Object.freeze(['read-project', 'edit-story', 'run-verifier'] as const),
  'generate-chapter-draft': Object.freeze(['read-project', 'edit-story', 'run-verifier'] as const),
  'suggest-plot': Object.freeze(['read-project', 'run-verifier'] as const),
  'simulate-roleplay': Object.freeze(['read-project', 'run-verifier'] as const),
  'check-consistency': Object.freeze(['read-project', 'run-verifier'] as const),
  'edit-character': Object.freeze(['read-project', 'edit-character', 'run-verifier'] as const),
  'edit-voice': Object.freeze(['read-project', 'edit-voice-settings', 'run-verifier'] as const),
  'dispatch-media-job': Object.freeze(['read-project', 'stage-media', 'dispatch-media-job', 'adopt-media', 'adopt-voice-take', 'run-verifier'] as const),
}))

const READ_ONLY_TOOLS = new Set<JointAuthorityTool>(['read-project', 'run-verifier'])
const VOICE_SETTINGS_FILES = new Set(['audio/pronunciation.json', 'audio/voice-profiles.json'])
const PROJECT_SETTINGS_FILES = new Set(['world.md', 'glossary.md', 'settings/game.json', 'game.config.json'])
const ADMISSION_OPERATIONS = Object.freeze(['dispatch', 'query', 'cancel', 'reconcile'] as const)
const OPERATION_KINDS = Object.freeze(['create', 'modify', 'delete'] as const)

function relativeToRoot(path: string, root: string): string | undefined {
  const prefix = `${root}/`
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined
}

function isCatalogPath(path: string, root: string): boolean {
  if (path === 'assets.json')
    return true
  const rel = relativeToRoot(path, root)
  return Boolean(rel && (rel === 'assets.json' || /^assets\/.+\.json$/.test(rel)))
}

function isScenePath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && /^scenes\/[^/]+\.md$/.test(rel))
}

function isOutlinePath(path: string, root: string): boolean {
  return relativeToRoot(path, root) === 'outline.md'
}

function isProjectSettingsPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && PROJECT_SETTINGS_FILES.has(rel))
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

function isAudioPath(path: string, root: string): boolean {
  const rel = relativeToRoot(path, root)
  return Boolean(rel && rel.startsWith('audio/'))
}

function captureOperationsMap(raw: unknown): Record<string, 'create' | 'modify' | 'delete'> {
  if (raw === undefined)
    return Object.create(null)
  const record = readPlainRecord(raw, 'operations')
  const ops: Record<string, 'create' | 'modify' | 'delete'> = Object.create(null)
  for (const key of Object.keys(record))
    ops[key] = readMember(record[key], OPERATION_KINDS, `operations[${key}]`)
  return ops
}

function deriveRequiredHostCapabilitiesNormalized(
  tool: JointAuthorityTool,
  artifactKind: JointAuthorityArtifactKind,
  paths: readonly string[],
  root: string,
  operations: Readonly<Record<string, 'create' | 'modify' | 'delete'>>,
): readonly JointHostCapability[] {
  const needed = new Set<JointHostCapability>()
  if (READ_ONLY_TOOLS.has(tool)) {
    needed.add('read-source')
    if (tool === 'run-verifier')
      needed.add('candidate-preview')
    return Object.freeze([...needed].sort())
  }

  if (tool === 'stage-media')
    needed.add('media-staging')
  if (tool === 'dispatch-media-job') {
    needed.add('managed-media-dispatch')
    needed.add('media-staging')
  }
  if (artifactKind === 'media-image' || artifactKind === 'media-music')
    needed.add('catalog-media')
  if (artifactKind === 'media-voice-take') {
    needed.add('catalog-media')
    needed.add('voice-take')
  }
  if (artifactKind === 'voice-settings')
    needed.add('voice-settings')
  if (artifactKind === 'story')
    needed.add('candidate-preview')

  for (const path of paths) {
    const op = operations[path] ?? 'modify'
    needed.add(op === 'create' ? 'create-source' : op === 'delete' ? 'delete-source' : 'modify-source')
    if (isCatalogPath(path, root))
      needed.add('catalog-media')
    if (isVoiceLedgerPath(path, root))
      needed.add('voice-take')
    if (isVoiceSettingsPath(path, root))
      needed.add('voice-settings')
    else if (isAudioPath(path, root))
      needed.add('voice-take')
  }

  return Object.freeze([...needed].sort())
}

/**
 * Derive host capabilities required for a given tool, artifact kind, and path set.
 * Uses normalized root consistently across path validation and capability derivation.
 */
export function deriveRequiredHostCapabilities(input: {
  tool: JointAuthorityTool
  artifactKind: JointAuthorityArtifactKind
  paths: readonly string[]
  root?: string
  operations?: Readonly<Record<string, 'create' | 'modify' | 'delete'>>
}): readonly JointHostCapability[] {
  const source = readPlainRecord(input, 'deriveRequiredHostCapabilities', ['tool', 'artifactKind', 'paths', 'root', 'operations'])
  const tool = readMember(source.tool, JOINT_AUTHORITY_TOOLS, 'tool')
  const artifactKind = readMember(source.artifactKind, JOINT_AUTHORITY_ARTIFACT_KINDS, 'artifactKind')
  const paths = readPlainArray(source.paths, 'paths', 256).map((item, i) => readNonEmptyString(item, `paths[${i}]`, 512))
  const root = normalizeStrictMediaRoot(source.root)
  const operations = captureOperationsMap(source.operations)
  return deriveRequiredHostCapabilitiesNormalized(tool, artifactKind, paths, root, operations)
}

function validateToolPathScope(
  capability: string,
  tool: JointAuthorityTool,
  artifactKind: JointAuthorityArtifactKind,
  path: string,
  operation: 'create' | 'modify' | 'delete',
  root: string,
): string | undefined {
  if (READ_ONLY_TOOLS.has(tool)) {
    return isSafeVerifierReadPath(path, root)
      ? undefined
      : `Read path is not allowed: ${path}`
  }

  if (!isSafeVerifierWritePath(path, root))
    return `Write path is not allowed for ${tool}: ${path}`

  if (tool === 'edit-story' || (tool === 'edit-project' && artifactKind === 'story')) {
    if (capability === 'generate-outline') {
      return isOutlinePath(path, root)
        ? undefined
        : `generate-outline may only modify ${root}/outline.md, got ${path}`
    }
    return isChapterPath(path, root)
      ? undefined
      : `${tool} with story artifact may only modify chapter files: ${path}`
  }
  if (tool === 'edit-character' || (tool === 'edit-project' && artifactKind === 'character')) {
    return isCharacterPath(path, root)
      ? undefined
      : `${tool} with character artifact may only modify character files: ${path}`
  }
  if (tool === 'edit-voice-settings') {
    return isVoiceSettingsPath(path, root)
      ? undefined
      : `edit-voice-settings may only modify pronunciation or voice-profiles JSON: ${path}`
  }
  if (tool === 'adopt-media') {
    if (artifactKind === 'media-music') {
      return isCatalogPath(path, root)
        ? undefined
        : `adopt-media with media-music may only write catalog files: ${path}`
    }
    if (artifactKind !== 'media-image')
      return `adopt-media only accepts media-image or media-music artifacts, got ${artifactKind}`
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
    if (operation === 'delete')
      return `${tool} cannot delete project files: ${path}`
    return isCatalogPath(path, root) || isScenePath(path, root) || isVoiceLedgerPath(path, root)
      ? undefined
      : `Path is outside media brief/staging scope: ${path}`
  }
  // edit-project with artifactKind === 'project' may only touch project-level narrative settings files.
  return isProjectSettingsPath(path, root)
    ? undefined
    : `edit-project cannot modify non-settings path: ${path}`
}

function denied(
  reason: string,
  requiredHostCapabilities: readonly JointHostCapability[] = Object.freeze([]),
  missingHostCapabilities: readonly JointHostCapability[] = Object.freeze([]),
): JointAuthorityDecision {
  return deepFreezeMedia({
    allowed: false,
    requiredHostCapabilities,
    missingHostCapabilities,
    deniedReason: reason,
  })
}

/**
 * Evaluate S6 joint authority across capability × tool × paths × artifactKind × hostCapabilities.
 * Captures all caller-owned inputs once via descriptor-safe readers before validating.
 */
export function evaluateJointAuthority(
  rawRequest: JointAuthorityRequest,
  rawOperations?: Readonly<Record<string, 'create' | 'modify' | 'delete'>>,
): JointAuthorityDecision {
  let capability: string
  let allowedCapabilities: string[] | undefined
  let tool: JointAuthorityTool
  let artifactKind: JointAuthorityArtifactKind
  let paths: string[]
  let root: string
  let hostCapabilities: JointHostCapability[]
  let operations: Record<string, 'create' | 'modify' | 'delete'>
  try {
    const req = readPlainRecord(rawRequest, 'JointAuthorityRequest', [
      'capability',
      'allowedCapabilities',
      'tool',
      'artifactKind',
      'paths',
      'root',
      'hostCapabilities',
    ])
    capability = readNonEmptyString(req.capability, 'capability')
    allowedCapabilities = req.allowedCapabilities === undefined
      ? undefined
      : readPlainArray(req.allowedCapabilities, 'allowedCapabilities', 64).map((item, i) => readNonEmptyString(item, `allowedCapabilities[${i}]`))
    tool = readMember(req.tool, JOINT_AUTHORITY_TOOLS, 'tool')
    artifactKind = readMember(req.artifactKind, JOINT_AUTHORITY_ARTIFACT_KINDS, 'artifactKind')
    paths = readPlainArray(req.paths, 'paths', 256).map((item, i) => readNonEmptyString(item, `paths[${i}]`, 512))
    root = normalizeStrictMediaRoot(req.root)
    hostCapabilities = readPlainArray(req.hostCapabilities, 'hostCapabilities', 32).map(
      (item, i) => readMember(item, JOINT_HOST_CAPABILITIES, `hostCapabilities[${i}]`),
    )
    operations = captureOperationsMap(rawOperations)
  }
  catch (cause) {
    return denied(cause instanceof Error ? cause.message : 'Invalid authority request')
  }

  const requiredHostCapabilities = deriveRequiredHostCapabilitiesNormalized(tool, artifactKind, paths, root, operations)
  const hostSet = new Set(hostCapabilities)
  const missingHostCapabilities = Object.freeze(
    requiredHostCapabilities.filter(cap => !hostSet.has(cap)),
  )

  const permittedTools = Object.hasOwn(CAPABILITY_ALLOWED_TOOLS, capability) ? CAPABILITY_ALLOWED_TOOLS[capability] : undefined
  if (!permittedTools)
    return denied(`Unknown or unregistered capability: ${capability}`, requiredHostCapabilities, missingHostCapabilities)

  if (capability !== 'manual-import') {
    if (!allowedCapabilities || !allowedCapabilities.includes(capability))
      return denied(`Capability is not enabled by server allowlist: ${capability}`, requiredHostCapabilities, missingHostCapabilities)
  }

  if (!permittedTools.includes(tool))
    return denied(`Capability ${capability} does not authorize tool ${tool}`, requiredHostCapabilities, missingHostCapabilities)

  if (!TOOL_ALLOWED_ARTIFACTS[tool].includes(artifactKind))
    return denied(`Tool ${tool} cannot produce artifact kind ${artifactKind}`, requiredHostCapabilities, missingHostCapabilities)

  if (!READ_ONLY_TOOLS.has(tool) && paths.length === 0)
    return denied(`Mutating tool ${tool} requires at least one validated target path`, requiredHostCapabilities, missingHostCapabilities)

  for (const path of paths) {
    const scopeError = validateToolPathScope(capability, tool, artifactKind, path, operations[path] ?? 'modify', root)
    if (scopeError)
      return denied(scopeError, requiredHostCapabilities, missingHostCapabilities)
  }
  if (missingHostCapabilities.length > 0)
    return denied(`Missing required host capabilities: ${missingHostCapabilities.join(', ')}`, requiredHostCapabilities, missingHostCapabilities)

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
 * Enforce account-level concurrency, budget, reservation, reconciliation, and feature-gate admission
 * for async media jobs. Manual imports and query/cancel/reconcile operations remain usable
 * even when new managed generation is disabled.
 */
export function evaluateMediaJobAdmission(
  rawState: MediaJobAdmissionState,
  rawRequest: MediaJobAdmissionRequest,
): MediaJobAdmissionDecision {
  let state: {
    accountId: string
    applicationId: string
    projectId: string
    activeJobCount: number
    maxConcurrentJobs: number
    availableMicroPoints: number
    reservedMicroPoints: number
    hasReconcileRequired: boolean
    generationEnabled: boolean
  }
  let request: {
    operation: 'dispatch' | 'query' | 'cancel' | 'reconcile'
    origin: 'manual-import' | 'managed-job'
    accountId: string
    applicationId: string
    projectId: string
    estimatedMicroPoints?: number
  }
  try {
    const stateObj = readPlainRecord(rawState, 'state', [
      'accountId',
      'applicationId',
      'projectId',
      'activeJobCount',
      'maxConcurrentJobs',
      'availableMicroPoints',
      'reservedMicroPoints',
      'hasReconcileRequired',
      'generationEnabled',
    ])
    const reqObj = readPlainRecord(rawRequest, 'request', [
      'operation',
      'origin',
      'accountId',
      'applicationId',
      'projectId',
      'estimatedMicroPoints',
    ])
    state = {
      accountId: readNonEmptyString(stateObj.accountId, 'state.accountId'),
      applicationId: readNonEmptyString(stateObj.applicationId, 'state.applicationId'),
      projectId: readNonEmptyString(stateObj.projectId, 'state.projectId'),
      activeJobCount: readNonNegativeInt(stateObj.activeJobCount, 'state.activeJobCount'),
      maxConcurrentJobs: readNonNegativeInt(stateObj.maxConcurrentJobs, 'state.maxConcurrentJobs'),
      availableMicroPoints: readNonNegativeInt(stateObj.availableMicroPoints, 'state.availableMicroPoints'),
      reservedMicroPoints: readNonNegativeInt(stateObj.reservedMicroPoints, 'state.reservedMicroPoints'),
      hasReconcileRequired: readBoolean(stateObj.hasReconcileRequired, 'state.hasReconcileRequired'),
      generationEnabled: readBoolean(stateObj.generationEnabled, 'state.generationEnabled'),
    }
    const estimated = reqObj.estimatedMicroPoints === undefined
      ? undefined
      : readNonNegativeInt(reqObj.estimatedMicroPoints, 'request.estimatedMicroPoints')
    request = {
      operation: readMember(reqObj.operation, ADMISSION_OPERATIONS, 'request.operation'),
      origin: readMember(reqObj.origin, MEDIA_ORIGIN_KINDS, 'request.origin'),
      accountId: readNonEmptyString(reqObj.accountId, 'request.accountId'),
      applicationId: readNonEmptyString(reqObj.applicationId, 'request.applicationId'),
      projectId: readNonEmptyString(reqObj.projectId, 'request.projectId'),
      ...(estimated !== undefined ? { estimatedMicroPoints: estimated } : {}),
    }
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
  if (request.operation === 'query' || request.operation === 'cancel' || request.operation === 'reconcile')
    return Object.freeze({ allowed: true, reason: 'allowed' })

  // Manual imports never require managed generation or account budget admission.
  if (request.origin === 'manual-import')
    return Object.freeze({ allowed: true, reason: 'allowed' })

  if (!state.generationEnabled)
    return Object.freeze({ allowed: false, reason: 'generation_disabled' })

  if (state.hasReconcileRequired)
    return Object.freeze({ allowed: false, reason: 'reconcile_required' })

  if (state.maxConcurrentJobs <= 0 || state.activeJobCount >= state.maxConcurrentJobs)
    return Object.freeze({ allowed: false, reason: 'concurrency_limit' })

  // Outstanding reservations block new managed dispatches until settled/reconciled.
  if (state.reservedMicroPoints > 0)
    return Object.freeze({ allowed: false, reason: 'reservation_pending' })

  const estimated = request.estimatedMicroPoints
  if (estimated !== undefined) {
    if (estimated <= 0 && state.availableMicroPoints <= 0)
      return Object.freeze({ allowed: false, reason: 'balance_insufficient' })
    if (estimated > state.availableMicroPoints)
      return Object.freeze({ allowed: false, reason: 'balance_insufficient' })
  }
  else if (state.availableMicroPoints <= 0) {
    return Object.freeze({ allowed: false, reason: 'balance_insufficient' })
  }

  return Object.freeze({ allowed: true, reason: 'allowed' })
}
