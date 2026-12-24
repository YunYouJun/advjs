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

const READ_PATH_RE = /^(?:adv\.config\.json|(?:README|ASSETS|LICENSE)\.md|adv\/[\w/-][\w./-]*\.(?:md|json))$/
const SHA256_PREFIXED_RE = /^sha256:[a-f0-9]{64}$/
const MAX_NARRATIVE_ROWS = 32
const MAX_NARRATIVE_BYTES = 16384
const textEncoder = new TextEncoder()

function assertSafePath(path: string): void {
  if (!READ_PATH_RE.test(path) || path.split('/').some(segment => segment === '..' || segment === '.' || !segment))
    throw new TypeError(`Unsupported verifier narrative source path: ${path}`)
}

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

function parseQuote(value: unknown): VerifierSourceQuote {
  const item = asObject(value, ['path', 'line', 'endLine', 'text'], 'narrative quote')
  const path = asText(item.path, 200, 'narrative quote path')
  assertSafePath(path)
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
  const item = asObject(value, ['status', 'reason'], 'narrative decision')
  if (item.status !== 'confirmed' && item.status !== 'dismissed')
    throw new TypeError('Invalid narrative review decision')
  return { status: item.status, reason: asText(item.reason, 1000, 'narrative decision reason') }
}

/** Check literal line match with CRLF normalized to LF only. */
export function verifierNarrativeQuoteMatches(
  quote: VerifierSourceQuote,
  files: Readonly<Record<string, string>>,
): boolean {
  const content = files[quote.path]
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
): VerifierNarrativeConcern {
  const item = asObject(value, ['id', 'path', 'line', 'expected', 'actual', 'suggestion', 'evidence'], 'narrative concern')
  const path = asText(item.path, 200, 'narrative concern path')
  assertSafePath(path)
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
            expected: parseQuote(evidenceRaw.expected),
            actual: parseQuote(evidenceRaw.actual),
          },
        }
      : {}),
  }
  if (concern.evidence && (concern.evidence.actual.path !== path || concern.evidence.actual.line !== position))
    throw new TypeError('Narrative concern location differs from its actual witness')
  if (files) {
    const content = files[path]
    if (content === undefined
      || position > content.replace(/\r\n/g, '\n').split('\n').length
      || verifierNarrativeSourceStatus(concern, files) === 'changed') {
      throw new TypeError('Narrative concern does not match frozen source')
    }
  }
  return concern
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
  const rows = root.rows.map((raw): VerifierNarrativeRow => {
    const item = asObject(raw, ['index', 'concern', 'sourceStatus', 'decision'], 'narrative review row')
    if (item.sourceStatus !== 'matched' && item.sourceStatus !== 'unanchored' && item.sourceStatus !== 'changed')
      throw new TypeError('Invalid narrative source status')
    const parsed: VerifierNarrativeRow = {
      index: asCount(item.index, MAX_NARRATIVE_ROWS - 1),
      concern: parseVerifierNarrativeConcern(item.concern),
      sourceStatus: item.sourceStatus,
      ...(item.decision === undefined ? {} : { decision: parseDecision(item.decision) }),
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
    ...(root.subjectId === undefined ? {} : { subjectId: asText(root.subjectId, 200) }),
    ...(root.subjectFingerprint === undefined ? {} : { subjectFingerprint: asText(root.subjectFingerprint, 200) }),
    rows,
    rowsOmitted,
  }
}

/**
 * Capture explicit author confirm/dismiss decisions over paired source quotes,
 * without coupling to CreativeTeamRun or turning literal matching into a semantic verdict.
 */
export function createVerifierNarrativeReview(
  input: VerifierNarrativeInput,
  snapshot: { revision: string, files: Readonly<Record<string, string>> },
): VerifierNarrativeReview {
  if (!Array.isArray(input.concerns) || input.concerns.length > MAX_NARRATIVE_ROWS)
    throw new TypeError('Invalid narrative concerns collection')
  if (!Array.isArray(input.decisions)
    || input.decisions.length > input.concerns.length
    || new Set(input.decisions.map(item => item.index)).size !== input.decisions.length) {
    throw new TypeError('Invalid narrative author decisions')
  }
  const decisionMap = new Map(input.decisions.map((item) => {
    const index = asCount(item.index, input.concerns.length - 1)
    return [index, parseDecision({ status: item.status, reason: item.reason })]
  }))
  const base = {
    verification: 'author-source-review' as const,
    snapshotRevision: snapshot.revision,
    ...(input.subjectId === undefined ? {} : { subjectId: asText(input.subjectId, 200) }),
    ...(input.subjectFingerprint === undefined ? {} : { subjectFingerprint: asText(input.subjectFingerprint, 200) }),
  }
  const rows: VerifierNarrativeRow[] = []
  for (const [index, rawConcern] of input.concerns.entries()) {
    const concern = parseVerifierNarrativeConcern(rawConcern)
    const sourceStatus = verifierNarrativeSourceStatus(concern, snapshot.files)
    const decision = decisionMap.get(index)
    if (decision?.status === 'confirmed' && sourceStatus !== 'matched')
      throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    const row: VerifierNarrativeRow = {
      index,
      concern,
      sourceStatus,
      ...(decision ? { decision } : {}),
    }
    const candidate = { ...base, rows: [...rows, row], rowsOmitted: input.concerns.length - rows.length - 1 }
    if (textEncoder.encode(JSON.stringify(candidate)).byteLength > MAX_NARRATIVE_BYTES)
      break
    rows.push(row)
  }
  return parseVerifierNarrativeReview({
    ...base,
    rows,
    rowsOmitted: input.concerns.length - rows.length,
  })
}

/** Verify that stored literal witness statuses still match the given source snapshot. */
export function assertVerifierNarrativeSource(
  review: VerifierNarrativeReview,
  files: Readonly<Record<string, string>>,
): void {
  for (const row of review.rows) {
    if (row.sourceStatus !== verifierNarrativeSourceStatus(row.concern, files))
      throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
  }
}
