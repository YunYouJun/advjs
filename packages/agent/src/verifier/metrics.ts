import type {
  CreativeEvaluationCategory,
  CreativeEvaluationMode,
  CreativeEvaluationResult,
} from '../evaluation/creative-team'
import type { VerifierFinding, VerifierReport, VerifierScenario } from './contracts'
import { createFrozenUnverifiedScopes, parseVerifierReport, parseVerifierScenarios } from './contracts'
import { extractVerifierFindings } from './run'

export interface VerifierExpectedDefectMatcher {
  id?: string
  kind?: VerifierFinding['kind']
  code?: string
  path?: string
  line?: number
}

export interface VerifierEvaluationConsumptionInput {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  costMicroCny?: number
  toolCalls?: number
  latencyMs?: number
  reworkRounds?: number
}

export interface VerifierEvaluationAuthorInput {
  edits?: number
  confirmations?: number
  repeatedInstructions?: number
}

export interface VerifierMeasuredConsumption {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  costMicroCny?: number
  toolCalls?: number
  latencyMs?: number
  reworkRounds?: number
}

export interface VerifierMeasuredAuthorEffort {
  edits?: number
  confirmations?: number
  repeatedInstructions?: number
}

export type VerifierCostMode = 'measured' | 'declared-zero-offline-fixture' | 'unmeasured'
export type VerifierFalsePositiveBasis = 'inferred-from-dismissed-narrative' | 'explicitly-supplied'
export type VerifierDefectCountBasis = 'matcher-derived' | 'explicitly-supplied'

export interface VerifierAccountingStatus {
  consumptionComplete: boolean
  authorComplete: boolean
  evidencePresent: boolean
  costMode: VerifierCostMode
  missingFields: readonly string[]
}

export interface VerifierFrozenEvaluationCase {
  projectId: string
  /** Exact expected scenario set derived from the frozen evaluation fixture. */
  scenarios: readonly VerifierScenario[]
  /** Required expected evaluation input fingerprint for comparable S7 metrics. */
  inputFingerprint: string
  /** Optional expected report baselineRevision hash. */
  expectedBaselineRevision?: string
}

export interface VerifierEvaluationCaseInput {
  caseId: string
  category: CreativeEvaluationCategory
  seed: number
  mode: CreativeEvaluationMode
  versions: CreativeEvaluationResult['versions']
  inputFingerprint: string
  outcome: CreativeEvaluationResult['outcome']
  report: VerifierReport
  /**
   * Optional independent strict compilation report (`compilationMode: 'strict'`).
   * Lets S7 pair strict `compiled` status with relaxed playtest ending execution
   * (matching `evaluation/execution.ts`), e.g. empty-manifest projects reporting
   * `compiled: false` and `specifiedEndingsReached: 2`.
   */
  strictReport?: VerifierReport
  /** Independently established frozen case required for comparable S7 metrics. */
  frozenCase?: VerifierFrozenEvaluationCase
  /** Explicitly opt into a non-comparable result when `frozenCase` is omitted. */
  allowNonComparable?: boolean
  /** Allow relaxed compilation reports without `strictReport` for non-baseline evaluations. */
  allowRelaxedCompilation?: boolean
  /** Either an expected count or non-empty matchers matched one-to-one against extracted verifier findings. */
  expectedDefects?: number | readonly VerifierExpectedDefectMatcher[]
  detectedDefects?: number
  falsePositives?: number
  retestPassed?: number
  consumption?: VerifierEvaluationConsumptionInput
  author?: VerifierEvaluationAuthorInput
  /** Explicit flag marking `costMicroCny: 0` as a declared zero-cost offline fixture rather than missing data. */
  declaredZeroCostFixture?: boolean
  evidence?: readonly string[]
}

export interface VerifierNarrativeMetrics {
  total: number
  confirmed: number
  dismissed: number
  pending: number
  matched: number
  unanchored: number
  changed: number
}

