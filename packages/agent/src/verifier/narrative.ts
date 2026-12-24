import {
  assertSafeVerifierReportPath,
  assertVerifierReadPath,
  MAX_VERIFIER_PATH_LENGTH,
  resolveVerifierProjectRoot,
} from './paths'

export interface VerifierSourceQuote {
  path: string
  line: number
  endLine: number
  text: string
}

/** A proposed narrative concern with paired literal source witnesses; never an execution verdict. */
export interface VerifierNarrativeConcern {
  id?: string
  path: string
  line: number
  expected: string
  actual: string
  suggestion: string
  evidence?: {
    expected: VerifierSourceQuote
    actual: VerifierSourceQuote
  }
}

export interface VerifierNarrativeDecision {
  index: number
  status: 'confirmed' | 'dismissed'
  reason: string
  concernId?: string
  subjectFingerprint?: string
}

export type VerifierNarrativeSourceStatus = 'matched' | 'unanchored' | 'changed'

export interface VerifierNarrativeRow {
  index: number
  concern: VerifierNarrativeConcern
  sourceStatus: VerifierNarrativeSourceStatus
  decision?: Omit<VerifierNarrativeDecision, 'index'>
}

export interface VerifierNarrativeReview {
  verification: 'author-source-review'
  snapshotRevision: string
  subjectId?: string
  subjectFingerprint?: string
  rows: readonly VerifierNarrativeRow[]
  rowsOmitted: number
}

export interface VerifierNarrativeInput {
  subjectId?: string
  subjectFingerprint?: string
  concerns: readonly VerifierNarrativeConcern[]
  decisions: readonly VerifierNarrativeDecision[]
}

export interface VerifierNarrativeExpectation {
  subjectId?: string
  subjectFingerprint?: string
}

const SHA256_PREFIXED_RE = /^sha256:[a-f0-9]{64}$/
const MAX_NARRATIVE_ROWS = 32
const MAX_NARRATIVE_BYTES = 16384
const textEncoder = new TextEncoder()

function asObject(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key)))
    throw new TypeError(`Invalid ${label}`)
  return value as Record<string, unknown>
}

function asText(value: unknown, max = 4000, label = 'narrative text'): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new TypeError(`Invalid ${label}`)
  return value
}

function asLine(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 1000000)
    throw new TypeError('Invalid narrative source line')
  return Number(value)
}

function asCount(value: unknown, max = MAX_NARRATIVE_ROWS): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > max)
    throw new TypeError('Invalid narrative review count')
  return Number(value)
}

function assertNarrativePath(path: string, allowedRoot?: string): void {
  if (allowedRoot !== undefined)
    assertVerifierReadPath(path, allowedRoot)
  else
    assertSafeVerifierReportPath(path)
}

function parseQuote(value: unknown, allowedRoot?: string): VerifierSourceQuote {
  const item = asObject(value, ['path', 'line', 'endLine', 'text'], 'narrative quote')
  const path = asText(item.path, MAX_VERIFIER_PATH_LENGTH, 'narrative quote path')
  assertNarrativePath(path, allowedRoot)
  const start = asLine(item.line)
  const end = asLine(item.endLine)
  if (end < start || end - start >= 32)
    throw new TypeError('Invalid narrative source span')
  return {
    path,
    line: start,
    endLine: end,
    text: asText(item.text, 4000, 'narrative quote text').replace(/\r\n/g, '\n'),
  }
}

function parseDecision(value: unknown): Omit<VerifierNarrativeDecision, 'index'> {
  const item = asObject(value, ['status', 'reason', 'concernId', 'subjectFingerprint'], 'narrative decision')
  if (item.status !== 'confirmed' && item.status !== 'dismissed')
    throw new TypeError('Invalid narrative review decision')
  return {
    status: item.status,
    reason: asText(item.reason, 1000, 'narrative decision reason'),
    ...(item.concernId === undefined ? {} : { concernId: asText(item.concernId, 128, 'narrative decision concernId') }),
    ...(item.subjectFingerprint === undefined ? {} : { subjectFingerprint: asText(item.subjectFingerprint, 200, 'narrative decision subjectFingerprint') }),
  }
}

