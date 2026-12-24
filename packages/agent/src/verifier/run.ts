import type { JsonObject, RuntimeAddress, RuntimeChoice, RuntimeProgram } from '@advjs/types'
import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type {
  VerifierArtifactProvenance,
  VerifierArtifactRef,
  VerifierDiagnostic,
  VerifierExecution,
  VerifierFileChange,
  VerifierFinding,
  VerifierLimits,
  VerifierObservation,
  VerifierProjectInput,
  VerifierReport,
  VerifierScenario,
} from './contracts'
import type { VerifierMediaCoverageInspector, VerifierSnapshotContext, VerifierVoiceCoverageInspector } from './coverage'
import type { VerifierNarrativeInput } from './narrative'
import { compileProject, createAdvRuntime } from '@advjs/core'
import { computeCanonicalProjectRevision } from '../proposals/fingerprints'
import { computeAgentProjectRevision } from '../proposals/review'
import {
  assertBoundedChapterExpansion,
  assertVerifierProjectFiles,
  assertVerifierWritePath,
  createFrozenUnverifiedScopes,
  isSafeVerifierReadPath,
  isValidVerifierAddress,
  MAX_VERIFIER_PATH_LENGTH,
  parseVerifierArtifactRefs,
  parseVerifierReport,
  parseVerifierScenarios,
  resolveVerifierProjectRoot,
  VERIFIER_DEFAULT_LIMITS,
  VERIFIER_HARD_LIMITS,
  VERIFIER_OBSERVATION_LIMITS,
  VERIFIER_RUNNER_VERSION,
  VERIFIER_SCHEMA_VERSION,
  VerifierError,
} from './contracts'
import { parseVerifierMediaCoverage, parseVerifierVoiceCoverage } from './coverage'
import { createVerifierNarrativeReview, snapshotVerifierNarrativeInput } from './narrative'
import { sanitizeVerifierDisplayPath } from './paths'

export interface VerifyProjectInput {
  project: VerifierProjectInput
  scenarios: readonly VerifierScenario[]
  candidate?: {
    artifacts?: readonly VerifierArtifactRef[]
    files?: Readonly<Record<string, string>>
    changes?: readonly VerifierFileChange[]
  }
  narrative?: VerifierNarrativeInput
}

export interface VerifyProjectOptions {
  maxCommandsPerScenario?: number
  maxTotalCommands?: number
  maxEvidenceBytes?: number
  maxFiles?: number
  maxFileBytes?: number
  maxTotalBytes?: number
  maxChanges?: number
  /**
   * Enforce strict compilation (disallowing empty asset manifests), matching
   * S7 offline evaluation. Defaults to true; pass `strictCompilation: false` or
   * `allowEmptyAssetManifest: true` to relax local playtesting explicitly.
   */
  strictCompilation?: boolean
  /** Explicitly allow or disallow empty asset manifests. Cannot be true when `strictCompilation` is true. */
  allowEmptyAssetManifest?: boolean
  signal?: AbortSignal
  yieldControl?: () => Promise<void>
  now?: () => number
  inspectVoiceCoverage?: VerifierVoiceCoverageInspector
  inspectMediaCoverage?: VerifierMediaCoverageInspector
}

export interface VerifierCoverageSummary {
  inspected: boolean
  complete: boolean
  issues: number
  rowsReturned: number
  rowsOmitted: number
}

export interface VerifierReportSummary {
  passed: number
  failed: number
  blocked: number
  cancelled: number
  totalScenarios: number
  compiled: boolean
  errorDiagnostics: number
  warningDiagnostics: number
  diagnosticsOmitted: number
  voiceIssues: number
  mediaIssues: number
  voiceCoverage: VerifierCoverageSummary
  mediaCoverage: VerifierCoverageSummary
  narrativeConfirmed: number
  narrativeDismissed: number
  narrativePending: number
  narrativeOmitted: number
  unverified: VerifierReport['unverified']
}

const DIAGNOSTIC_ERROR_RE = /^([A-Z][A-Z0-9_]+): ([\s\S]*)$/u
const MAX_VERIFIER_EXECUTION_ERROR_BYTES = 32768
const TRUNCATED_ERROR_MESSAGE = 'Error message omitted (evidence budget exceeded)'
const BLOCKED_PLUGIN_ERROR_CODES = new Set([
  'ADV_RUNTIME_MISSING_PLUGIN',
  'ADV_RUNTIME_PLUGIN_VERSION_MISMATCH',
  'ADV_RUNTIME_INVALID_PLUGIN',
  'ADV_RUNTIME_PLUGIN_CONFLICT',
])
const textEncoder = new TextEncoder()

function formatAddress(value: RuntimeAddress): string {
  return `${value.chapterId}#${value.nodeId}`
}

/** An anchor counts as an ending only when its unambiguous tail terminates there. */
function isEndingTail(
  program: RuntimeProgram,
  start: string,
  terminal: string,
  endings: ReadonlySet<string>,
): boolean {
  const seen = new Set<string>()
  let current = start
  while (!seen.has(current)) {
    if (current !== start && endings.has(current))
      return false
    if (current === terminal)
      return true
    seen.add(current)
    const [chapter, id] = current.split('#')
    const node = program.chapters[chapter]?.nodes[id]
    if (!node
      || !node.next
      || ['choices', 'end'].includes(node.kind)
      || (current !== start && node.kind === 'anchor')
      || node.kind.includes('/')
      || node.next.chapterId !== chapter) {
      return false
    }
    current = formatAddress(node.next)
  }
  return false
}

