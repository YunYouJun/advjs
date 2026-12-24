import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { VerifierMediaCoverage, VerifierVoiceCoverage } from './coverage'
import type { VerifierNarrativeReview } from './narrative'
import { parseVerifierMediaCoverage, parseVerifierVoiceCoverage } from './coverage'
import { parseVerifierNarrativeReview } from './narrative'

export const VERIFIER_SCHEMA_VERSION = 1 as const
export const VERIFIER_RUNNER_VERSION = 'advjs-verifier-v1' as const

export const VERIFIER_UNVERIFIED_SCOPES = [
  'visual-rendering',
  'audio-playback',
  'host-activities',
  'narrative-consistency',
  'unspecified-paths',
] as const

export const VERIFIER_DEFAULT_LIMITS = {
  maxCommandsPerScenario: 256,
  maxTotalCommands: 512,
  maxEvidenceBytes: 196608,
  maxDiagnostics: 128,
  maxDiagnosticBytes: 32768,
} as const

export const VERIFIER_HARD_LIMITS = {
  maxCommandsPerScenario: 4096,
  maxTotalCommands: 8192,
  maxEvidenceBytes: 4 * 1024 * 1024,
  maxScenarios: 64,
  maxArtifacts: 256,
} as const

export type VerifierUnverifiedScope = typeof VERIFIER_UNVERIFIED_SCOPES[number]
export type VerifierErrorCode = 'source_conflict' | 'invalid_input' | 'empty_candidate' | 'invalid_change'

export class VerifierError extends Error {
  readonly code: VerifierErrorCode

  constructor(code: VerifierErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'VerifierError'
    this.code = code
  }
}

export interface VerifierSourceLocation {
  path: string
  line?: number
  column?: number
}

export interface VerifierDiagnostic {
  code: string
  severity: 'error' | 'warning'
  message: string
  path?: string
  line?: number
  column?: number
  suggestion?: string
  certainty?: 'certain' | 'uncertain'
}

export interface VerifierScenario {
  id: string
  label?: string
  choices: readonly number[]
  expectedEnding: string
}

export interface VerifierObservation {
  sequence: number
  command: 'start' | 'next' | 'choose'
  choice?: { index: number, id: string, label: string }
  address: string
  source?: VerifierSourceLocation
  kind?: string
  status: 'idle' | 'playing' | 'waiting-choice' | 'waiting-activity' | 'ended' | 'error'
  text?: string
  options?: readonly { id: string, label: string }[]
  effects: readonly string[]
  variablesChanged: readonly string[]
  /** Includes silently entered anchors; never fabricated from expected results. */
  entered: readonly string[]
}

export type VerifierExecutionStatus = 'passed' | 'failed' | 'blocked' | 'cancelled'
export type VerifierExecutionCode
  = | 'completed'
    | 'compile_failed'
    | 'ending_missing'
    | 'ending_mismatch'
    | 'choices_unused'
    | 'choice_required'
    | 'choice_invalid'
    | 'activity_requires_host'
    | 'runtime_error'
    | 'command_limit'
    | 'evidence_limit'
    | 'cancelled'

export interface VerifierExecution {
  scenario: VerifierScenario
  status: VerifierExecutionStatus
  code: VerifierExecutionCode
  reachedExpected: boolean
  terminalAddress?: string
  actualEnding?: string
  commands: number
  trace: readonly VerifierObservation[]
  error?: { code: string, message: string }
}

export interface VerifierArtifactRef {
  artifactId: string
  fingerprint: string
}

export interface VerifierFileChange {
  path: string
  before: string | null
  after: string | null
}

export interface VerifierProjectInput {
  id: string
  files: Readonly<Record<string, string>>
  revision?: string
  revisionScheme?: AgentRevisionScheme
}

export interface VerifierCandidateInput {
  artifacts?: readonly VerifierArtifactRef[]
  files?: Readonly<Record<string, string>>
  changes?: readonly VerifierFileChange[]
}