/** Check literal line match with CRLF normalized to LF only. */
export function verifierNarrativeQuoteMatches(
  quote: VerifierSourceQuote,
  files: Readonly<Record<string, string>>,
): boolean {
  const content = Object.hasOwn(files, quote.path) ? files[quote.path] : undefined
  if (content === undefined)
    return false
  const rows = content.replace(/\r\n/g, '\n').split('\n')
  return quote.endLine <= rows.length && rows.slice(quote.line - 1, quote.endLine).join('\n') === quote.text
}

/** Determine whether both paired witnesses match frozen project source. */
export function verifierNarrativeSourceStatus(
  concern: VerifierNarrativeConcern,
  files: Readonly<Record<string, string>>,
): VerifierNarrativeSourceStatus {
  if (!concern.evidence)
    return 'unanchored'
  return verifierNarrativeQuoteMatches(concern.evidence.expected, files)
    && verifierNarrativeQuoteMatches(concern.evidence.actual, files)
    ? 'matched'
    : 'changed'
}

/** Validate a narrative concern with optional paired source witnesses; new witnesses must match frozen source when files are provided. */
export function parseVerifierNarrativeConcern(
  value: unknown,
  files?: Readonly<Record<string, string>>,
  allowedRoot?: string,
): VerifierNarrativeConcern {
  const effectiveRoot = allowedRoot ?? (files ? resolveVerifierProjectRoot(files) : undefined)
  const item = asObject(value, ['id', 'path', 'line', 'expected', 'actual', 'suggestion', 'evidence'], 'narrative concern')
  const path = asText(item.path, MAX_VERIFIER_PATH_LENGTH, 'narrative concern path')
  assertNarrativePath(path, effectiveRoot)
  const position = asLine(item.line)
  const evidenceRaw = item.evidence === undefined ? undefined : asObject(item.evidence, ['expected', 'actual'], 'narrative evidence')
  const concern: VerifierNarrativeConcern = {
    ...(item.id === undefined ? {} : { id: asText(item.id, 128, 'narrative concern id') }),
    path,
    line: position,
    expected: asText(item.expected),
    actual: asText(item.actual),
    suggestion: asText(item.suggestion),
    ...(evidenceRaw
      ? {
          evidence: {
            expected: parseQuote(evidenceRaw.expected, effectiveRoot),
            actual: parseQuote(evidenceRaw.actual, effectiveRoot),
          },
        }
      : {}),
  }
  if (concern.evidence && (concern.evidence.actual.path !== path || concern.evidence.actual.line !== position))
    throw new TypeError('Narrative concern location differs from its actual witness')
  if (files) {
    const content = Object.hasOwn(files, path) ? files[path] : undefined
    if (content === undefined
      || position > content.replace(/\r\n/g, '\n').split('\n').length
      || verifierNarrativeSourceStatus(concern, files) === 'changed') {
      throw new TypeError('Narrative concern does not match frozen source')
    }
  }
  return concern
}