function resolveVerifierLimits(options: VerifyProjectOptions): VerifierLimits {
  const limits: VerifierLimits = {
    maxCommandsPerScenario: options.maxCommandsPerScenario ?? VERIFIER_DEFAULT_LIMITS.maxCommandsPerScenario,
    maxTotalCommands: options.maxTotalCommands ?? VERIFIER_DEFAULT_LIMITS.maxTotalCommands,
    maxEvidenceBytes: options.maxEvidenceBytes ?? VERIFIER_DEFAULT_LIMITS.maxEvidenceBytes,
    maxFiles: options.maxFiles ?? VERIFIER_DEFAULT_LIMITS.maxFiles,
    maxFileBytes: options.maxFileBytes ?? VERIFIER_DEFAULT_LIMITS.maxFileBytes,
    maxTotalBytes: options.maxTotalBytes ?? VERIFIER_DEFAULT_LIMITS.maxTotalBytes,
    maxChanges: options.maxChanges ?? VERIFIER_DEFAULT_LIMITS.maxChanges,
  }
  for (const [key, value] of Object.entries(limits) as [keyof VerifierLimits, number][]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > VERIFIER_HARD_LIMITS[key])
      throw new TypeError(`Invalid deterministic verifier limit: ${key}`)
  }
  return limits
}

async function computeRevisionByScheme(
  files: Readonly<Record<string, string>>,
  scheme: AgentRevisionScheme,
): Promise<string> {
  return scheme === 'canonical-v1'
    ? computeCanonicalProjectRevision({ ...files })
    : computeAgentProjectRevision(files)
}

async function resolveProjectRevision(
  files: Readonly<Record<string, string>>,
  expectedRevision: string | undefined,
  expectedRevisionScheme: AgentRevisionScheme | undefined,
): Promise<{ scheme: AgentRevisionScheme, revision: string }> {
  if (expectedRevisionScheme) {
    const computed = await computeRevisionByScheme(files, expectedRevisionScheme)
    if (expectedRevision !== undefined && expectedRevision !== computed)
      throw new VerifierError('source_conflict', `VERIFIER_SOURCE_CONFLICT: expected ${expectedRevisionScheme} revision`)
    return { scheme: expectedRevisionScheme, revision: computed }
  }
  const canonical = await computeRevisionByScheme(files, 'canonical-v1')
  if (expectedRevision === undefined || expectedRevision === canonical)
    return { scheme: 'canonical-v1', revision: canonical }
  const legacy = await computeRevisionByScheme(files, 'legacy-all-files-v1')
  if (expectedRevision === legacy)
    return { scheme: 'legacy-all-files-v1', revision: legacy }
  throw new VerifierError('source_conflict', 'VERIFIER_SOURCE_CONFLICT: project revision mismatch')
}

function readOwnDataProperty(
  record: object,
  key: string | number,
  errorCode: 'invalid_input' | 'invalid_change',
  label: string,
): unknown {
  const desc = Object.getOwnPropertyDescriptor(record, key)
  if (!desc)
    return undefined
  if (!Object.hasOwn(desc, 'value'))
    throw new VerifierError(errorCode, `${label} must use plain data properties: ${String(key)}`)
  return desc.value
}

function validateAndSnapshotChanges(
  rawChanges: unknown,
  baselineRoot: string,
  maxChanges: number,
): VerifierFileChange[] {
  if (!Array.isArray(rawChanges))
    throw new VerifierError('invalid_input', 'Candidate changes must be an array')
  const lengthDesc = Object.getOwnPropertyDescriptor(rawChanges, 'length')
  const length = lengthDesc && Object.hasOwn(lengthDesc, 'value') ? lengthDesc.value : undefined
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0)
    throw new VerifierError('invalid_input', 'Candidate changes length must be a non-negative integer')
  if (length === 0)
    throw new VerifierError('empty_candidate', 'Candidate changes must be non-empty')
  if (length > maxChanges)
    throw new VerifierError('resource_limit', `Candidate changes exceed limit (${length} > ${maxChanges})`)

  const result: VerifierFileChange[] = []
  for (let index = 0; index < length; index++) {
    const itemDesc = Object.getOwnPropertyDescriptor(rawChanges, index)
    if (!itemDesc || !Object.hasOwn(itemDesc, 'value'))
      throw new VerifierError('invalid_change', `Candidate change at index ${index} must be a plain data element`)
    const item = itemDesc.value
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new VerifierError('invalid_change', 'Candidate change must be an object')
    const record = item as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.some(key => key !== 'path' && key !== 'before' && key !== 'after')
      || !Object.hasOwn(record, 'path')
      || !Object.hasOwn(record, 'before')
      || !Object.hasOwn(record, 'after')) {
      throw new VerifierError('invalid_change', 'Candidate change must specify exact path, before, and after fields')
    }
    const rawPath = readOwnDataProperty(record, 'path', 'invalid_change', 'Candidate change')
    const rawBefore = readOwnDataProperty(record, 'before', 'invalid_change', 'Candidate change')
    const rawAfter = readOwnDataProperty(record, 'after', 'invalid_change', 'Candidate change')
    if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.length > MAX_VERIFIER_PATH_LENGTH)
      throw new VerifierError('invalid_change', 'Candidate change path must be a bounded non-empty string')
    assertVerifierWritePath(rawPath, baselineRoot)
    if (rawBefore !== null && typeof rawBefore !== 'string')
      throw new VerifierError('invalid_change', `Candidate change before must be string or null: ${rawPath}`)
    if (rawAfter !== null && typeof rawAfter !== 'string')
      throw new VerifierError('invalid_change', `Candidate change after must be string or null: ${rawPath}`)
    if (rawBefore === null && rawAfter === null)
      throw new VerifierError('invalid_change', `Empty candidate change: ${rawPath}`)
    if (rawBefore === rawAfter)
      throw new VerifierError('invalid_change', `No-op candidate change: ${rawPath}`)
    result.push({
      path: rawPath,
      before: rawBefore,
      after: rawAfter,
    })
  }
  return result
}