export interface VerifierEvaluationMetrics {
  /** Present only when frozen case, strict compilation, accounting, and evidence are all established. */
  result?: CreativeEvaluationResult
  /** True when the entry is fully comparable in the S7 baseline suite. */
  comparable: boolean
  /** True when the entry has a frozen case and strict compilation backing (eligible for suite aggregation). */
  baselineEligible: boolean
  nonComparableReasons: readonly string[]
  outcome: CreativeEvaluationResult['outcome']
  usability: CreativeEvaluationResult['usability']
  defects: CreativeEvaluationResult['defects']
  consumption: VerifierMeasuredConsumption
  author: VerifierMeasuredAuthorEffort
  accounting: VerifierAccountingStatus
  defectCountBasis: VerifierDefectCountBasis
  falsePositiveBasis: VerifierFalsePositiveBasis
  endings: {
    passed: number
    total: number
  }
  rates: {
    endingPassRate: number | null
    defectRecall: number | null
    /** False discovery rate: FP / (TP + FP), not FPR (FP / (FP + TN)). */
    falseDiscoveryRate: number | null
  }
  narrative: VerifierNarrativeMetrics
  unverified: VerifierReport['unverified']
}

export interface VerifierEvaluationSuiteSummary {
  caseCount: number
  comparableCount: number
  excludedNonComparableCount: number
  completedCount: number
  compiledCount: number
  referencesValidCount: number
  completeAccountingCount: number
  declaredZeroCostCount: number
  missingEvidenceCount: number
  specifiedEndings: {
    passed: number
    total: number
    passRate: number | null
  }
  defects: {
    expected: number
    detected: number
    recall: number | null
    falsePositives: number
    /** False discovery rate: FP / (TP + FP), not FPR (FP / (FP + TN)). */
    falseDiscoveryRate: number | null
    retestPassed: number
  }
  /** Field totals are undefined whenever any entry in the suite lacks a measurement for that field. */
  consumption: VerifierMeasuredConsumption
  author: VerifierMeasuredAuthorEffort
  unmeasuredFields: readonly string[]
  unverified: VerifierReport['unverified']
}

const VALID_OUTCOMES: readonly CreativeEvaluationResult['outcome'][] = Object.freeze([
  'completed',
  'generation-quality',
  'system',
  'provider',
  'billing',
  'cancelled',
])
const VALID_FINDING_KINDS: readonly VerifierFinding['kind'][] = Object.freeze([
  'diagnostic',
  'execution',
  'voice',
  'media',
  'narrative',
])
const CONSUMPTION_KEYS = [
  'inputTokens',
  'outputTokens',
  'totalTokens',
  'costMicroCny',
  'toolCalls',
  'latencyMs',
  'reworkRounds',
] as const
const AUTHOR_KEYS = [
  'edits',
  'confirmations',
  'repeatedInstructions',
] as const

function asNonNegativeInt(value: number | undefined, label: string): number {
  const normalized = value ?? 0
  if (!Number.isSafeInteger(normalized) || normalized < 0)
    throw new TypeError(`Invalid ${label}: expected non-negative safe integer`)
  return normalized
}

function asOptionalNonNegativeInt(value: number | undefined, label: string): number | undefined {
  if (value === undefined)
    return undefined
  if (!Number.isSafeInteger(value) || value < 0)
    throw new TypeError(`Invalid ${label}: expected non-negative safe integer`)
  return value
}

function validateMatcher(matcher: VerifierExpectedDefectMatcher): void {
  if (!matcher || typeof matcher !== 'object' || Array.isArray(matcher))
    throw new TypeError('Invalid defect matcher')
  const hasField = matcher.id !== undefined
    || matcher.kind !== undefined
    || matcher.code !== undefined
    || matcher.path !== undefined
    || matcher.line !== undefined
  if (!hasField)
    throw new TypeError('Empty defect matcher is not allowed')
  if (matcher.id !== undefined && (typeof matcher.id !== 'string' || !matcher.id.trim()))
    throw new TypeError('Invalid defect matcher id')
  if (matcher.kind !== undefined && !VALID_FINDING_KINDS.includes(matcher.kind))
    throw new TypeError('Invalid defect matcher kind')
  if (matcher.code !== undefined && (typeof matcher.code !== 'string' || !matcher.code.trim()))
    throw new TypeError('Invalid defect matcher code')
  if (matcher.path !== undefined && (typeof matcher.path !== 'string' || !matcher.path.trim()))
    throw new TypeError('Invalid defect matcher path')
  if (matcher.line !== undefined && (!Number.isSafeInteger(matcher.line) || matcher.line < 1))
    throw new TypeError('Invalid defect matcher line')
}

