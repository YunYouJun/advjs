import type {
  CreativeEvaluationCategory,
  CreativeEvaluationMode,
  CreativeEvaluationResult,
} from '../evaluation/creative-team'
import type { VerifierFinding, VerifierReport } from './contracts'
import { VERIFIER_UNVERIFIED_SCOPES } from './contracts'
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

export interface VerifierEvaluationCaseInput {
  caseId: string
  category: CreativeEvaluationCategory
  seed: number
  mode: CreativeEvaluationMode
  versions: CreativeEvaluationResult['versions']
  inputFingerprint: string
  outcome: CreativeEvaluationResult['outcome']
  report: VerifierReport
  /** Either an expected count or matchers checked against extracted verifier findings. */
  expectedDefects?: number | readonly VerifierExpectedDefectMatcher[]
  detectedDefects?: number
  falsePositives?: number
  retestPassed?: number
  consumption?: VerifierEvaluationConsumptionInput
  author?: VerifierEvaluationAuthorInput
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
  /** Direct compatibility projection matching @advjs/agent/evaluation's CreativeEvaluationResult contract. */
  result: CreativeEvaluationResult
  endings: {
    passed: number
    total: number
  }
  rates: {
    endingPassRate: number | null
    defectRecall: number | null
    falsePositiveRate: number | null
  }
  narrative: VerifierNarrativeMetrics
  unverified: VerifierReport['unverified']
}

export interface VerifierEvaluationSuiteSummary {
  caseCount: number
  completedCount: number
  compiledCount: number
  referencesValidCount: number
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
    falsePositiveRate: number | null
    retestPassed: number
  }
  consumption: CreativeEvaluationResult['consumption']
  author: CreativeEvaluationResult['author']
  unverified: VerifierReport['unverified']
}