export interface VerifierLimits {
  maxCommandsPerScenario: number
  maxTotalCommands: number
  maxEvidenceBytes: number
}

export interface VerifierReport {
  schemaVersion: typeof VERIFIER_SCHEMA_VERSION
  producer: 'advjs-verifier'
  runnerVersion: typeof VERIFIER_RUNNER_VERSION
  projectId: string
  revisionScheme: AgentRevisionScheme
  baselineRevision: string
  snapshotRevision: string
  scope: 'saved' | 'candidate'
  artifacts: readonly VerifierArtifactRef[]
  program?: { id: string, hash: string }
  startedAt: number
  finishedAt: number
  limits: VerifierLimits
  diagnostics: readonly VerifierDiagnostic[]
  diagnosticsOmitted: number
  executions: readonly VerifierExecution[]
  voiceCoverage?: VerifierVoiceCoverage
  mediaCoverage?: VerifierMediaCoverage
  narrativeReview?: VerifierNarrativeReview
  /** Never claims rendering, audio playback, host activities, narrative consistency or exhaustive coverage. */
  unverified: readonly ['visual-rendering', 'audio-playback', 'host-activities', 'narrative-consistency', 'unspecified-paths']
}

export interface VerifierFinding {
  id: string
  kind: 'diagnostic' | 'execution' | 'voice' | 'media' | 'narrative'
  code: string
  expected: string
  actual: string
  source?: VerifierSourceLocation
  relatedSources?: readonly VerifierSourceLocation[]
  scenario?: VerifierScenario
}

const READ_PATH_RE = /^(?:adv\.config\.json|(?:README|ASSETS|LICENSE)\.md|adv\/[\w/-][\w./-]*\.(?:md|json))$/
const WRITE_PATH_RE = /^(?:adv\.config\.json|adv\/(?:world\.md|outline\.md|assets\.json|settings\/game\.json|(?:characters|chapters|scenes|locations|audio|flows|assets)\/[\w-][\w./-]*\.(?:md|json)))$/
const RUNTIME_ADDRESS_RE = /^[\w.-]+#[\w.$-]+$/
const ENDING_ADDRESS_RE = /^(?!_)\w[\w.-]*#(?!_)\w[\w.-]*$/u
const SCENARIO_ID_RE = /^[a-z][\w-]*$/i
const EXECUTION_CODES: readonly VerifierExecutionCode[] = [
  'completed',
  'compile_failed',
  'ending_missing',
  'ending_mismatch',
  'choices_unused',
  'choice_required',
  'choice_invalid',
  'activity_requires_host',
  'runtime_error',
  'command_limit',
  'evidence_limit',
  'cancelled',
]
const textEncoder = new TextEncoder()

/** Validate portable read-only project paths without imposing a 48 KiB whole-project cap. */
export function assertVerifierReadPath(path: string): void {
  if (!READ_PATH_RE.test(path) || path.split('/').some(segment => segment === '..' || segment === '.' || !segment))
    throw new TypeError(`Unsupported verifier source path: ${path}`)
}

/** Validate editable candidate overlay paths; documentation remains read-only. */
export function assertVerifierWritePath(path: string): void {
  if (!WRITE_PATH_RE.test(path) || path.split('/').some(segment => segment === '..' || segment === '.' || !segment))
    throw new TypeError(`Unsupported verifier write path: ${path}`)
}

/** Validate and clone a local project file map with no 48 KiB whole-project limit (S5). */
export function assertVerifierProjectFiles(files: Readonly<Record<string, string>>): Record<string, string> {
  if (!files || typeof files !== 'object' || Array.isArray(files))
    throw new TypeError('Verifier project files must be an object')
  const result: Record<string, string> = {}
  for (const [path, content] of Object.entries(files)) {
    assertVerifierReadPath(path)
    if (typeof content !== 'string')
      throw new TypeError(`Verifier project source must be text: ${path}`)
    result[path] = content
  }
  return result
}