function matchesDefect(finding: VerifierFinding, matcher: VerifierExpectedDefectMatcher): boolean {
  if (matcher.id !== undefined && finding.id !== matcher.id)
    return false
  if (matcher.kind !== undefined && finding.kind !== matcher.kind)
    return false
  if (matcher.code !== undefined && finding.code !== matcher.code)
    return false
  if (matcher.path !== undefined && finding.source?.path !== matcher.path)
    return false
  if (matcher.line !== undefined && finding.source?.line !== matcher.line)
    return false
  return true
}

/** Deterministic maximum bipartite matching (Kuhn's algorithm) ensuring one-to-one finding assignment. */
function countOneToOneMatches(
  matchers: readonly VerifierExpectedDefectMatcher[],
  findings: readonly VerifierFinding[],
): number {
  const adjacency = matchers.map(matcher => findings.flatMap((finding, index) => matchesDefect(finding, matcher) ? [index] : []))
  const matchedFinding = new Map<number, number>()
  const augment = (matcherIndex: number, seen: Set<number>): boolean => {
    for (const findingIndex of adjacency[matcherIndex]!) {
      if (seen.has(findingIndex))
        continue
      seen.add(findingIndex)
      const owner = matchedFinding.get(findingIndex)
      if (owner === undefined || augment(owner, seen)) {
        matchedFinding.set(findingIndex, matcherIndex)
        return true
      }
    }
    return false
  }
  let matched = 0
  for (let index = 0; index < adjacency.length; index++) {
    if (augment(index, new Set()))
      matched++
  }
  return matched
}

function assertFrozenCaseAlignment(
  report: VerifierReport,
  frozenCase: VerifierFrozenEvaluationCase,
  inputFingerprint: string,
  hasStrictCompilationBacking: boolean,
  allowRelaxedCompilation: boolean,
): readonly VerifierScenario[] {
  if (typeof frozenCase.inputFingerprint !== 'string' || !frozenCase.inputFingerprint.trim())
    throw new TypeError('Frozen evaluation case requires a non-empty inputFingerprint')
  if (report.projectId !== frozenCase.projectId)
    throw new TypeError(`Evaluation report projectId (${report.projectId}) does not match frozen case (${frozenCase.projectId})`)
  if (inputFingerprint !== frozenCase.inputFingerprint)
    throw new TypeError('Evaluation inputFingerprint does not match frozen case')
  if (frozenCase.expectedBaselineRevision !== undefined && report.baselineRevision !== frozenCase.expectedBaselineRevision)
    throw new TypeError('Evaluation report baselineRevision does not match frozen case')
  if (report.compilationMode === 'relaxed' && !hasStrictCompilationBacking && !allowRelaxedCompilation)
    throw new TypeError('S7 evaluation metrics require strict compilation (allowEmptyAssetManifest: false) or paired strictReport')

  const expectedScenarios = parseVerifierScenarios(frozenCase.scenarios)
  if (report.executions.length !== expectedScenarios.length)
    throw new TypeError(`Evaluation report executed ${report.executions.length} scenarios, expected ${expectedScenarios.length}`)
  const executedById = new Map(report.executions.map(item => [item.scenario.id, item.scenario]))
  for (const expected of expectedScenarios) {
    const actual = executedById.get(expected.id)
    if (!actual)
      throw new TypeError(`Evaluation report is missing frozen scenario: ${expected.id}`)
    if (actual.expectedEnding !== expected.expectedEnding)
      throw new TypeError(`Evaluation scenario ${expected.id} expectedEnding mismatch: ${actual.expectedEnding} !== ${expected.expectedEnding}`)
    if (actual.choices.length !== expected.choices.length || actual.choices.some((choice, index) => choice !== expected.choices[index]))
      throw new TypeError(`Evaluation scenario ${expected.id} choices mismatch`)
  }
  return expectedScenarios
}