/** Synchronously validate and clone caller-supplied narrative input before any await. */
export function snapshotVerifierNarrativeInput(
  value: unknown,
  allowedRoot?: string,
): VerifierNarrativeInput {
  const root = asObject(value, ['subjectId', 'subjectFingerprint', 'concerns', 'decisions'], 'verifier narrative input')
  if (!Array.isArray(root.concerns) || root.concerns.length > MAX_NARRATIVE_ROWS)
    throw new TypeError('Invalid narrative concerns collection')
  const concerns = root.concerns.map(raw => parseVerifierNarrativeConcern(raw, undefined, allowedRoot))
  if (!Array.isArray(root.decisions) || root.decisions.length > concerns.length)
    throw new TypeError('Invalid narrative author decisions')
  const seenIndices = new Set<number>()
  const decisions = root.decisions.map((raw): VerifierNarrativeDecision => {
    const item = asObject(raw, ['index', 'status', 'reason', 'concernId', 'subjectFingerprint'], 'narrative decision')
    const index = asCount(item.index, concerns.length - 1)
    if (seenIndices.has(index))
      throw new TypeError('Duplicate narrative author decision index')
    seenIndices.add(index)
    const decision = parseDecision({
      status: item.status,
      reason: item.reason,
      ...(item.concernId === undefined ? {} : { concernId: item.concernId }),
      ...(item.subjectFingerprint === undefined ? {} : { subjectFingerprint: item.subjectFingerprint }),
    })
    return { index, ...decision }
  })
  return {
    ...(root.subjectId === undefined ? {} : { subjectId: asText(root.subjectId, 200, 'narrative subjectId') }),
    ...(root.subjectFingerprint === undefined ? {} : { subjectFingerprint: asText(root.subjectFingerprint, 200, 'narrative subjectFingerprint') }),
    concerns,
    decisions,
  }
}

export function parseVerifierNarrativeReview(value: unknown): VerifierNarrativeReview {
  const root = asObject(value, ['verification', 'snapshotRevision', 'subjectId', 'subjectFingerprint', 'rows', 'rowsOmitted'], 'verifier narrative review')
  if (root.verification !== 'author-source-review'
    || !SHA256_PREFIXED_RE.test(String(root.snapshotRevision))
    || !Array.isArray(root.rows)
    || root.rows.length > MAX_NARRATIVE_ROWS
    || textEncoder.encode(JSON.stringify(value)).byteLength > MAX_NARRATIVE_BYTES) {
    throw new TypeError('Invalid verifier narrative review boundary')
  }
  const subjectId = root.subjectId === undefined ? undefined : asText(root.subjectId, 200, 'narrative subjectId')
  const subjectFingerprint = root.subjectFingerprint === undefined ? undefined : asText(root.subjectFingerprint, 200, 'narrative subjectFingerprint')
  const rows = root.rows.map((raw): VerifierNarrativeRow => {
    const item = asObject(raw, ['index', 'concern', 'sourceStatus', 'decision'], 'narrative review row')
    if (item.sourceStatus !== 'matched' && item.sourceStatus !== 'unanchored' && item.sourceStatus !== 'changed')
      throw new TypeError('Invalid narrative source status')
    const concern = parseVerifierNarrativeConcern(item.concern)
    const decision = item.decision === undefined ? undefined : parseDecision(item.decision)
    if (decision?.concernId !== undefined && decision.concernId !== concern.id)
      throw new TypeError('Narrative decision concernId does not match concern')
    if (decision?.subjectFingerprint !== undefined && decision.subjectFingerprint !== subjectFingerprint)
      throw new TypeError('Narrative decision subjectFingerprint does not match review subject')
    const parsed: VerifierNarrativeRow = {
      index: asCount(item.index, MAX_NARRATIVE_ROWS - 1),
      concern,
      sourceStatus: item.sourceStatus,
      ...(decision ? { decision } : {}),
    }
    if ((parsed.sourceStatus === 'unanchored') !== !parsed.concern.evidence)
      throw new TypeError('Inconsistent narrative source anchoring')
    if (parsed.decision?.status === 'confirmed' && parsed.sourceStatus !== 'matched')
      throw new TypeError('Unverified narrative source cannot be confirmed')
    return parsed
  })
  const rowsOmitted = asCount(root.rowsOmitted)
  if (new Set(rows.map(row => row.index)).size !== rows.length || rows.length + rowsOmitted > MAX_NARRATIVE_ROWS)
    throw new TypeError('Invalid narrative review coverage')
  return {
    verification: 'author-source-review',
    snapshotRevision: asText(root.snapshotRevision, 200),
    ...(subjectId === undefined ? {} : { subjectId }),
    ...(subjectFingerprint === undefined ? {} : { subjectFingerprint }),
    rows,
    rowsOmitted,
  }
}