function assertCandidateDiffPolicy(
  baselineFiles: Readonly<Record<string, string>>,
  candidateFiles: Readonly<Record<string, string>>,
  baselineRoot: string,
  maxChanges: number,
): void {
  const allPaths = new Set([...Object.keys(baselineFiles), ...Object.keys(candidateFiles)])
  let changedCount = 0
  for (const path of allPaths) {
    const before = Object.hasOwn(baselineFiles, path) ? baselineFiles[path] : undefined
    const after = Object.hasOwn(candidateFiles, path) ? candidateFiles[path] : undefined
    if (before !== after) {
      assertVerifierWritePath(path, baselineRoot)
      changedCount++
      if (changedCount > maxChanges)
        throw new VerifierError('resource_limit', `Candidate diff exceeds change limit (${changedCount} > ${maxChanges})`)
    }
  }
  if (changedCount === 0)
    throw new VerifierError('empty_candidate', 'Candidate files do not differ from baseline')
}

function overlayVerifierChanges(
  baseline: Readonly<Record<string, string>>,
  changes: readonly VerifierFileChange[],
  limits: VerifierLimits,
): Record<string, string> {
  const next = { ...baseline }
  const seen = new Set<string>()
  for (const change of changes) {
    if (seen.has(change.path))
      throw new VerifierError('invalid_change', `Duplicate candidate change path: ${change.path}`)
    seen.add(change.path)
    const existing = Object.hasOwn(baseline, change.path) ? baseline[change.path] : null
    if (existing !== change.before)
      throw new VerifierError('source_conflict', `VERIFIER_SOURCE_CONFLICT:${change.path}`)
    if (change.after === null)
      delete next[change.path]
    else
      next[change.path] = change.after
  }
  return assertVerifierProjectFiles(next, limits)
}

function resolveCandidateSnapshot(
  baselineFiles: Readonly<Record<string, string>>,
  rawCandidate: unknown,
  baselineRoot: string,
  limits: VerifierLimits,
): { files: Record<string, string>, artifacts: VerifierArtifactRef[], artifactProvenance?: VerifierArtifactProvenance } {
  if (!rawCandidate || typeof rawCandidate !== 'object' || Array.isArray(rawCandidate))
    throw new VerifierError('invalid_input', 'Candidate input must be an object')
  const candidate = rawCandidate as Record<string, unknown>
  if (Object.keys(candidate).some(key => key !== 'artifacts' && key !== 'files' && key !== 'changes'))
    throw new VerifierError('invalid_input', 'Candidate input contains unsupported fields')
  const rawArtifacts = readOwnDataProperty(candidate, 'artifacts', 'invalid_input', 'Candidate input')
  const rawFiles = readOwnDataProperty(candidate, 'files', 'invalid_input', 'Candidate input')
  const rawChanges = readOwnDataProperty(candidate, 'changes', 'invalid_input', 'Candidate input')
  if (rawFiles !== undefined && rawChanges !== undefined)
    throw new VerifierError('invalid_input', 'Candidate input must specify either files or changes, not both')
  if (rawFiles === undefined && rawChanges === undefined)
    throw new VerifierError('empty_candidate', 'Candidate input must supply files or changes')

  const artifacts = parseVerifierArtifactRefs(rawArtifacts ?? [])
  const artifactProvenance: VerifierArtifactProvenance | undefined = artifacts.length > 0 ? 'declared' : undefined

  if (rawFiles !== undefined) {
    const candidateFiles = assertVerifierProjectFiles(rawFiles as Readonly<Record<string, string>>, limits)
    assertCandidateDiffPolicy(baselineFiles, candidateFiles, baselineRoot, limits.maxChanges)
    return { files: candidateFiles, artifacts, artifactProvenance }
  }

  const changes = validateAndSnapshotChanges(rawChanges, baselineRoot, limits.maxChanges)
  const candidateFiles = overlayVerifierChanges(baselineFiles, changes, limits)
  assertCandidateDiffPolicy(baselineFiles, candidateFiles, baselineRoot, limits.maxChanges)
  return { files: candidateFiles, artifacts, artifactProvenance }
}