function assertStrictReportAlignment(
  strictReport: VerifierReport,
  playtestReport: VerifierReport,
): void {
  if (strictReport.compilationMode !== 'strict')
    throw new TypeError('strictReport must use strict compilation mode')
  if (strictReport.projectId !== playtestReport.projectId
    || strictReport.baselineRevision !== playtestReport.baselineRevision
    || strictReport.snapshotRevision !== playtestReport.snapshotRevision) {
    throw new TypeError('strictReport identity or revision does not match playtest report')
  }
  if (strictReport.executions.length !== playtestReport.executions.length)
    throw new TypeError('strictReport scenario count does not match playtest report')
  const strictById = new Map(strictReport.executions.map(item => [item.scenario.id, item.scenario]))
  for (const expected of playtestReport.executions.map(item => item.scenario)) {
    const actual = strictById.get(expected.id)
    if (!actual
      || actual.expectedEnding !== expected.expectedEnding
      || actual.choices.length !== expected.choices.length
      || actual.choices.some((choice, index) => choice !== expected.choices[index])) {
      throw new TypeError(`strictReport scenario mismatch: ${expected.id}`)
    }
  }
}

function computeNarrativeMetrics(report: VerifierReport): VerifierNarrativeMetrics {
  const rows = report.narrativeReview?.rows ?? []
  return {
    total: rows.length,
    confirmed: rows.filter(row => row.decision?.status === 'confirmed').length,
    dismissed: rows.filter(row => row.decision?.status === 'dismissed').length,
    pending: rows.filter(row => !row.decision).length,
    matched: rows.filter(row => row.sourceStatus === 'matched').length,
    unanchored: rows.filter(row => row.sourceStatus === 'unanchored').length,
    changed: rows.filter(row => row.sourceStatus === 'changed').length,
  }
}

/**
 * Convert a validated VerifierReport plus frozen task metadata into S7 evaluation
 * metrics. Requires `frozenCase` (unless `allowNonComparable: true`), preserves
 * independent strict compilation (`strictReport`) vs relaxed playtest execution,
 * rejects conflicting explicit defect counts against matchers, refuses evidence-free
 * comparable `'completed'` results, and exposes `falseDiscoveryRate` (`FP / (TP + FP)`).
 */
