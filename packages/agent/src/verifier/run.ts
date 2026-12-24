import type { JsonObject, RuntimeAddress, RuntimeChoice, RuntimeProgram } from '@advjs/types'
import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type {
  VerifierArtifactRef,
  VerifierCandidateInput,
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
import type { VerifierMediaCoverageInspector, VerifierVoiceCoverageInspector } from './coverage'
import type { VerifierNarrativeInput } from './narrative'
import { compileProject, createAdvRuntime } from '@advjs/core'
import { computeCanonicalProjectRevision } from '../proposals/fingerprints'
import { computeAgentProjectRevision } from '../proposals/review'
import {
  assertVerifierProjectFiles,
  assertVerifierWritePath,
  parseVerifierArtifactRefs,
  parseVerifierReport,
  parseVerifierScenarios,
  VERIFIER_DEFAULT_LIMITS,
  VERIFIER_HARD_LIMITS,
  VERIFIER_RUNNER_VERSION,
  VERIFIER_SCHEMA_VERSION,
  VERIFIER_UNVERIFIED_SCOPES,
  VerifierError,
} from './contracts'
import { parseVerifierMediaCoverage, parseVerifierVoiceCoverage } from './coverage'
import { createVerifierNarrativeReview } from './narrative'

export interface VerifyProjectInput {
  project: VerifierProjectInput
  scenarios: readonly VerifierScenario[]
  candidate?: VerifierCandidateInput
  narrative?: VerifierNarrativeInput
}

export interface VerifyProjectOptions {
  maxCommandsPerScenario?: number
  maxTotalCommands?: number
  maxEvidenceBytes?: number
  signal?: AbortSignal
  yieldControl?: () => Promise<void>
  now?: () => number
  inspectVoiceCoverage?: VerifierVoiceCoverageInspector
  inspectMediaCoverage?: VerifierMediaCoverageInspector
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
  voiceIssues: number
  mediaIssues: number
  narrativeConfirmed: number
  narrativeDismissed: number
  narrativePending: number
  unverified: VerifierReport['unverified']
}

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
  project: VerifierProjectInput,
): Promise<{ scheme: AgentRevisionScheme, revision: string }> {
  if (project.revisionScheme) {
    const computed = await computeRevisionByScheme(files, project.revisionScheme)
    if (project.revision !== undefined && project.revision !== computed)
      throw new VerifierError('source_conflict', `VERIFIER_SOURCE_CONFLICT: expected ${project.revisionScheme} revision`)
    return { scheme: project.revisionScheme, revision: computed }
  }
  const canonical = await computeRevisionByScheme(files, 'canonical-v1')
  if (project.revision === undefined || project.revision === canonical)
    return { scheme: 'canonical-v1', revision: canonical }
  const legacy = await computeRevisionByScheme(files, 'legacy-all-files-v1')
  if (project.revision === legacy)
    return { scheme: 'legacy-all-files-v1', revision: legacy }
  throw new VerifierError('source_conflict', 'VERIFIER_SOURCE_CONFLICT: project revision mismatch')
}

function overlayVerifierChanges(
  baseline: Readonly<Record<string, string>>,
  changes: readonly VerifierFileChange[],
): Record<string, string> {
  const next = { ...baseline }
  const seen = new Set<string>()
  for (const change of changes) {
    assertVerifierWritePath(change.path)
    if (seen.has(change.path))
      throw new VerifierError('invalid_change', `Duplicate candidate change path: ${change.path}`)
    seen.add(change.path)
    if (change.before === null && change.after === null)
      throw new VerifierError('invalid_change', `Empty candidate change: ${change.path}`)
    if ((baseline[change.path] ?? null) !== change.before)
      throw new VerifierError('source_conflict', `VERIFIER_SOURCE_CONFLICT:${change.path}`)
    if (change.after === null)
      delete next[change.path]
    else
      next[change.path] = change.after
  }
  return next
}