function buildCancelledReport(params: {
  projectId: string
  revisionScheme: AgentRevisionScheme
  baselineRevision: string
  snapshotRevision: string
  scope: 'saved' | 'candidate'
  compilationMode: VerifierReport['compilationMode']
  artifacts: readonly VerifierArtifactRef[]
  artifactProvenance?: VerifierArtifactProvenance
  startedAt: number
  finishedAt: number
  limits: VerifierLimits
  scenarios: readonly VerifierScenario[]
}): VerifierReport {
  return parseVerifierReport({
    schemaVersion: VERIFIER_SCHEMA_VERSION,
    producer: 'advjs-verifier',
    runnerVersion: VERIFIER_RUNNER_VERSION,
    projectId: params.projectId,
    revisionScheme: params.revisionScheme,
    baselineRevision: params.baselineRevision,
    snapshotRevision: params.snapshotRevision,
    scope: params.scope,
    compilationMode: params.compilationMode,
    artifacts: params.artifacts,
    ...(params.artifactProvenance ? { artifactProvenance: params.artifactProvenance } : {}),
    startedAt: params.startedAt,
    finishedAt: params.finishedAt,
    limits: params.limits,
    diagnostics: [],
    diagnosticsOmitted: 0,
    executions: params.scenarios.map(scenario => ({
      scenario: structuredClone(scenario),
      status: 'cancelled',
      code: 'cancelled',
      reachedExpected: false,
      commands: 0,
      trace: [],
    })),
    unverified: createFrozenUnverifiedScopes(),
  })
}

function observationFitsLimits(observation: VerifierObservation): boolean {
  if (!isValidVerifierAddress(observation.address))
    return false
  if (observation.source && (
    observation.source.path.length > MAX_VERIFIER_PATH_LENGTH
    || (observation.source.line !== undefined && (!Number.isSafeInteger(observation.source.line) || observation.source.line < 0 || observation.source.line > 1000000))
    || (observation.source.column !== undefined && (!Number.isSafeInteger(observation.source.column) || observation.source.column < 0 || observation.source.column > 1000000))
  )) {
    return false
  }
  if (observation.kind !== undefined && (!observation.kind.trim() || observation.kind.length > 200))
    return false
  if (observation.text !== undefined && observation.text.length > VERIFIER_OBSERVATION_LIMITS.maxTextLength)
    return false
  if (observation.choice && (
    observation.choice.index > VERIFIER_OBSERVATION_LIMITS.maxChoiceIndex
    || !observation.choice.id.trim()
    || observation.choice.id.length > 200
    || !observation.choice.label.trim()
    || observation.choice.label.length > VERIFIER_OBSERVATION_LIMITS.maxLabelLength
  )) {
    return false
  }
  if (observation.options && (
    observation.options.length > VERIFIER_OBSERVATION_LIMITS.maxOptions
    || observation.options.some(option => !option.id.trim() || option.id.length > 200 || !option.label.trim() || option.label.length > VERIFIER_OBSERVATION_LIMITS.maxLabelLength)
  )) {
    return false
  }
  if (observation.effects.length > VERIFIER_OBSERVATION_LIMITS.maxEffects
    || observation.effects.some(effect => !effect.trim() || effect.length > 200)) {
    return false
  }
  if (observation.variablesChanged.length > VERIFIER_OBSERVATION_LIMITS.maxVariablesChanged
    || observation.variablesChanged.some(variable => !variable.trim() || variable.length > VERIFIER_OBSERVATION_LIMITS.maxLabelLength)) {
    return false
  }
  if (observation.entered.length > VERIFIER_OBSERVATION_LIMITS.maxEntered
    || observation.entered.some(addr => !isValidVerifierAddress(addr))) {
    return false
  }
  return true
}

function fitErrorToBudget(
  rawError: { code: string, message: string },
  remainingBytes: number,
): { error: { code: string, message: string }, usedBytes: number } {
  const code = (rawError.code.trim() || 'ADV_VERIFIER_RUNTIME_ERROR').slice(0, 200)
  const message = (rawError.message.trim() || code).slice(0, 4000)
  const full = { code, message }
  const fullBytes = textEncoder.encode(JSON.stringify(full)).byteLength
  if (fullBytes <= remainingBytes)
    return { error: full, usedBytes: fullBytes }

  const fallback = { code: code.slice(0, 64), message: TRUNCATED_ERROR_MESSAGE }
  const fallbackBytes = textEncoder.encode(JSON.stringify(fallback)).byteLength
  let low = 1
  let high = message.length
  let best = { code, message: `${message.slice(0, 1)}…` }
  let bestBytes = textEncoder.encode(JSON.stringify(best)).byteLength
  if (bestBytes > remainingBytes)
    return { error: fallback, usedBytes: fallbackBytes }
  while (low <= high) {
    const mid = (low + high) >> 1
    const candidate = { code, message: mid < message.length ? `${message.slice(0, mid)}…` : message }
    const size = textEncoder.encode(JSON.stringify(candidate)).byteLength
    if (size <= remainingBytes) {
      best = candidate
      bestBytes = size
      low = mid + 1
    }
    else {
      high = mid - 1
    }
  }
  return { error: best, usedBytes: bestBytes }
}

function classifyRuntimeError(cause: unknown): { status: 'blocked' | 'failed', error: { code: string, message: string } } {
  const raw = cause instanceof Error ? cause.message : String(cause)
  const match = DIAGNOSTIC_ERROR_RE.exec(raw)
  const rawCode = match?.[1] ?? 'ADV_VERIFIER_RUNTIME_ERROR'
  const code = rawCode.slice(0, 200)
  const rawMessage = (match?.[2] ?? raw).trim() || code
  return {
    status: BLOCKED_PLUGIN_ERROR_CODES.has(code) ? 'blocked' : 'failed',
    error: { code, message: rawMessage.slice(0, 4000) },
  }
}