export function buildVerifierEvaluationMetrics(input: VerifierEvaluationCaseInput): VerifierEvaluationMetrics {
  if (!VALID_OUTCOMES.includes(input.outcome))
    throw new TypeError(`Invalid evaluation outcome: ${String(input.outcome)}`)
  const report = parseVerifierReport(input.report)
  const strictReport = input.strictReport === undefined ? undefined : parseVerifierReport(input.strictReport)
  if (strictReport)
    assertStrictReportAlignment(strictReport, report)

  const hasStrictCompilationBacking = report.compilationMode === 'strict' || Boolean(strictReport)
  if (report.compilationMode === 'relaxed' && !strictReport && !input.allowRelaxedCompilation)
    throw new TypeError('S7 evaluation metrics require strict compilation (allowEmptyAssetManifest: false) or paired strictReport')
  if (!input.frozenCase && !input.allowNonComparable)
    throw new TypeError('S7 evaluation metrics require frozenCase (pass allowNonComparable: true for non-baseline runs)')

  const frozenScenarios = input.frozenCase
    ? assertFrozenCaseAlignment(report, input.frozenCase, input.inputFingerprint, hasStrictCompilationBacking, Boolean(input.allowRelaxedCompilation))
    : undefined

  const findings = extractVerifierFindings(report)
  const narrative = computeNarrativeMetrics(report)

  let expected: number
  let detected: number
  let defectCountBasis: VerifierDefectCountBasis
  if (Array.isArray(input.expectedDefects)) {
    for (const matcher of input.expectedDefects)
      validateMatcher(matcher)
    expected = input.expectedDefects.length
    const matched = countOneToOneMatches(input.expectedDefects, findings)
    if (input.detectedDefects !== undefined) {
      const explicitDetected = asNonNegativeInt(input.detectedDefects, 'detectedDefects')
      if (explicitDetected !== matched)
        throw new RangeError(`Conflicting detectedDefects (${explicitDetected}): does not match one-to-one matcher count (${matched})`)
    }
    detected = matched
    defectCountBasis = 'matcher-derived'
  }
  else {
    expected = asNonNegativeInt(input.expectedDefects as number | undefined, 'expectedDefects')
    detected = asNonNegativeInt(input.detectedDefects, 'detectedDefects')
    defectCountBasis = 'explicitly-supplied'
  }
  if (detected > expected)
    throw new RangeError(`Invalid detectedDefects (${detected}): cannot exceed expectedDefects (${expected})`)

  const falsePositiveBasis: VerifierFalsePositiveBasis = input.falsePositives === undefined
    ? 'inferred-from-dismissed-narrative'
    : 'explicitly-supplied'
  const falsePositives = input.falsePositives === undefined
    ? narrative.dismissed
    : asNonNegativeInt(input.falsePositives, 'falsePositives')
  const retestPassed = asNonNegativeInt(input.retestPassed, 'retestPassed')
  if (retestPassed > detected)
    throw new RangeError(`Invalid retestPassed (${retestPassed}): cannot exceed detectedDefects (${detected})`)

  const compilationSource = strictReport ?? report
  const compiled = Boolean(compilationSource.program) && !compilationSource.diagnostics.some(item => item.severity === 'error')
  const specifiedEndingsReached = report.executions.filter(item => item.status === 'passed').length
  const totalScenarios = report.executions.length
  const expectedScenarioCount = frozenScenarios ? frozenScenarios.length : totalScenarios

  const evidence = [...(input.evidence ?? [])]
  if (evidence.some(item => typeof item !== 'string' || !item.trim()))
    throw new TypeError('Invalid evaluation evidence: entries must be non-empty strings')
  const evidencePresent = evidence.length > 0

  const auditPassed = compiled && totalScenarios > 0 && specifiedEndingsReached === expectedScenarioCount
  const outcome: CreativeEvaluationResult['outcome'] = input.outcome === 'completed' && (!auditPassed || !evidencePresent)
    ? 'generation-quality'
    : input.outcome

  const inputTokens = asOptionalNonNegativeInt(input.consumption?.inputTokens, 'inputTokens')
  const outputTokens = asOptionalNonNegativeInt(input.consumption?.outputTokens, 'outputTokens')
  const derivedTotalTokens = input.consumption?.totalTokens !== undefined
    ? asOptionalNonNegativeInt(input.consumption.totalTokens, 'totalTokens')
    : (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined)
  if (derivedTotalTokens !== undefined && inputTokens !== undefined && outputTokens !== undefined && derivedTotalTokens < inputTokens + outputTokens)
    throw new TypeError('Invalid totalTokens: cannot be less than inputTokens + outputTokens')

  const consumption: VerifierMeasuredConsumption = {
    inputTokens,
    outputTokens,
    totalTokens: derivedTotalTokens,
    costMicroCny: asOptionalNonNegativeInt(input.consumption?.costMicroCny, 'costMicroCny'),
    toolCalls: asOptionalNonNegativeInt(input.consumption?.toolCalls, 'toolCalls'),
    latencyMs: asOptionalNonNegativeInt(input.consumption?.latencyMs, 'latencyMs'),
    reworkRounds: asOptionalNonNegativeInt(input.consumption?.reworkRounds, 'reworkRounds'),
  }
  const author: VerifierMeasuredAuthorEffort = {
    edits: asOptionalNonNegativeInt(input.author?.edits, 'author.edits'),
    confirmations: asOptionalNonNegativeInt(input.author?.confirmations, 'author.confirmations'),
    repeatedInstructions: asOptionalNonNegativeInt(input.author?.repeatedInstructions, 'author.repeatedInstructions'),
  }

  const missingFields: string[] = []
  for (const key of CONSUMPTION_KEYS) {
    if (consumption[key] === undefined)
      missingFields.push(`consumption.${key}`)
  }
  for (const key of AUTHOR_KEYS) {
    if (author[key] === undefined)
      missingFields.push(`author.${key}`)
  }
  const consumptionComplete = CONSUMPTION_KEYS.every(key => consumption[key] !== undefined)
  const authorComplete = AUTHOR_KEYS.every(key => author[key] !== undefined)
  const costMode: VerifierCostMode = consumption.costMicroCny === undefined
    ? 'unmeasured'
    : (consumption.costMicroCny === 0 && input.declaredZeroCostFixture ? 'declared-zero-offline-fixture' : 'measured')

  const nonComparableReasons: string[] = []
  if (!input.frozenCase)
    nonComparableReasons.push('missing-frozen-case')
  if (!hasStrictCompilationBacking)
    nonComparableReasons.push('relaxed-compilation')
  const baselineEligible = Boolean(input.frozenCase) && hasStrictCompilationBacking
  if (!consumptionComplete || !authorComplete)
    nonComparableReasons.push('incomplete-accounting')
  if (!evidencePresent)
    nonComparableReasons.push('missing-evidence')
  const comparable = baselineEligible && consumptionComplete && authorComplete && evidencePresent

  const usability: CreativeEvaluationResult['usability'] = {
    compiled,
    referencesValid: compiled,
    specifiedEndingsReached,
    // Headless verifier reports never certify actual audio/media playback.
    mediaPlayback: 'unverified',
  }
  const defects: CreativeEvaluationResult['defects'] = {
    expected,
    detected,
    falsePositives,
    retestPassed,
  }

  const result: CreativeEvaluationResult | undefined = comparable
    ? {
        caseId: input.caseId,
        category: input.category,
        seed: input.seed,
        mode: input.mode,
        versions: { ...input.versions },
        inputFingerprint: input.inputFingerprint,
        outcome,
        usability,
        defects,
        consumption: {
          inputTokens: consumption.inputTokens!,
          outputTokens: consumption.outputTokens!,
          totalTokens: consumption.totalTokens!,
          costMicroCny: consumption.costMicroCny!,
          toolCalls: consumption.toolCalls!,
          latencyMs: consumption.latencyMs!,
          reworkRounds: consumption.reworkRounds!,
        },
        author: {
          edits: author.edits!,
          confirmations: author.confirmations!,
          repeatedInstructions: author.repeatedInstructions!,
        },
        evidence,
      }
    : undefined

  return {
    ...(result ? { result } : {}),
    comparable,
    baselineEligible,
    nonComparableReasons: Object.freeze(nonComparableReasons),
    outcome,
    usability,
    defects,
    consumption,
    author,
    accounting: {
      consumptionComplete,
      authorComplete,
      evidencePresent,
      costMode,
      missingFields: Object.freeze(missingFields),
    },
    defectCountBasis,
    falsePositiveBasis,
    endings: {
      passed: specifiedEndingsReached,
      total: totalScenarios,
    },
    rates: {
      endingPassRate: totalScenarios > 0 ? specifiedEndingsReached / totalScenarios : null,
      defectRecall: expected > 0 ? detected / expected : null,
      falseDiscoveryRate: (detected + falsePositives) > 0 ? falsePositives / (detected + falsePositives) : null,
    },
    narrative,
    unverified: createFrozenUnverifiedScopes(),
  }
}