function resolveCandidateFiles(
  baselineFiles: Readonly<Record<string, string>>,
  candidate: VerifierCandidateInput,
): { files: Record<string, string>, artifacts: VerifierArtifactRef[] } {
  if (candidate.files !== undefined && candidate.changes !== undefined)
    throw new VerifierError('invalid_input', 'Candidate input must specify either files or changes, not both')
  if (candidate.files === undefined && candidate.changes === undefined)
    throw new VerifierError('empty_candidate', 'Candidate input must supply files or changes')
  const artifacts = parseVerifierArtifactRefs(candidate.artifacts ?? [])
  if (candidate.files !== undefined)
    return { files: assertVerifierProjectFiles(candidate.files), artifacts }
  return { files: overlayVerifierChanges(baselineFiles, candidate.changes!), artifacts }
}

/**
 * Standalone deterministic verifier decoupled from CreativeTeamRun and the 48 KiB
 * model request cap (S5). Suitable for Web, CLI, Editor, MCP, and native hosts.
 */
export async function verifyProject(
  input: VerifyProjectInput,
  options: VerifyProjectOptions = {},
): Promise<VerifierReport> {
  const now = options.now ?? Date.now
  const startedAt = now()

  if (!input.project || typeof input.project.id !== 'string' || !input.project.id.trim())
    throw new VerifierError('invalid_input', 'Verifier project id is required')
  const projectFiles = assertVerifierProjectFiles(input.project.files)
  const { scheme: revisionScheme, revision: baselineRevision } = await resolveProjectRevision(projectFiles, input.project)
  const scenarios = parseVerifierScenarios(input.scenarios)

  const limits: VerifierLimits = {
    maxCommandsPerScenario: options.maxCommandsPerScenario ?? VERIFIER_DEFAULT_LIMITS.maxCommandsPerScenario,
    maxTotalCommands: options.maxTotalCommands ?? VERIFIER_DEFAULT_LIMITS.maxTotalCommands,
    maxEvidenceBytes: options.maxEvidenceBytes ?? VERIFIER_DEFAULT_LIMITS.maxEvidenceBytes,
  }
  if (!Number.isInteger(limits.maxCommandsPerScenario) || limits.maxCommandsPerScenario < 1 || limits.maxCommandsPerScenario > VERIFIER_HARD_LIMITS.maxCommandsPerScenario
    || !Number.isInteger(limits.maxTotalCommands) || limits.maxTotalCommands < 1 || limits.maxTotalCommands > VERIFIER_HARD_LIMITS.maxTotalCommands
    || !Number.isInteger(limits.maxEvidenceBytes) || limits.maxEvidenceBytes < 1 || limits.maxEvidenceBytes > VERIFIER_HARD_LIMITS.maxEvidenceBytes) {
    throw new TypeError('Invalid deterministic verifier limit')
  }

  const candidateResult = input.candidate ? resolveCandidateFiles(projectFiles, input.candidate) : undefined
  const files = candidateResult ? candidateResult.files : projectFiles
  const artifacts = candidateResult ? candidateResult.artifacts : []
  const snapshotRevision = candidateResult
    ? await computeRevisionByScheme(files, revisionScheme)
    : baselineRevision

  const narrativeReview = input.narrative
    ? createVerifierNarrativeReview(input.narrative, { revision: snapshotRevision, files })
    : undefined

  const compiled = await compileProject({ id: input.project.id, files }, { staticAnalysis: true, allowEmptyAssetManifest: true })
  const program = compiled.project.program

  const diagnostics: VerifierDiagnostic[] = []
  let diagnosticBytes = 0
  const sortedDiagnostics = [...compiled.diagnostics].sort((left, right) => Number(right.severity === 'error') - Number(left.severity === 'error'))
  for (const source of sortedDiagnostics) {
    const diagnostic: VerifierDiagnostic = {
      code: source.code,
      severity: source.severity,
      message: source.message.slice(0, 4000),
      ...(source.path ? { path: source.path } : {}),
      ...(source.line ? { line: source.line } : {}),
      ...(source.column ? { column: source.column } : {}),
      ...(source.suggestion ? { suggestion: source.suggestion.slice(0, 4000) } : {}),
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
    if (options.signal?.aborted) {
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

    let clock = 0
    const variables = compiled.project.game.variables
    const runtime = createAdvRuntime({
      program,
      maxCheckpoints: 0,
      maxTraceEntries: limits.maxCommandsPerScenario,
      now: () => clock++,
      initialVariables: variables && typeof variables === 'object' && !Array.isArray(variables) ? variables as JsonObject : undefined,
    })
    const trace: VerifierObservation[] = []
    let choicesUsed = 0
    const seen = new Set<string>()
    try {
      while (true) {
        if (options.signal?.aborted) {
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
        const source = location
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
          source,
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
        const size = textEncoder.encode(JSON.stringify(observation)).byteLength
        if (evidenceBytes + size > limits.maxEvidenceBytes) {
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
          execution.error = update.state.error
          break
        }
        if (totalCommands % 16 === 0)
          await options.yieldControl?.()
      }
    }
    catch (cause) {
      execution.status = 'failed'
      execution.code = 'runtime_error'
      execution.error = { code: 'ADV_VERIFIER_RUNTIME_ERROR', message: cause instanceof Error ? cause.message : String(cause) }
    }
    execution.trace = trace
  }

  const snapshotContext = { projectId: input.project.id, revisionScheme, revision: snapshotRevision, files }
  const voiceCoverage = program && !options.signal?.aborted && options.inspectVoiceCoverage
    ? parseVerifierVoiceCoverage(await options.inspectVoiceCoverage(snapshotContext, options.signal))
    : undefined
  const mediaCoverage = program && !options.signal?.aborted && options.inspectMediaCoverage
    ? parseVerifierMediaCoverage(await options.inspectMediaCoverage(snapshotContext, options.signal))
    : undefined

  return parseVerifierReport({
    schemaVersion: VERIFIER_SCHEMA_VERSION,
    producer: 'advjs-verifier',
    runnerVersion: VERIFIER_RUNNER_VERSION,
    projectId: input.project.id,
    revisionScheme,
    baselineRevision,
    snapshotRevision,
    scope: candidateResult ? 'candidate' : 'saved',
    artifacts,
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
    unverified: VERIFIER_UNVERIFIED_SCOPES,
  })
}

/** Extract normalized findings from a verifier report; dismissed narrative rows are excluded. */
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

/** Produce a compact summary without obscuring omitted items or unverified scopes. */
export function summarizeVerifierReport(report: VerifierReport): VerifierReportSummary {
  const rows = report.narrativeReview?.rows ?? []
  return {
    passed: report.executions.filter(item => item.status === 'passed').length,
    failed: report.executions.filter(item => item.status === 'failed').length,
    blocked: report.executions.filter(item => item.status === 'blocked').length,
    cancelled: report.executions.filter(item => item.status === 'cancelled').length,
    totalScenarios: report.executions.length,
    compiled: Boolean(report.program) && !report.diagnostics.some(item => item.severity === 'error'),
    errorDiagnostics: report.diagnostics.filter(item => item.severity === 'error').length,
    warningDiagnostics: report.diagnostics.filter(item => item.severity === 'warning').length,
    voiceIssues: (report.voiceCoverage?.rows ?? []).filter(item => item.status !== 'ready').length,
    mediaIssues: (report.mediaCoverage?.rows ?? []).filter(item => item.status !== 'ready').length,
    narrativeConfirmed: rows.filter(row => row.decision?.status === 'confirmed').length,
    narrativeDismissed: rows.filter(row => row.decision?.status === 'dismissed').length,
    narrativePending: rows.filter(row => !row.decision).length,
    unverified: report.unverified,
  }
}