function createFrozenSnapshotContext(
  projectId: string,
  revisionScheme: AgentRevisionScheme,
  revision: string,
  files: Readonly<Record<string, string>>,
): VerifierSnapshotContext {
  return Object.freeze({
    projectId,
    revisionScheme,
    revision,
    files: Object.freeze({ ...files }),
  })
}

/**
 * Standalone deterministic verifier decoupled from CreativeTeamRun and the 48 KiB
 * model request cap (S5). Suitable for Web, CLI, Editor, MCP, and native hosts.
 */
export async function verifyProject(
  input: VerifyProjectInput,
  options: VerifyProjectOptions = {},
): Promise<VerifierReport> {
  // Synchronously validate and snapshot every caller-owned input before the first await (M1).
  const now = options.now ?? Date.now
  const startedAt = now()
  const signal = options.signal
  const yieldControl = options.yieldControl
  const inspectVoiceCoverage = options.inspectVoiceCoverage
  const inspectMediaCoverage = options.inspectMediaCoverage

  if (options.strictCompilation === true && options.allowEmptyAssetManifest === true)
    throw new TypeError('strictCompilation cannot be combined with allowEmptyAssetManifest: true')
  const allowEmptyAssetManifest = options.allowEmptyAssetManifest ?? (options.strictCompilation === false)
  const compilationMode: VerifierReport['compilationMode'] = allowEmptyAssetManifest ? 'relaxed' : 'strict'

  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new VerifierError('invalid_input', 'Verifier input must be an object')
  if (!input.project || typeof input.project !== 'object' || Array.isArray(input.project))
    throw new VerifierError('invalid_input', 'Verifier project is required')
  if (typeof input.project.id !== 'string' || !input.project.id.trim() || input.project.id.length > 200)
    throw new VerifierError('invalid_input', 'Verifier project id must be a bounded non-empty string')

  const projectId = input.project.id
  const expectedRevision = input.project.revision
  if (expectedRevision !== undefined && (typeof expectedRevision !== 'string' || !expectedRevision.trim() || expectedRevision.length > 200))
    throw new VerifierError('invalid_input', 'Verifier project revision must be a bounded non-empty string')
  const expectedRevisionScheme = input.project.revisionScheme
  if (expectedRevisionScheme !== undefined && expectedRevisionScheme !== 'canonical-v1' && expectedRevisionScheme !== 'legacy-all-files-v1')
    throw new VerifierError('invalid_input', 'Unsupported verifier revisionScheme')

  const limits = resolveVerifierLimits(options)
  const projectFiles = Object.freeze(assertVerifierProjectFiles(input.project.files, limits))
  const baselineRoot = resolveVerifierProjectRoot(projectFiles)
  const scenarios = parseVerifierScenarios(input.scenarios)

  const candidateResult = input.candidate !== undefined
    ? resolveCandidateSnapshot(projectFiles, input.candidate, baselineRoot, limits)
    : undefined
  const activeFiles = candidateResult ? Object.freeze(candidateResult.files) : projectFiles
  const activeRoot = resolveVerifierProjectRoot(activeFiles)
  const artifacts = candidateResult ? candidateResult.artifacts : []
  const artifactProvenance = candidateResult?.artifactProvenance
  const scope: 'saved' | 'candidate' = candidateResult ? 'candidate' : 'saved'

  const narrativeSnapshot = input.narrative !== undefined
    ? snapshotVerifierNarrativeInput(input.narrative, activeRoot)
    : undefined

  // Check cancellation before expensive hashing or compilation (M3).
  if (signal?.aborted) {
    return buildCancelledReport({
      projectId,
      revisionScheme: expectedRevisionScheme ?? 'canonical-v1',
      baselineRevision: 'uncomputed',
      snapshotRevision: 'uncomputed',
      scope,
      compilationMode,
      artifacts,
      artifactProvenance,
      startedAt,
      finishedAt: now(),
      limits,
      scenarios,
    })
  }

  // Guard canonical revision discovery and compilation against chapter reference multiplication (M3).
  assertBoundedChapterExpansion(projectFiles, limits.maxTotalBytes)
  if (candidateResult)
    assertBoundedChapterExpansion(activeFiles, limits.maxTotalBytes)

  const { scheme: revisionScheme, revision: baselineRevision } = await resolveProjectRevision(
    projectFiles,
    expectedRevision,
    expectedRevisionScheme,
  )

  if (signal?.aborted) {
    return buildCancelledReport({
      projectId,
      revisionScheme,
      baselineRevision,
      snapshotRevision: candidateResult ? 'uncomputed' : baselineRevision,
      scope,
      compilationMode,
      artifacts,
      artifactProvenance,
      startedAt,
      finishedAt: now(),
      limits,
      scenarios,
    })
  }

  const snapshotRevision = candidateResult
    ? await computeRevisionByScheme(activeFiles, revisionScheme)
    : baselineRevision

  if (signal?.aborted) {
    return buildCancelledReport({
      projectId,
      revisionScheme,
      baselineRevision,
      snapshotRevision,
      scope,
      compilationMode,
      artifacts,
      artifactProvenance,
      startedAt,
      finishedAt: now(),
      limits,
      scenarios,
    })
  }

  const narrativeReview = narrativeSnapshot
    ? createVerifierNarrativeReview(narrativeSnapshot, { revision: snapshotRevision, files: activeFiles })
    : undefined

  const compiled = await compileProject(
    { id: projectId, files: { ...activeFiles } },
    { staticAnalysis: true, allowEmptyAssetManifest },
  )
  const program = compiled.project.program

  const diagnostics: VerifierDiagnostic[] = []
  let diagnosticBytes = 0
  const sortedDiagnostics = [...compiled.diagnostics].sort((left, right) => Number(right.severity === 'error') - Number(left.severity === 'error'))
  for (const source of sortedDiagnostics) {
    const code = (source.code || 'ADV_VERIFIER_DIAGNOSTIC').slice(0, 200)
    const message = (source.message.trim() || code).slice(0, 4000)
    const suggestion = source.suggestion?.trim() ? source.suggestion.slice(0, 4000) : undefined
    const hasTrustedPath = Boolean(source.path && isSafeVerifierReadPath(source.path, activeRoot))
    const displayPath = !hasTrustedPath && source.path ? sanitizeVerifierDisplayPath(source.path) : undefined
    const diagnostic: VerifierDiagnostic = {
      code,
      severity: source.severity,
      message,
      ...(hasTrustedPath
        ? {
            path: source.path,
            ...(Number.isSafeInteger(source.line) && source.line! >= 0 && source.line! <= 1000000 ? { line: source.line } : {}),
            ...(Number.isSafeInteger(source.column) && source.column! >= 0 && source.column! <= 1000000 ? { column: source.column } : {}),
          }
        : {}),
      ...(displayPath ? { displayPath } : {}),
      ...(suggestion ? { suggestion } : {}),
      ...(source.certainty ? { certainty: source.certainty } : {}),
    }
    const bytes = textEncoder.encode(JSON.stringify(diagnostic)).byteLength
    if (diagnosticBytes + bytes > VERIFIER_DEFAULT_LIMITS.maxDiagnosticBytes || diagnostics.length >= VERIFIER_DEFAULT_LIMITS.maxDiagnostics)
      break
    diagnosticBytes += bytes
    diagnostics.push(diagnostic)
  }

  const executions: VerifierExecution[] = []
  const endings = new Set(scenarios.map(item => item.expectedEnding))
  let totalCommands = 0
  let evidenceBytes = 0
  let remainingErrorBytes = MAX_VERIFIER_EXECUTION_ERROR_BYTES

  for (const scenario of scenarios) {
    const execution: VerifierExecution = {
      scenario: structuredClone(scenario),
      status: 'blocked',
      code: 'compile_failed',
      reachedExpected: false,
      commands: 0,
      trace: [],
    }
    executions.push(execution)
    if (signal?.aborted) {
      execution.status = 'cancelled'
      execution.code = 'cancelled'
      continue
    }
    if (!program)
      continue
    const [endingChapter, endingNode] = scenario.expectedEnding.split('#')
    if (!program.chapters[endingChapter]?.nodes[endingNode]) {
      execution.status = 'failed'
      execution.code = 'ending_missing'
      continue
    }

    const trace: VerifierObservation[] = []
    let choicesUsed = 0
    const seen = new Set<string>()
    try {
      let clock = 0
      const variables = compiled.project.game.variables
      // Keep only the latest trace entry so runtime.trace() stays O(1) per command (M3).
      const runtime = createAdvRuntime({
        program,
        maxCheckpoints: 0,
        maxTraceEntries: 1,
        now: () => clock++,
        initialVariables: variables && typeof variables === 'object' && !Array.isArray(variables) ? variables as JsonObject : undefined,
      })

      while (true) {
        if (signal?.aborted) {
          execution.status = 'cancelled'
          execution.code = 'cancelled'
          break
        }
        if (execution.commands >= limits.maxCommandsPerScenario || totalCommands >= limits.maxTotalCommands) {
          execution.code = 'command_limit'
          break
        }
        if (evidenceBytes >= limits.maxEvidenceBytes) {
          execution.code = 'evidence_limit'
          break
        }
        const before = runtime.state
        let choice: VerifierObservation['choice']
        let command: VerifierObservation['command'] = before.status === 'idle' ? 'start' : 'next'
        if (before.status === 'waiting-choice') {
          const index = scenario.choices[choicesUsed]
          if (index === undefined) {
            execution.code = 'choice_required'
            break
          }
          const optionsList = runtime.current?.data?.options as unknown as RuntimeChoice[]
          if (!optionsList[index]) {
            execution.status = 'failed'
            execution.code = 'choice_invalid'
            break
          }
          choice = { index, id: optionsList[index].id, label: optionsList[index].label }
          choicesUsed += 1
          command = 'choose'
        }
        const update = command === 'start'
          ? await runtime.start()
          : command === 'choose'
            ? await runtime.choose(choice!.id)
            : await runtime.next()
        execution.commands += 1
        totalCommands += 1
        const current = runtime.current
        const entered = update.state.visited.filter(item => !seen.has(item))
        entered.forEach(item => seen.add(item))
        const coreTrace = runtime.trace().at(-1)!
        const location = compiled.sourceMap.nodes?.[formatAddress(update.state.cursor)]
        const source = location && isSafeVerifierReadPath(location.path, activeRoot)
          ? {
              path: location.path,
              ...(location.line === undefined ? {} : { line: location.line }),
              ...(location.column === undefined ? {} : { column: location.column }),
            }
          : undefined
        const observation: VerifierObservation = {
          sequence: execution.commands,
          command,
          ...(choice ? { choice } : {}),
          address: formatAddress(update.state.cursor),
          ...(source ? { source } : {}),
          kind: current?.kind,
          status: update.state.status,
          ...(typeof current?.data?.text === 'string' ? { text: current.data.text } : {}),
          ...(current?.kind === 'choices'
            ? { options: (current.data!.options as unknown as RuntimeChoice[]).map(item => ({ id: item.id, label: item.label })) }
            : {}),
          effects: update.effects.map(effect => effect.type),
          variablesChanged: coreTrace.variableChanges.map(change => change.path),
          entered,
        }
        if (!observationFitsLimits(observation)) {
          execution.status = 'blocked'
          execution.code = 'evidence_limit'
          break
        }
        const size = textEncoder.encode(JSON.stringify(observation)).byteLength
        if (evidenceBytes + size > limits.maxEvidenceBytes) {
          execution.status = 'blocked'
          execution.code = 'evidence_limit'
          break
        }
        evidenceBytes += size
        trace.push(observation)
        execution.reachedExpected = seen.has(scenario.expectedEnding)
        if (update.state.status === 'ended') {
          execution.terminalAddress = formatAddress(update.state.cursor)
          const actual = [...endings].filter(item => seen.has(item) && isEndingTail(program, item, execution.terminalAddress!, endings))
          if (actual.length === 1)
            execution.actualEnding = actual[0]
          execution.code = choicesUsed !== scenario.choices.length
            ? 'choices_unused'
            : execution.actualEnding === scenario.expectedEnding
              ? 'completed'
              : 'ending_mismatch'
          execution.status = execution.code === 'completed' ? 'passed' : 'failed'
          break
        }
        if (update.state.status === 'waiting-activity') {
          execution.code = 'activity_requires_host'
          break
        }
        if (update.state.status === 'error') {
          execution.code = 'runtime_error'
          execution.status = 'failed'
          const fitted = fitErrorToBudget({
            code: update.state.error?.code || 'ADV_VERIFIER_RUNTIME_ERROR',
            message: update.state.error?.message?.trim() || 'Runtime error',
          }, Math.max(0, remainingErrorBytes))
          remainingErrorBytes = Math.max(0, remainingErrorBytes - fitted.usedBytes)
          execution.error = fitted.error
          break
        }
        if (totalCommands % 16 === 0)
          await yieldControl?.()
      }
    }
    catch (cause) {
      const classified = classifyRuntimeError(cause)
      execution.status = classified.status
      execution.code = 'runtime_error'
      const fitted = fitErrorToBudget(classified.error, Math.max(0, remainingErrorBytes))
      remainingErrorBytes = Math.max(0, remainingErrorBytes - fitted.usedBytes)
      execution.error = fitted.error
    }
    execution.trace = trace
  }

  // Pass each coverage inspector its own frozen snapshot copy (M1).
  const voiceCoverage = program && !signal?.aborted && inspectVoiceCoverage
    ? parseVerifierVoiceCoverage(await inspectVoiceCoverage(createFrozenSnapshotContext(projectId, revisionScheme, snapshotRevision, activeFiles), signal))
    : undefined
  const mediaCoverage = program && !signal?.aborted && inspectMediaCoverage
    ? parseVerifierMediaCoverage(
        await inspectMediaCoverage(createFrozenSnapshotContext(projectId, revisionScheme, snapshotRevision, activeFiles), signal),
        { files: activeFiles, root: activeRoot },
      )
    : undefined

  return parseVerifierReport({
    schemaVersion: VERIFIER_SCHEMA_VERSION,
    producer: 'advjs-verifier',
    runnerVersion: VERIFIER_RUNNER_VERSION,
    projectId,
    revisionScheme,
    baselineRevision,
    snapshotRevision,
    scope,
    compilationMode,
    artifacts,
    ...(artifactProvenance ? { artifactProvenance } : {}),
    ...(program ? { program: { id: program.id, hash: program.hash } } : {}),
    startedAt,
    finishedAt: now(),
    limits,
    diagnostics,
    diagnosticsOmitted: compiled.diagnostics.length - diagnostics.length,
    executions,
    ...(voiceCoverage ? { voiceCoverage } : {}),
    ...(mediaCoverage ? { mediaCoverage } : {}),
    ...(narrativeReview ? { narrativeReview } : {}),
    unverified: createFrozenUnverifiedScopes(),
  })
}