function asNonNegativeInt(value: number | undefined, label: string): number {
  const normalized = value ?? 0
  if (!Number.isSafeInteger(normalized) || normalized < 0)
    throw new TypeError(`Invalid ${label}: expected non-negative safe integer`)
  return normalized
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
 * Convert a standalone VerifierReport plus frozen task metadata into S7 evaluation
 * statistics compatible with @advjs/agent/evaluation's CreativeEvaluationResult.
 */
export function buildVerifierEvaluationMetrics(input: VerifierEvaluationCaseInput): VerifierEvaluationMetrics {
  const findings = extractVerifierFindings(input.report)
  const narrative = computeNarrativeMetrics(input.report)

  let expected: number
  let detected: number
  if (Array.isArray(input.expectedDefects)) {
    expected = input.expectedDefects.length
    detected = input.detectedDefects === undefined
      ? input.expectedDefects.filter(matcher => findings.some(finding => matchesDefect(finding, matcher))).length
      : asNonNegativeInt(input.detectedDefects, 'detectedDefects')
  }
  else {
    expected = asNonNegativeInt(input.expectedDefects as number | undefined, 'expectedDefects')
    detected = asNonNegativeInt(input.detectedDefects, 'detectedDefects')
  }

  const falsePositives = input.falsePositives === undefined
    ? narrative.dismissed
    : asNonNegativeInt(input.falsePositives, 'falsePositives')
  const retestPassed = asNonNegativeInt(input.retestPassed, 'retestPassed')

  const compiled = Boolean(input.report.program) && !input.report.diagnostics.some(item => item.severity === 'error')
  const specifiedEndingsReached = input.report.executions.filter(item => item.status === 'passed').length
  const totalScenarios = input.report.executions.length

  const inputTokens = asNonNegativeInt(input.consumption?.inputTokens, 'inputTokens')
  const outputTokens = asNonNegativeInt(input.consumption?.outputTokens, 'outputTokens')
  const totalTokens = asNonNegativeInt(input.consumption?.totalTokens ?? (inputTokens + outputTokens), 'totalTokens')
  if (totalTokens < inputTokens + outputTokens)
    throw new TypeError('Invalid totalTokens: cannot be less than inputTokens + outputTokens')

  const result: CreativeEvaluationResult = {
    caseId: input.caseId,
    category: input.category,
    seed: input.seed,
    mode: input.mode,
    versions: { ...input.versions },
    inputFingerprint: input.inputFingerprint,
    outcome: input.outcome,
    usability: {
      compiled,
      referencesValid: compiled,
      specifiedEndingsReached,
      // Headless verifier reports never certify actual audio/media playback.
      mediaPlayback: 'unverified',
    },
    defects: {
      expected,
      detected,
      falsePositives,
      retestPassed,
    },
    consumption: {
      inputTokens,
      outputTokens,
      totalTokens,
      costMicroCny: asNonNegativeInt(input.consumption?.costMicroCny, 'costMicroCny'),
      toolCalls: asNonNegativeInt(input.consumption?.toolCalls, 'toolCalls'),
      latencyMs: asNonNegativeInt(input.consumption?.latencyMs, 'latencyMs'),
      reworkRounds: asNonNegativeInt(input.consumption?.reworkRounds, 'reworkRounds'),
    },
    author: {
      edits: asNonNegativeInt(input.author?.edits, 'author.edits'),
      confirmations: asNonNegativeInt(input.author?.confirmations, 'author.confirmations'),
      repeatedInstructions: asNonNegativeInt(input.author?.repeatedInstructions, 'author.repeatedInstructions'),
    },
    evidence: [...(input.evidence ?? [])],
  }

  return {
    result,
    endings: {
      passed: specifiedEndingsReached,
      total: totalScenarios,
    },
    rates: {
      endingPassRate: totalScenarios > 0 ? specifiedEndingsReached / totalScenarios : null,
      defectRecall: expected > 0 ? Math.min(1, detected / expected) : null,
      falsePositiveRate: (detected + falsePositives) > 0 ? falsePositives / (detected + falsePositives) : null,
    },
    narrative,
    unverified: input.report.unverified,
  }
}

/** Aggregate structured offline evaluation statistics across frozen tasks. */
export function summarizeVerifierEvaluationSuite(
  entries: readonly VerifierEvaluationMetrics[],
): VerifierEvaluationSuiteSummary {
  let passedEndings = 0
  let totalEndings = 0
  let expectedDefects = 0
  let detectedDefects = 0
  let falsePositives = 0
  let retestPassed = 0

  const consumption: CreativeEvaluationResult['consumption'] = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costMicroCny: 0,
    toolCalls: 0,
    latencyMs: 0,
    reworkRounds: 0,
  }
  const author: CreativeEvaluationResult['author'] = {
    edits: 0,
    confirmations: 0,
    repeatedInstructions: 0,
  }

  for (const entry of entries) {
    const r = entry.result
    passedEndings += entry.endings.passed
    totalEndings += entry.endings.total
    expectedDefects += r.defects.expected
    detectedDefects += r.defects.detected
    falsePositives += r.defects.falsePositives
    retestPassed += r.defects.retestPassed
    consumption.inputTokens += r.consumption.inputTokens
    consumption.outputTokens += r.consumption.outputTokens
    consumption.totalTokens += r.consumption.totalTokens
    consumption.costMicroCny += r.consumption.costMicroCny
    consumption.toolCalls += r.consumption.toolCalls
    consumption.latencyMs += r.consumption.latencyMs
    consumption.reworkRounds += r.consumption.reworkRounds
    author.edits += r.author.edits
    author.confirmations += r.author.confirmations
    author.repeatedInstructions += r.author.repeatedInstructions
  }

  return {
    caseCount: entries.length,
    completedCount: entries.filter(item => item.result.outcome === 'completed').length,
    compiledCount: entries.filter(item => item.result.usability.compiled).length,
    referencesValidCount: entries.filter(item => item.result.usability.referencesValid).length,
    specifiedEndings: {
      passed: passedEndings,
      total: totalEndings,
      passRate: totalEndings > 0 ? passedEndings / totalEndings : null,
    },
    defects: {
      expected: expectedDefects,
      detected: detectedDefects,
      recall: expectedDefects > 0 ? Math.min(1, detectedDefects / expectedDefects) : null,
      falsePositives,
      falsePositiveRate: (detectedDefects + falsePositives) > 0 ? falsePositives / (detectedDefects + falsePositives) : null,
      retestPassed,
    },
    consumption,
    author,
    unverified: VERIFIER_UNVERIFIED_SCOPES,
  }
}