/** Aggregate structured offline evaluation statistics across frozen tasks without fabricating totals for unmeasured fields. */
export function summarizeVerifierEvaluationSuite(
  entries: readonly VerifierEvaluationMetrics[],
): VerifierEvaluationSuiteSummary {
  const baselineEntries: VerifierEvaluationMetrics[] = []
  let excludedNonComparableCount = 0
  for (const entry of entries) {
    if (entry.defects.detected > entry.defects.expected)
      throw new RangeError(`Invalid suite entry detectedDefects (${entry.defects.detected}) > expectedDefects (${entry.defects.expected})`)
    if (entry.defects.retestPassed > entry.defects.detected)
      throw new RangeError(`Invalid suite entry retestPassed (${entry.defects.retestPassed}) > detectedDefects (${entry.defects.detected})`)
    if (!entry.baselineEligible) {
      excludedNonComparableCount++
      continue
    }
    baselineEntries.push(entry)
  }

  let passedEndings = 0
  let totalEndings = 0
  let expectedDefects = 0
  let detectedDefects = 0
  let falsePositives = 0
  let retestPassed = 0
  let comparableCount = 0
  let completeAccountingCount = 0
  let declaredZeroCostCount = 0
  let missingEvidenceCount = 0

  const consumptionTotals: Record<typeof CONSUMPTION_KEYS[number], number | undefined> = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costMicroCny: 0,
    toolCalls: 0,
    latencyMs: 0,
    reworkRounds: 0,
  }
  const authorTotals: Record<typeof AUTHOR_KEYS[number], number | undefined> = {
    edits: 0,
    confirmations: 0,
    repeatedInstructions: 0,
  }
  const unmeasuredSet = new Set<string>()

  for (const entry of baselineEntries) {
    passedEndings += entry.endings.passed
    totalEndings += entry.endings.total
    expectedDefects += entry.defects.expected
    detectedDefects += entry.defects.detected
    falsePositives += entry.defects.falsePositives
    retestPassed += entry.defects.retestPassed
    if (entry.comparable)
      comparableCount++
    if (entry.accounting.consumptionComplete && entry.accounting.authorComplete)
      completeAccountingCount++
    if (entry.accounting.costMode === 'declared-zero-offline-fixture')
      declaredZeroCostCount++
    if (!entry.accounting.evidencePresent)
      missingEvidenceCount++

    for (const key of CONSUMPTION_KEYS) {
      const value = entry.consumption[key]
      if (value === undefined) {
        consumptionTotals[key] = undefined
        unmeasuredSet.add(`consumption.${key}`)
      }
      else if (consumptionTotals[key] !== undefined) {
        consumptionTotals[key] += value
      }
    }
    for (const key of AUTHOR_KEYS) {
      const value = entry.author[key]
      if (value === undefined) {
        authorTotals[key] = undefined
        unmeasuredSet.add(`author.${key}`)
      }
      else if (authorTotals[key] !== undefined) {
        authorTotals[key] += value
      }
    }
  }

  return {
    caseCount: baselineEntries.length,
    comparableCount,
    excludedNonComparableCount,
    completedCount: baselineEntries.filter(item => item.outcome === 'completed').length,
    compiledCount: baselineEntries.filter(item => item.usability.compiled).length,
    referencesValidCount: baselineEntries.filter(item => item.usability.referencesValid).length,
    completeAccountingCount,
    declaredZeroCostCount,
    missingEvidenceCount,
    specifiedEndings: {
      passed: passedEndings,
      total: totalEndings,
      passRate: totalEndings > 0 ? passedEndings / totalEndings : null,
    },
    defects: {
      expected: expectedDefects,
      detected: detectedDefects,
      recall: expectedDefects > 0 ? detectedDefects / expectedDefects : null,
      falsePositives,
      falseDiscoveryRate: (detectedDefects + falsePositives) > 0 ? falsePositives / (detectedDefects + falsePositives) : null,
      retestPassed,
    },
    consumption: consumptionTotals,
    author: authorTotals,
    unmeasuredFields: Object.freeze([...unmeasuredSet].sort()),
    unverified: createFrozenUnverifiedScopes(),
  }
}
