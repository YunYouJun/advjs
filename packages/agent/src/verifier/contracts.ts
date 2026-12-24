import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { VerifierMediaCoverage, VerifierVoiceCoverage } from './coverage'
import type { VerifierNarrativeReview } from './narrative'
import { parseVerifierMediaCoverage, parseVerifierVoiceCoverage } from './coverage'
import { parseVerifierNarrativeReview } from './narrative'
import {
  assertSafeVerifierReportPath,
  assertVerifierReadPath,
  assertVerifierWritePath,
  DEFAULT_VERIFIER_ROOT,
  isSafeVerifierReadPath,
  isSafeVerifierReportPath,
  isSafeVerifierWritePath,
  MAX_VERIFIER_PATH_LENGTH,
  resolveVerifierProjectRoot,
} from './paths'

export {
  assertSafeVerifierReportPath,
  assertVerifierReadPath,
  assertVerifierWritePath,
  DEFAULT_VERIFIER_ROOT,
  isSafeVerifierReadPath,
  isSafeVerifierReportPath,
  isSafeVerifierWritePath,
  MAX_VERIFIER_PATH_LENGTH,
  resolveVerifierProjectRoot,
}

export const VERIFIER_SCHEMA_VERSION = 1 as const
export const VERIFIER_RUNNER_VERSION = 'advjs-verifier-v1' as const

export const VERIFIER_UNVERIFIED_SCOPES = Object.freeze([
  'visual-rendering',
  'audio-playback',
  'host-activities',
  'narrative-consistency',
  'unspecified-paths',
] as const)

const CANONICAL_UNVERIFIED_SCOPES = Object.freeze([
  'visual-rendering',
  'audio-playback',
  'host-activities',
  'narrative-consistency',
  'unspecified-paths',
] as const)

export const VERIFIER_DEFAULT_LIMITS = Object.freeze({
  maxCommandsPerScenario: 256,
  maxTotalCommands: 512,
  maxEvidenceBytes: 196608,
  maxDiagnostics: 128,
  maxDiagnosticBytes: 32768,
  maxFiles: 512,
  maxFileBytes: 1 * 1024 * 1024,
  maxTotalBytes: 4 * 1024 * 1024,
  maxChanges: 128,
} as const)

export const VERIFIER_HARD_LIMITS = Object.freeze({
  maxCommandsPerScenario: 4096,
  maxTotalCommands: 8192,
  maxEvidenceBytes: 4 * 1024 * 1024,
  maxScenarios: 64,
  maxArtifacts: 256,
  maxFiles: 2048,
  maxFileBytes: 4 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxChanges: 512,
} as const)

export const VERIFIER_OBSERVATION_LIMITS = Object.freeze({
  maxOptions: 256,
  maxTextLength: 512000,
  maxLabelLength: 48000,
  maxEffects: 2048,
  maxVariablesChanged: 2048,
  maxEntered: 2048,
  maxChoiceIndex: 31,
  maxScenarioChoices: 128,
} as const)

export type VerifierUnverifiedScope = typeof VERIFIER_UNVERIFIED_SCOPES[number]
export type VerifierErrorCode = 'source_conflict' | 'invalid_input' | 'empty_candidate' | 'invalid_change' | 'resource_limit'
export type VerifierArtifactProvenance = 'declared' | 'verified'
export type VerifierCompilationMode = 'strict' | 'relaxed'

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
  /** Trusted, navigable project source path validated against allowed paths. */
  path?: string
  /** Display-only reference preserved when a diagnostic points at an unsupported or unsafe path. */
  displayPath?: string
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
  maxFiles: number
  maxFileBytes: number
  maxTotalBytes: number
  maxChanges: number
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
  compilationMode: VerifierCompilationMode
  artifacts: readonly VerifierArtifactRef[]
  /** Distinguishes caller-supplied artifact refs ('declared') from trusted materialization ('verified'). */
  artifactProvenance?: VerifierArtifactProvenance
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

const RUNTIME_ADDRESS_RE = /^[\w.-]+#[\w.$-]+$/
const ENDING_ADDRESS_RE = /^(?!_)\w[\w.-]*#(?!_)\w[\w.-]*$/u
const SCENARIO_ID_RE = /^[a-z][\w-]*$/i
const SHA256_PREFIXED_RE = /^sha256:[a-f0-9]{64}$/
const CONTROL_CHAR_RE = /\p{Cc}/u
const EXECUTION_CODES: readonly VerifierExecutionCode[] = Object.freeze([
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
])
const textEncoder = new TextEncoder()