/**
 * Capture explicit author confirm/dismiss decisions over paired source quotes,
 * without coupling to CreativeTeamRun or turning literal matching into a semantic verdict.
 * All concerns and decisions are validated before any byte-budget truncation occurs.
 */
export function createVerifierNarrativeReview(
  input: VerifierNarrativeInput,
  snapshot: { revision: string, files: Readonly<Record<string, string>> },
): VerifierNarrativeReview {
  const allowedRoot = resolveVerifierProjectRoot(snapshot.files)
  const normalizedInput = snapshotVerifierNarrativeInput(input, allowedRoot)
  const decisionMap = new Map(normalizedInput.decisions.map((item) => {
    const { index, ...decision } = item
    return [index, decision]
  }))
  const base = {
    verification: 'author-source-review' as const,
    snapshotRevision: snapshot.revision,
    ...(normalizedInput.subjectId === undefined ? {} : { subjectId: normalizedInput.subjectId }),
    ...(normalizedInput.subjectFingerprint === undefined ? {} : { subjectFingerprint: normalizedInput.subjectFingerprint }),
  }

  // Pass 1: validate every concern, decision binding, and source witness BEFORE truncating rows.
  const validatedRows: VerifierNarrativeRow[] = normalizedInput.concerns.map((concern, index) => {
    const sourceStatus = verifierNarrativeSourceStatus(concern, snapshot.files)
    const rawDecision = decisionMap.get(index)
    if (rawDecision) {
      if (rawDecision.concernId !== undefined && rawDecision.concernId !== concern.id)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision concernId mismatch')
      if (rawDecision.subjectFingerprint !== undefined && rawDecision.subjectFingerprint !== base.subjectFingerprint)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision subjectFingerprint mismatch')
      if (rawDecision.status === 'confirmed' && sourceStatus !== 'matched')
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    }
    const boundDecision = rawDecision
      ? {
          status: rawDecision.status,
          reason: rawDecision.reason,
          ...(concern.id !== undefined ? { concernId: concern.id } : {}),
          ...(base.subjectFingerprint !== undefined ? { subjectFingerprint: base.subjectFingerprint } : {}),
        }
      : undefined
    return {
      index,
      concern,
      sourceStatus,
      ...(boundDecision ? { decision: boundDecision } : {}),
    }
  })

  // Pass 2: select bounded rows within MAX_NARRATIVE_BYTES and record exact omissions.
  const rows: VerifierNarrativeRow[] = []
  for (const row of validatedRows) {
    const candidate = { ...base, rows: [...rows, row], rowsOmitted: validatedRows.length - rows.length - 1 }
    if (textEncoder.encode(JSON.stringify(candidate)).byteLength > MAX_NARRATIVE_BYTES)
      break
    rows.push(row)
  }
  return parseVerifierNarrativeReview({
    ...base,
    rows,
    rowsOmitted: validatedRows.length - rows.length,
  })
}

/** Verify that stored literal witness statuses and decision bindings still match the given source snapshot. */
export function assertVerifierNarrativeSource(
  review: VerifierNarrativeReview,
  files: Readonly<Record<string, string>>,
  expected?: VerifierNarrativeExpectation,
): void {
  if (expected?.subjectId !== undefined && review.subjectId !== expected.subjectId)
    throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: subjectId mismatch')
  if (expected?.subjectFingerprint !== undefined && review.subjectFingerprint !== expected.subjectFingerprint)
    throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: subjectFingerprint mismatch')
  for (const row of review.rows) {
    if (row.sourceStatus !== verifierNarrativeSourceStatus(row.concern, files))
      throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    if (row.decision) {
      if (row.decision.concernId !== undefined && row.decision.concernId !== row.concern.id)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision concernId mismatch')
      if (row.decision.subjectFingerprint !== undefined && row.decision.subjectFingerprint !== review.subjectFingerprint)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision subjectFingerprint mismatch')
      if (row.decision.status === 'confirmed' && row.sourceStatus !== 'matched')
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    }
  }
}