/** Extract normalized findings from a verifier report; dismissed narrative rows and untrusted displayPath are excluded from source navigation. */
export function extractVerifierFindings(report: VerifierReport): VerifierFinding[] {
  const diagnostics: VerifierFinding[] = report.diagnostics.map((item, index) => ({
    id: `diagnostic:${index}`,
    kind: 'diagnostic',
    code: item.code,
    expected: item.suggestion?.slice(0, 512) || 'Project source should compile and satisfy static diagnostics',
    actual: item.message.slice(0, 1024),
    ...(item.path ? { source: { path: item.path, ...(item.line ? { line: item.line } : {}), ...(item.column ? { column: item.column } : {}) } } : {}),
  }))
  const voices: VerifierFinding[] = (report.voiceCoverage?.rows ?? []).flatMap((item, index) => item.status === 'ready'
    ? []
    : [{
        id: `voice:${index}`,
        kind: 'voice' as const,
        code: `ADV_VERIFIER_VOICE_${item.status.toUpperCase()}`,
        expected: 'A unique authored line identity and a selected, current take with matching project bytes; playback still requires author review',
        actual: JSON.stringify({ address: item.address, lineId: item.lineId, speakerId: item.speakerId, locale: report.voiceCoverage!.locale, status: item.status, takes: item.takes, profileMissing: item.profileMissing, selected: item.selected }).slice(0, 1024),
        ...(item.source ? { source: item.source } : {}),
      }])
  const media: VerifierFinding[] = (report.mediaCoverage?.rows ?? []).flatMap((item, index) => item.status === 'ready'
    ? []
    : [{
        id: `media:${index}`,
        kind: 'media' as const,
        code: `ADV_VERIFIER_MEDIA_${item.status.toUpperCase()}`,
        expected: 'A valid, current media binding with verified bytes; rendering/playback still requires author review',
        actual: JSON.stringify({ assetId: item.assetId, kind: item.kind, status: item.status, bindingPath: item.bindingPath, sha256: item.sha256, note: item.note }).slice(0, 1024),
        ...(item.source ? { source: item.source } : {}),
      }])
  const narrative: VerifierFinding[] = (report.narrativeReview?.rows ?? []).flatMap(row => row.decision?.status === 'confirmed' && row.sourceStatus === 'matched'
    ? [{
        id: `narrative:${row.index}`,
        kind: 'narrative' as const,
        code: 'ADV_VERIFIER_NARRATIVE_AUTHOR_CONFIRMED',
        expected: row.concern.expected.slice(0, 512),
        actual: JSON.stringify({ interpretation: row.concern.actual, authorReason: row.decision.reason, suggestion: row.concern.suggestion }).slice(0, 3000),
        source: { path: row.concern.path, line: row.concern.line },
        relatedSources: Object.values(row.concern.evidence!).map(quote => ({ path: quote.path, line: quote.line })),
      }]
    : [])
  const executions: VerifierFinding[] = report.executions.flatMap((item, index) => ['ending_missing', 'ending_mismatch', 'runtime_error'].includes(item.code)
    ? [{
        id: `execution:${index}`,
        kind: 'execution' as const,
        code: item.code,
        expected: item.scenario.expectedEnding,
        actual: JSON.stringify({ code: item.code, terminalAddress: item.terminalAddress, actualEnding: item.actualEnding, reachedExpected: item.reachedExpected, error: item.error }).slice(0, 1024),
        ...([...item.trace].reverse().find(step => step.source)?.source ? { source: [...item.trace].reverse().find(step => step.source)!.source } : {}),
        scenario: item.scenario,
      }]
    : [])
  return [...diagnostics, ...voices, ...media, ...narrative, ...executions]
}