function asObject(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key)))
    throw new TypeError(`Invalid ${label}`)
  return value as Record<string, unknown>
}

function asText(value: unknown, max = 200, label = 'verifier text'): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new TypeError(`Invalid ${label}`)
  return value
}

function asInteger(value: unknown, max = Number.MAX_SAFE_INTEGER, label = 'verifier integer'): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > max)
    throw new TypeError(`Invalid ${label}`)
  return Number(value)
}

function asArray(value: unknown, max: number, min = 0, label = 'verifier collection'): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    throw new TypeError(`Invalid ${label}`)
  return value
}

function asMember<const T extends string>(value: unknown, values: readonly T[], label = 'verifier enum'): T {
  if (!values.includes(value as T))
    throw new TypeError(`Invalid ${label}`)
  return value as T
}

function asAddress(value: unknown): string {
  const result = asText(value, 200, 'verifier runtime address')
  if (!RUNTIME_ADDRESS_RE.test(result))
    throw new TypeError('Invalid verifier runtime address')
  return result
}

function asLocation(value: unknown): VerifierSourceLocation {
  const source = asObject(value, ['path', 'line', 'column'], 'verifier source location')
  const path = asText(source.path, 200, 'verifier source path')
  assertVerifierReadPath(path)
  return {
    path,
    ...(source.line === undefined ? {} : { line: asInteger(source.line, 1000000, 'verifier source line') }),
    ...(source.column === undefined ? {} : { column: asInteger(source.column, 1000000, 'verifier source column') }),
  }
}

export function parseVerifierArtifactRefs(value: unknown): VerifierArtifactRef[] {
  const result = asArray(value, VERIFIER_HARD_LIMITS.maxArtifacts, 0, 'verifier artifacts').map((item) => {
    const source = asObject(item, ['artifactId', 'fingerprint'], 'verifier artifact reference')
    return {
      artifactId: asText(source.artifactId, 200, 'verifier artifact id'),
      fingerprint: asText(source.fingerprint, 200, 'verifier artifact fingerprint'),
    }
  })
  if (new Set(result.map(item => item.artifactId)).size !== result.length)
    throw new TypeError('Duplicate verifier artifact id')
  return result
}

export function parseVerifierScenarios(value: unknown): VerifierScenario[] {
  const scenarios = asArray(value, VERIFIER_HARD_LIMITS.maxScenarios, 1, 'verifier scenarios').map((item): VerifierScenario => {
    const source = asObject(item, ['id', 'label', 'choices', 'expectedEnding'], 'verifier scenario')
    const id = asText(source.id, 64, 'verifier scenario id')
    if (!SCENARIO_ID_RE.test(id))
      throw new TypeError('Invalid verifier scenario id')
    const expectedEnding = asText(source.expectedEnding, 140, 'verifier expected ending')
    if (!ENDING_ADDRESS_RE.test(expectedEnding))
      throw new TypeError('Invalid verifier expected ending address')
    const choices = asArray(source.choices, 128, 0, 'verifier scenario choices')
      .map(choice => asInteger(choice, 31, 'verifier choice index'))
    return {
      id,
      ...(source.label === undefined ? {} : { label: asText(source.label, 200, 'verifier scenario label') }),
      choices,
      expectedEnding,
    }
  })
  if (new Set(scenarios.map(item => item.id)).size !== scenarios.length)
    throw new TypeError('Duplicate verifier scenario id')
  return scenarios
}