/** Create a fresh runtime-frozen copy of the authoritative `unverified` tuple. */
export function createFrozenUnverifiedScopes(): VerifierReport['unverified'] {
  return Object.freeze([...CANONICAL_UNVERIFIED_SCOPES]) as unknown as VerifierReport['unverified']
}

/** Validate and clone a local project file map with independent local resource limits (no 48 KiB coupling). */
export function assertVerifierProjectFiles(
  files: Readonly<Record<string, string>>,
  limits: {
    maxFiles?: number
    maxFileBytes?: number
    maxTotalBytes?: number
  } = {},
): Record<string, string> {
  if (!files || typeof files !== 'object' || Array.isArray(files))
    throw new TypeError('Verifier project files must be an object')
  const maxFiles = limits.maxFiles ?? VERIFIER_DEFAULT_LIMITS.maxFiles
  const maxFileBytes = limits.maxFileBytes ?? VERIFIER_DEFAULT_LIMITS.maxFileBytes
  const maxTotalBytes = limits.maxTotalBytes ?? VERIFIER_DEFAULT_LIMITS.maxTotalBytes
  const entries = Object.entries(files)
  if (entries.length > maxFiles)
    throw new VerifierError('resource_limit', `Verifier project exceeds file count limit (${entries.length} > ${maxFiles})`)

  // Copy raw string entries synchronously before reading `adv.config.json`.
  const rawCopy: Record<string, string> = {}
  let totalBytes = 0
  for (const [path, content] of entries) {
    if (typeof content !== 'string')
      throw new TypeError(`Verifier project source must be text: ${path}`)
    const bytes = textEncoder.encode(content).byteLength
    if (bytes > maxFileBytes)
      throw new VerifierError('resource_limit', `Verifier source file exceeds byte limit: ${path} (${bytes} > ${maxFileBytes})`)
    totalBytes += bytes
    if (totalBytes > maxTotalBytes)
      throw new VerifierError('resource_limit', `Verifier project exceeds total byte limit (${totalBytes} > ${maxTotalBytes})`)
    rawCopy[path] = content
  }

  const root = resolveVerifierProjectRoot(rawCopy)
  const result: Record<string, string> = {}
  for (const [path, content] of Object.entries(rawCopy)) {
    assertVerifierReadPath(path, root)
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

function addressChapter(address: string): string {
  return address.slice(0, address.indexOf('#'))
}

function asLocation(value: unknown): VerifierSourceLocation {
  const source = asObject(value, ['path', 'line', 'column'], 'verifier source location')
  const path = asText(source.path, MAX_VERIFIER_PATH_LENGTH, 'verifier source path')
  assertSafeVerifierReportPath(path)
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
    const choices = asArray(source.choices, VERIFIER_OBSERVATION_LIMITS.maxScenarioChoices, 0, 'verifier scenario choices')
      .map(choice => asInteger(choice, VERIFIER_OBSERVATION_LIMITS.maxChoiceIndex, 'verifier choice index'))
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

function assertEndingTraceConsistency(
  trace: readonly VerifierObservation[],
  actualEnding: string,
  terminalAddress: string,
): void {
  const endingChapter = addressChapter(actualEnding)
  if (addressChapter(terminalAddress) !== endingChapter)
    throw new TypeError('Inconsistent reported verifier ending evidence')
  const enterStepIndex = trace.findIndex(step => step.entered.includes(actualEnding))
  if (enterStepIndex < 0)
    throw new TypeError('Inconsistent reported verifier ending evidence')
  for (let i = enterStepIndex; i < trace.length; i++) {
    const step = trace[i]!
    if (i > enterStepIndex && (step.command === 'choose' || step.status === 'waiting-activity' || step.status === 'error'))
      throw new TypeError('Inconsistent reported verifier ending evidence')
    if (i < trace.length - 1 && step.status === 'waiting-choice')
      throw new TypeError('Inconsistent reported verifier ending evidence')
    const startOffset = i === enterStepIndex ? step.entered.indexOf(actualEnding) : 0
    for (let j = startOffset; j < step.entered.length; j++) {
      if (addressChapter(step.entered[j]!) !== endingChapter)
        throw new TypeError('Inconsistent reported verifier ending evidence')
    }
    if (addressChapter(step.address) !== endingChapter)
      throw new TypeError('Inconsistent reported verifier ending evidence')
  }
}

/**
 * Validate a verifier report's structural, trace-transition, digest, and `unverified`
 * invariants without granting authority to forged or contradictory payloads.
 * Note: confirming an unambiguous same-chapter ending tail against the program
 * graph still requires re-running `verifyProject()` with the compiled `RuntimeProgram`.
 */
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
    'compilationMode',
    'artifacts',
    'artifactProvenance',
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

  const limitsRaw = asObject(root.limits, [
    'maxCommandsPerScenario',
    'maxTotalCommands',
    'maxEvidenceBytes',
    'maxFiles',
    'maxFileBytes',
    'maxTotalBytes',
    'maxChanges',
  ], 'verifier report limits')
  const limits: VerifierLimits = Object.freeze({
    maxCommandsPerScenario: asInteger(limitsRaw.maxCommandsPerScenario, VERIFIER_HARD_LIMITS.maxCommandsPerScenario, 'maxCommandsPerScenario'),
    maxTotalCommands: asInteger(limitsRaw.maxTotalCommands, VERIFIER_HARD_LIMITS.maxTotalCommands, 'maxTotalCommands'),
    maxEvidenceBytes: asInteger(limitsRaw.maxEvidenceBytes, VERIFIER_HARD_LIMITS.maxEvidenceBytes, 'maxEvidenceBytes'),
    maxFiles: asInteger(limitsRaw.maxFiles, VERIFIER_HARD_LIMITS.maxFiles, 'maxFiles'),
    maxFileBytes: asInteger(limitsRaw.maxFileBytes, VERIFIER_HARD_LIMITS.maxFileBytes, 'maxFileBytes'),
    maxTotalBytes: asInteger(limitsRaw.maxTotalBytes, VERIFIER_HARD_LIMITS.maxTotalBytes, 'maxTotalBytes'),
    maxChanges: asInteger(limitsRaw.maxChanges, VERIFIER_HARD_LIMITS.maxChanges, 'maxChanges'),
  })
  if (limits.maxCommandsPerScenario < 1
    || limits.maxTotalCommands < 1
    || limits.maxEvidenceBytes < 1
    || limits.maxFiles < 1
    || limits.maxFileBytes < 1
    || limits.maxTotalBytes < 1
    || limits.maxChanges < 1) {
    throw new TypeError('Invalid verifier report limits')
  }

  const reportBytes = textEncoder.encode(JSON.stringify(value)).byteLength
  if (reportBytes > limits.maxEvidenceBytes + VERIFIER_DEFAULT_LIMITS.maxDiagnosticBytes + 131072)
    throw new TypeError('Verifier report exceeds the declared evidence budget')

  const diagnostics = asArray(root.diagnostics, VERIFIER_DEFAULT_LIMITS.maxDiagnostics, 0, 'verifier diagnostics').map((raw): VerifierDiagnostic => {
    const item = asObject(raw, ['code', 'severity', 'message', 'path', 'displayPath', 'line', 'column', 'suggestion', 'certainty'], 'verifier diagnostic')
    if (item.path !== undefined && item.displayPath !== undefined)
      throw new TypeError('Verifier diagnostic cannot specify both path and displayPath')
    const displayPath = item.displayPath === undefined ? undefined : asText(item.displayPath, MAX_VERIFIER_PATH_LENGTH, 'diagnostic displayPath')
    if (displayPath !== undefined && CONTROL_CHAR_RE.test(displayPath))
      throw new TypeError('Invalid diagnostic displayPath')
    return {
      code: asText(item.code, 200, 'diagnostic code'),
      severity: asMember(item.severity, ['error', 'warning'] as const, 'diagnostic severity'),
      message: asText(item.message, 4000, 'diagnostic message'),
      ...(item.path === undefined ? {} : asLocation({ path: item.path, line: item.line, column: item.column })),
      ...(displayPath === undefined ? {} : { displayPath }),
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
        ...(choice
          ? {
              choice: {
                index: asInteger(choice.index, VERIFIER_OBSERVATION_LIMITS.maxChoiceIndex, 'choice index'),
                id: asText(choice.id, 200, 'choice id'),
                label: asText(choice.label, VERIFIER_OBSERVATION_LIMITS.maxLabelLength, 'choice label'),
              },
            }
          : {}),
        ...(step.source === undefined ? {} : { source: asLocation(step.source) }),
        ...(step.kind === undefined ? {} : { kind: asText(step.kind, 200, 'node kind') }),
        ...(step.text === undefined ? {} : { text: typeof step.text === 'string' && !step.text ? '' : asText(step.text, VERIFIER_OBSERVATION_LIMITS.maxTextLength, 'dialogue text') }),
        ...(step.options === undefined
          ? {}
          : {
              options: asArray(step.options, VERIFIER_OBSERVATION_LIMITS.maxOptions, 0, 'choice options').map((rawOption) => {
                const option = asObject(rawOption, ['id', 'label'], 'choice option')
                return {
                  id: asText(option.id, 200, 'option id'),
                  label: asText(option.label, VERIFIER_OBSERVATION_LIMITS.maxLabelLength, 'option label'),
                }
              }),
            }),
        effects: asArray(step.effects, VERIFIER_OBSERVATION_LIMITS.maxEffects, 0, 'trace effects').map(effect => asText(effect, 200, 'trace effect')),
        variablesChanged: asArray(step.variablesChanged, VERIFIER_OBSERVATION_LIMITS.maxVariablesChanged, 0, 'trace variables').map(variable => asText(variable, VERIFIER_OBSERVATION_LIMITS.maxLabelLength, 'trace variable')),
        entered: asArray(step.entered, VERIFIER_OBSERVATION_LIMITS.maxEntered, 0, 'trace entered addresses').map(asAddress),
      }
    })
    const commands = asInteger(item.commands, limits.maxCommandsPerScenario, 'execution commands')
    const status = asMember(item.status, ['passed', 'failed', 'blocked', 'cancelled'] as const, 'execution status')
    const code = asMember(item.code, EXECUTION_CODES, 'execution code')
    const allEntered = new Set<string>()
    for (let index = 0; index < trace.length; index++) {
      const step = trace[index]!
      if (step.sequence !== index + 1
        || (step.command === 'start') !== (index === 0)
        || (step.command === 'choose') !== Boolean(step.choice)) {
        throw new TypeError('Invalid verifier command sequence')
      }
      if (step.status === 'waiting-choice' && !step.options)
        throw new TypeError('Invalid verifier command sequence: waiting-choice requires options')
      if (index > 0) {
        const prev = trace[index - 1]!
        if (prev.status === 'ended' || prev.status === 'error' || prev.status === 'waiting-activity' || prev.status === 'idle')
          throw new TypeError('Invalid verifier command transition')
        if (prev.status === 'playing' && step.command !== 'next')
          throw new TypeError('Invalid verifier command transition: choose cannot follow playing')
        if (prev.status === 'waiting-choice') {
          if (step.command !== 'choose' || !step.choice || !prev.options)
            throw new TypeError('Invalid verifier command transition: waiting-choice requires choose')
          const selected = prev.options[step.choice.index]
          if (!selected || selected.id !== step.choice.id || selected.label !== step.choice.label)
            throw new TypeError('Invalid verifier command transition: chosen option missing or mismatched')
        }
      }
      for (const addr of step.entered) {
        if (allEntered.has(addr))
          throw new TypeError('Duplicate entered address in verifier trace')
        allEntered.add(addr)
      }
    }
    if (trace.length > commands
      || (commands !== trace.length && code !== 'evidence_limit')
      || (code === 'evidence_limit' && commands - trace.length > 1)) {
      throw new TypeError('Invalid verifier command sequence')
    }

    const terminalAddress = item.terminalAddress === undefined ? undefined : asAddress(item.terminalAddress)
    const actualEnding = item.actualEnding === undefined ? undefined : asAddress(item.actualEnding)
    const lastStep = trace.at(-1)
    if (lastStep?.status === 'ended' && terminalAddress !== lastStep.address)
      throw new TypeError('Inconsistent reported verifier ending evidence')
    if (terminalAddress !== undefined && (lastStep?.status !== 'ended' || lastStep.address !== terminalAddress))
      throw new TypeError('Inconsistent reported verifier ending evidence')

    const chosen = trace.flatMap(step => step.choice ? [step.choice.index] : [])
    if (chosen.some((choiceIndex, index) => choiceIndex !== scenario.choices[index]))
      throw new TypeError('Inconsistent reported verifier execution result')
    if (status === 'passed' && (
      code !== 'completed'
      || !item.reachedExpected
      || terminalAddress === undefined
      || actualEnding !== scenario.expectedEnding
      || lastStep?.status !== 'ended'
      || commands !== trace.length
      || chosen.length !== scenario.choices.length
    )) {
      throw new TypeError('Inconsistent reported verifier execution result')
    }
    if ((status === 'passed') !== (code === 'completed')
      || (status === 'cancelled') !== (code === 'cancelled')
      || item.reachedExpected !== trace.some(step => step.entered.includes(scenario.expectedEnding))) {
      throw new TypeError('Inconsistent reported verifier ending evidence')
    }
    if (actualEnding !== undefined) {
      if (terminalAddress === undefined)
        throw new TypeError('Inconsistent reported verifier ending evidence')
      assertEndingTraceConsistency(trace, actualEnding, terminalAddress)
    }

    const error = item.error === undefined ? undefined : asObject(item.error, ['code', 'message'], 'execution error')
    return {
      scenario,
      status,
      code,
      reachedExpected: item.reachedExpected,
      commands,
      trace,
      ...(terminalAddress === undefined ? {} : { terminalAddress }),
      ...(actualEnding === undefined ? {} : { actualEnding }),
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

  if (JSON.stringify(root.unverified) !== JSON.stringify(CANONICAL_UNVERIFIED_SCOPES))
    throw new TypeError('A headless verifier report cannot claim media, host, narrative or exhaustive coverage')

  const program = root.program === undefined ? undefined : asObject(root.program, ['id', 'hash'], 'verifier program')
  const artifacts = parseVerifierArtifactRefs(root.artifacts)
  const artifactProvenance = root.artifactProvenance === undefined
    ? undefined
    : asMember(root.artifactProvenance, ['declared', 'verified'] as const, 'artifactProvenance')
  const revisionScheme = asMember(root.revisionScheme, ['canonical-v1', 'legacy-all-files-v1'] as const, 'revisionScheme')
  const compilationMode = asMember(root.compilationMode, ['strict', 'relaxed'] as const, 'compilationMode')
  const baselineRevision = asText(root.baselineRevision, 200, 'baselineRevision')
  const snapshotRevision = asText(root.snapshotRevision, 200, 'snapshotRevision')
  const voiceCoverage = root.voiceCoverage === undefined ? undefined : parseVerifierVoiceCoverage(root.voiceCoverage)
  const mediaCoverage = root.mediaCoverage === undefined ? undefined : parseVerifierMediaCoverage(root.mediaCoverage)
  const narrativeReview = root.narrativeReview === undefined ? undefined : parseVerifierNarrativeReview(root.narrativeReview)

  const preAbortedCancelled = !program
    && !voiceCoverage
    && !mediaCoverage
    && !narrativeReview
    && executions.every(item => item.status === 'cancelled' && item.commands === 0 && item.trace.length === 0)
  const baselineValid = SHA256_PREFIXED_RE.test(baselineRevision) || (preAbortedCancelled && baselineRevision === 'uncomputed')
  const snapshotValid = SHA256_PREFIXED_RE.test(snapshotRevision) || (preAbortedCancelled && snapshotRevision === 'uncomputed')
  if (!baselineValid || !snapshotValid)
    throw new TypeError('Invalid verifier revision digest format')

  if (narrativeReview && narrativeReview.snapshotRevision !== snapshotRevision)
    throw new TypeError('Verifier narrative snapshot mismatch')
  if (voiceCoverage && (voiceCoverage.snapshotRevision !== snapshotRevision || !program))
    throw new TypeError('Verifier voice snapshot mismatch')
  if (mediaCoverage && (mediaCoverage.snapshotRevision !== snapshotRevision || !program))
    throw new TypeError('Verifier media snapshot mismatch')

  const scope = asMember(root.scope, ['saved', 'candidate'] as const, 'verifier scope')
  if (scope === 'saved') {
    if (artifacts.length > 0 || artifactProvenance !== undefined)
      throw new TypeError('Saved verifier scope cannot attach candidate artifacts')
    if (baselineRevision !== snapshotRevision)
      throw new TypeError('Saved verifier snapshotRevision must match baselineRevision')
  }
  else {
    if (artifacts.length > 0 && artifactProvenance === undefined)
      throw new TypeError('Candidate artifacts require explicit artifactProvenance')
    if (artifacts.length === 0 && artifactProvenance !== undefined)
      throw new TypeError('Empty candidate artifacts cannot carry artifactProvenance')
  }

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
    compilationMode,
    artifacts,
    ...(artifactProvenance ? { artifactProvenance } : {}),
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
    unverified: createFrozenUnverifiedScopes(),
  }
}