/** Produce a compact summary without obscuring omitted items, absent inspectors, or unverified scopes. */
export function summarizeVerifierReport(report: VerifierReport): VerifierReportSummary {
  const rows = report.narrativeReview?.rows ?? []
  const voiceRows = report.voiceCoverage?.rows ?? []
  const mediaRows = report.mediaCoverage?.rows ?? []
  const voiceIssues = voiceRows.filter(item => item.status !== 'ready').length
  const mediaIssues = mediaRows.filter(item => item.status !== 'ready').length
  return {
    passed: report.executions.filter(item => item.status === 'passed').length,
    failed: report.executions.filter(item => item.status === 'failed').length,
    blocked: report.executions.filter(item => item.status === 'blocked').length,
    cancelled: report.executions.filter(item => item.status === 'cancelled').length,
    totalScenarios: report.executions.length,
    compiled: Boolean(report.program) && !report.diagnostics.some(item => item.severity === 'error'),
    errorDiagnostics: report.diagnostics.filter(item => item.severity === 'error').length,
    warningDiagnostics: report.diagnostics.filter(item => item.severity === 'warning').length,
    diagnosticsOmitted: report.diagnosticsOmitted,
    voiceIssues,
    mediaIssues,
    voiceCoverage: report.voiceCoverage
      ? {
          inspected: true,
          complete: report.voiceCoverage.complete && report.voiceCoverage.rowsOmitted === 0,
          issues: voiceIssues,
          rowsReturned: voiceRows.length,
          rowsOmitted: report.voiceCoverage.rowsOmitted,
        }
      : {
          inspected: false,
          complete: false,
          issues: 0,
          rowsReturned: 0,
          rowsOmitted: 0,
        },
    mediaCoverage: report.mediaCoverage
      ? {
          inspected: true,
          complete: report.mediaCoverage.complete && report.mediaCoverage.rowsOmitted === 0,
          issues: mediaIssues,
          rowsReturned: mediaRows.length,
          rowsOmitted: report.mediaCoverage.rowsOmitted,
        }
      : {
          inspected: false,
          complete: false,
          issues: 0,
          rowsReturned: 0,
          rowsOmitted: 0,
        },
    narrativeConfirmed: rows.filter(row => row.decision?.status === 'confirmed').length,
    narrativeDismissed: rows.filter(row => row.decision?.status === 'dismissed').length,
    narrativePending: rows.filter(row => !row.decision).length,
    narrativeOmitted: report.narrativeReview?.rowsOmitted ?? 0,
    unverified: createFrozenUnverifiedScopes(),
  }
}