/** Validate a verifier report without allowing forged authority, missing traces, or weakened unverified declarations. */
export function parseVerifierReport(value: unknown): VerifierReport {
  const root = asObject(value, [
    'schemaVersion',
    'producer',
    'runnerVersion',
    'projectId',
    'revisionScheme',
    'baselineRevision',
    'snapshotRevision',
    'scope',
    'artifacts',
    'program',
    'startedAt',
    'finishedAt',
    'limits',
    'diagnostics',
    'diagnosticsOmitted',
    'executions',
    'voiceCoverage',
    'mediaCoverage',
    'narrativeReview',
    'unverified',
  ], 'verifier report authority')
  if (root.schemaVersion !== VERIFIER_SCHEMA_VERSION || root.producer !== 'advjs-verifier' || root.runnerVersion !== VERIFIER_RUNNER_VERSION)
    throw new TypeError('Unsupported verifier report protocol')

  const limitsRaw = asObject(root.limits, ['maxCommandsPerScenario', 'maxTotalCommands', 'maxEvidenceBytes'], 'verifier report limits')
  const limits: VerifierLimits = {
    maxCommandsPerScenario: asInteger(limitsRaw.maxCommandsPerScenario, VERIFIER_HARD_LIMITS.maxCommandsPerScenario, 'maxCommandsPerScenario'),
    maxTotalCommands: asInteger(limitsRaw.maxTotalCommands, VERIFIER_HARD_LIMITS.maxTotalCommands, 'maxTotalCommands'),
    maxEvidenceBytes: asInteger(limitsRaw.maxEvidenceBytes, VERIFIER_HARD_LIMITS.maxEvidenceBytes, 'maxEvidenceBytes'),
  }
  if (limits.maxCommandsPerScenario < 1 || limits.maxTotalCommands < 1 || limits.maxEvidenceBytes < 1)
    throw new TypeError('Invalid verifier report limits')

  const reportBytes = textEncoder.encode(JSON.stringify(value)).byteLength
  if (reportBytes > limits.maxEvidenceBytes + VERIFIER_DEFAULT_LIMITS.maxDiagnosticBytes + 131072)
    throw new TypeError('Verifier report exceeds the declared evidence budget')

  const diagnostics = asArray(root.diagnostics, VERIFIER_DEFAULT_LIMITS.maxDiagnostics, 0, 'verifier diagnostics').map((raw): VerifierDiagnostic => {
    const item = asObject(raw, ['code', 'severity', 'message', 'path', 'line', 'column', 'suggestion', 'certainty'], 'verifier diagnostic')
    return {
      code: asText(item.code, 200, 'diagnostic code'),
      severity: asMember(item.severity, ['error', 'warning'] as const, 'diagnostic severity'),
      message: asText(item.message, 4000, 'diagnostic message'),
      ...(item.path === undefined ? {} : asLocation({ path: item.path, line: item.line, column: item.column })),
      ...(item.suggestion === undefined ? {} : { suggestion: asText(item.suggestion, 4000, 'diagnostic suggestion') }),
      ...(item.certainty === undefined ? {} : { certainty: asMember(item.certainty, ['certain', 'uncertain'] as const, 'diagnostic certainty') }),
    }
  })

  const executions = asArray(root.executions, VERIFIER_HARD_LIMITS.maxScenarios, 1, 'verifier executions').map((raw): VerifierExecution => {
    const item = asObject(raw, ['scenario', 'status', 'code', 'reachedExpected', 'terminalAddress', 'actualEnding', 'commands', 'trace', 'error'], 'verifier execution')
    if (typeof item.reachedExpected !== 'boolean')
      throw new TypeError('Invalid verifier reachedExpected flag')
    const scenario = parseVerifierScenarios([item.scenario])[0]!
    const trace = asArray(item.trace, limits.maxCommandsPerScenario, 0, 'verifier trace').map((rawStep): VerifierObservation => {
      const step = asObject(rawStep, ['sequence', 'command', 'choice', 'address', 'source', 'kind', 'status', 'text', 'options', 'effects', 'variablesChanged', 'entered'], 'verifier observation')
      const choice = step.choice === undefined ? undefined : asObject(step.choice, ['index', 'id', 'label'], 'verifier choice')
      return {
        sequence: asInteger(step.sequence, limits.maxCommandsPerScenario, 'trace sequence'),
        command: asMember(step.command, ['start', 'next', 'choose'] as const, 'trace command'),
        address: asAddress(step.address),
        status: asMember(step.status, ['idle', 'playing', 'waiting-choice', 'waiting-activity', 'ended', 'error'] as const, 'trace status'),
        ...(choice ? { choice: { index: asInteger(choice.index, 31, 'choice index'), id: asText(choice.id, 200, 'choice id'), label: asText(choice.label, 48000, 'choice label') } } : {}),
        ...(step.source === undefined ? {} : { source: asLocation(step.source) }),
        ...(step.kind === undefined ? {} : { kind: asText(step.kind, 200, 'node kind') }),
        ...(step.text === undefined ? {} : { text: typeof step.text === 'string' && !step.text ? '' : asText(step.text, 512000, 'dialogue text') }),
        ...(step.options === undefined
          ? {}
          : {
              options: asArray(step.options, 256, 0, 'choice options').map((rawOption) => {
                const option = asObject(rawOption, ['id', 'label'], 'choice option')
                return { id: asText(option.id, 200, 'option id'), label: asText(option.label, 48000, 'option label') }
              }),
            }),
        effects: asArray(step.effects, 2048, 0, 'trace effects').map(effect => asText(effect, 200, 'trace effect')),
        variablesChanged: asArray(step.variablesChanged, 2048, 0, 'trace variables').map(variable => asText(variable, 48000, 'trace variable')),
        entered: asArray(step.entered, 2048, 0, 'trace entered addresses').map(asAddress),
      }
    })
    const commands = asInteger(item.commands, limits.maxCommandsPerScenario, 'execution commands')
    const status = asMember(item.status, ['passed', 'failed', 'blocked', 'cancelled'] as const, 'execution status')
    const code = asMember(item.code, EXECUTION_CODES, 'execution code')
    if (trace.some((step, index) => step.sequence !== index + 1 || (step.command === 'start') !== (index === 0) || (step.command === 'choose') !== Boolean(step.choice))
      || trace.length > commands
      || (commands !== trace.length && code !== 'evidence_limit')) {
      throw new TypeError('Invalid verifier command sequence')
    }
    const chosen = trace.flatMap(step => step.choice ? [step.choice.index] : [])
    if (chosen.some((choiceIndex, index) => choiceIndex !== scenario.choices[index])
      || (status === 'passed' && (code !== 'completed' || !item.reachedExpected || item.actualEnding !== scenario.expectedEnding || trace.at(-1)?.status !== 'ended' || commands !== trace.length || chosen.length !== scenario.choices.length))) {
      throw new TypeError('Inconsistent reported verifier execution result')
    }
    if ((status === 'passed') !== (code === 'completed')
      || (status === 'cancelled') !== (code === 'cancelled')
      || item.reachedExpected !== trace.some(step => step.entered.includes(scenario.expectedEnding))
      || (item.terminalAddress !== undefined && (trace.at(-1)?.status !== 'ended' || trace.at(-1)?.address !== item.terminalAddress))) {
      throw new TypeError('Inconsistent reported verifier ending evidence')
    }
    const error = item.error === undefined ? undefined : asObject(item.error, ['code', 'message'], 'execution error')
    return {
      scenario,
      status,
      code,
      reachedExpected: item.reachedExpected,
      commands,
      trace,
      ...(item.terminalAddress === undefined ? {} : { terminalAddress: asAddress(item.terminalAddress) }),
      ...(item.actualEnding === undefined ? {} : { actualEnding: asAddress(item.actualEnding) }),
      ...(error ? { error: { code: asText(error.code, 200, 'error code'), message: asText(error.message, 4000, 'error message') } } : {}),
    }
  })

  if (new Set(executions.map(item => item.scenario.id)).size !== executions.length
    || executions.reduce((sum, item) => sum + item.commands, 0) > limits.maxTotalCommands) {
    throw new TypeError('Invalid verifier scope or shared command budget')
  }
  const traceBytes = executions.flatMap(item => item.trace).reduce((sum, item) => sum + textEncoder.encode(JSON.stringify(item)).byteLength, 0)
  const diagBytes = textEncoder.encode(JSON.stringify(diagnostics)).byteLength
  if (traceBytes > limits.maxEvidenceBytes || diagBytes > VERIFIER_DEFAULT_LIMITS.maxDiagnosticBytes + 256)
    throw new TypeError('Verifier evidence exceeds its declared budget')

  if (JSON.stringify(root.unverified) !== JSON.stringify(VERIFIER_UNVERIFIED_SCOPES))
    throw new TypeError('A headless verifier report cannot claim media, host, narrative or exhaustive coverage')

  const program = root.program === undefined ? undefined : asObject(root.program, ['id', 'hash'], 'verifier program')
  const artifacts = parseVerifierArtifactRefs(root.artifacts)
  const revisionScheme = asMember(root.revisionScheme, ['canonical-v1', 'legacy-all-files-v1'] as const, 'revisionScheme')
  const baselineRevision = asText(root.baselineRevision, 200, 'baselineRevision')
  const snapshotRevision = asText(root.snapshotRevision, 200, 'snapshotRevision')
  const voiceCoverage = root.voiceCoverage === undefined ? undefined : parseVerifierVoiceCoverage(root.voiceCoverage)
  const mediaCoverage = root.mediaCoverage === undefined ? undefined : parseVerifierMediaCoverage(root.mediaCoverage)
  const narrativeReview = root.narrativeReview === undefined ? undefined : parseVerifierNarrativeReview(root.narrativeReview)
  if (narrativeReview && narrativeReview.snapshotRevision !== snapshotRevision)
    throw new TypeError('Verifier narrative snapshot mismatch')
  if (voiceCoverage && (voiceCoverage.snapshotRevision !== snapshotRevision || !program))
    throw new TypeError('Verifier voice snapshot mismatch')
  if (mediaCoverage && (mediaCoverage.snapshotRevision !== snapshotRevision || !program))
    throw new TypeError('Verifier media snapshot mismatch')

  const scope = asMember(root.scope, ['saved', 'candidate'] as const, 'verifier scope')
  if (scope === 'saved' && artifacts.length > 0)
    throw new TypeError('Saved verifier scope cannot attach candidate artifacts')

  const startedAt = asInteger(root.startedAt, Number.MAX_SAFE_INTEGER, 'startedAt')
  const finishedAt = asInteger(root.finishedAt, Number.MAX_SAFE_INTEGER, 'finishedAt')
  if (finishedAt < startedAt || (!program && executions.some(item => item.commands > 0 || item.status === 'passed')))
    throw new TypeError('Invalid verifier execution metadata')
  if (diagnostics.some(item => item.severity === 'error') && executions.some(item => item.status === 'passed'))
    throw new TypeError('Blocking diagnostics cannot be presented as a passing execution')

  return {
    schemaVersion: VERIFIER_SCHEMA_VERSION,
    producer: 'advjs-verifier',
    runnerVersion: VERIFIER_RUNNER_VERSION,
    projectId: asText(root.projectId, 200, 'projectId'),
    revisionScheme,
    baselineRevision,
    snapshotRevision,
    scope,
    artifacts,
    ...(program ? { program: { id: asText(program.id, 200, 'program id'), hash: asText(program.hash, 200, 'program hash') } } : {}),
    startedAt,
    finishedAt,
    limits,
    diagnostics,
    diagnosticsOmitted: asInteger(root.diagnosticsOmitted, Number.MAX_SAFE_INTEGER, 'diagnosticsOmitted'),
    executions,
    ...(voiceCoverage ? { voiceCoverage } : {}),
    ...(mediaCoverage ? { mediaCoverage } : {}),
    ...(narrativeReview ? { narrativeReview } : {}),
    unverified: VERIFIER_UNVERIFIED_SCOPES,
  }
}
