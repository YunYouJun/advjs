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

export interface VerifierNarrativeRowDecision extends Omit<VerifierNarrativeDecision, 'index'> {
  /** Synchronous SHA-256 digest of the canonicalized concern text this decision applies to. */
  concernDigest: string
}

export interface VerifierNarrativeRow {
  index: number
  concern: VerifierNarrativeConcern
  sourceStatus: VerifierNarrativeSourceStatus
  decision?: VerifierNarrativeRowDecision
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
  /** Original canonical concerns used to verify that interpretations and quotes were not substituted. */
  concerns?: readonly VerifierNarrativeConcern[]
}

const SHA256_PREFIXED_RE = /^sha256:[a-f0-9]{64}$/
const SHA256_HEX_RE = /^[a-f0-9]{64}$/
const MAX_NARRATIVE_ROWS = 32
const MAX_NARRATIVE_BYTES = 16384
const textEncoder = new TextEncoder()
const SHA256_K = new Uint32Array([
  0x428A2F98,
  0x71374491,
  0xB5C0FBCF,
  0xE9B5DBA5,
  0x3956C25B,
  0x59F111F1,
  0x923F82A4,
  0xAB1C5ED5,
  0xD807AA98,
  0x12835B01,
  0x243185BE,
  0x550C7DC3,
  0x72BE5D74,
  0x80DEB1FE,
  0x9BDC06A7,
  0xC19BF174,
  0xE49B69C1,
  0xEFBE4786,
  0x0FC19DC6,
  0x240CA1CC,
  0x2DE92C6F,
  0x4A7484AA,
  0x5CB0A9DC,
  0x76F988DA,
  0x983E5152,
  0xA831C66D,
  0xB00327C8,
  0xBF597FC7,
  0xC6E00BF3,
  0xD5A79147,
  0x06CA6351,
  0x14292967,
  0x27B70A85,
  0x2E1B2138,
  0x4D2C6DFC,
  0x53380D13,
  0x650A7354,
  0x766A0ABB,
  0x81C2C92E,
  0x92722C85,
  0xA2BFE8A1,
  0xA81A664B,
  0xC24B8B70,
  0xC76C51A3,
  0xD192E819,
  0xD6990624,
  0xF40E3585,
  0x106AA070,
  0x19A4C116,
  0x1E376C08,
  0x2748774C,
  0x34B0BCB5,
  0x391C0CB3,
  0x4ED8AA4A,
  0x5B9CCA4F,
  0x682E6FF3,
  0x748F82EE,
  0x78A5636F,
  0x84C87814,
  0x8CC70208,
  0x90BEFFFA,
  0xA4506CEB,
  0xBEF9A3F7,
  0xC67178F2,
])

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

/** Pure-JS synchronous SHA-256 hex digest safe across Browser, Node, and iOS JavaScriptCore. */
function sha256HexSync(input: string): string {
  const bytes = textEncoder.encode(input)
  const bitLen = bytes.length * 8
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  let h0 = 0x6A09E667
  let h1 = 0xBB67AE85
  let h2 = 0x3C6EF372
  let h3 = 0xA54FF53A
  let h4 = 0x510E527F
  let h5 = 0x9B05688C
  let h6 = 0x1F83D9AB
  let h7 = 0x5BE0CD19
  const w = new Uint32Array(64)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++)
      w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (s0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(word => word.toString(16).padStart(8, '0')).join('')
}

function computeConcernDigest(concern: VerifierNarrativeConcern): string {
  return sha256HexSync(JSON.stringify(concern))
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

function parseRowDecision(value: unknown): VerifierNarrativeRowDecision {
  const item = asObject(value, ['status', 'reason', 'concernId', 'subjectFingerprint', 'concernDigest'], 'narrative decision')
  if (item.status !== 'confirmed' && item.status !== 'dismissed')
    throw new TypeError('Invalid narrative review decision')
  if (typeof item.concernDigest !== 'string' || !SHA256_HEX_RE.test(item.concernDigest))
    throw new TypeError('Invalid narrative decision concernDigest')
  return {
    status: item.status,
    reason: asText(item.reason, 1000, 'narrative decision reason'),
    ...(item.concernId === undefined ? {} : { concernId: asText(item.concernId, 128, 'narrative decision concernId') }),
    ...(item.subjectFingerprint === undefined ? {} : { subjectFingerprint: asText(item.subjectFingerprint, 200, 'narrative decision subjectFingerprint') }),
    concernDigest: item.concernDigest,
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
    const decision = item.decision === undefined ? undefined : parseRowDecision(item.decision)
    if (decision) {
      if (concern.id !== undefined || decision.concernId !== undefined) {
        if (decision.concernId !== concern.id)
          throw new TypeError('Narrative decision concernId does not match concern')
      }
      if (subjectFingerprint !== undefined || decision.subjectFingerprint !== undefined) {
        if (decision.subjectFingerprint !== subjectFingerprint)
          throw new TypeError('Narrative decision subjectFingerprint does not match review subject')
      }
      if (decision.concernDigest !== computeConcernDigest(concern))
        throw new TypeError('Narrative decision concernDigest does not match concern')
    }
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
    const boundDecision: VerifierNarrativeRowDecision | undefined = rawDecision
      ? {
          status: rawDecision.status,
          reason: rawDecision.reason,
          ...(concern.id !== undefined ? { concernId: concern.id } : {}),
          ...(base.subjectFingerprint !== undefined ? { subjectFingerprint: base.subjectFingerprint } : {}),
          concernDigest: computeConcernDigest(concern),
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
  if (expected?.concerns !== undefined && review.rows.length + review.rowsOmitted !== expected.concerns.length)
    throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: concern count mismatch')
  for (const row of review.rows) {
    const normalizedConcern = parseVerifierNarrativeConcern(row.concern)
    if (expected?.concerns !== undefined) {
      const expectedConcern = parseVerifierNarrativeConcern(expected.concerns[row.index])
      if (JSON.stringify(normalizedConcern) !== JSON.stringify(expectedConcern))
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: concern content mismatch')
    }
    if (row.sourceStatus !== verifierNarrativeSourceStatus(normalizedConcern, files))
      throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    if (row.decision) {
      if ((normalizedConcern.id !== undefined || row.decision.concernId !== undefined) && row.decision.concernId !== normalizedConcern.id)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision concernId mismatch')
      if ((review.subjectFingerprint !== undefined || row.decision.subjectFingerprint !== undefined) && row.decision.subjectFingerprint !== review.subjectFingerprint)
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision subjectFingerprint mismatch')
      if (row.decision.concernDigest !== computeConcernDigest(normalizedConcern))
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT: decision concernDigest mismatch')
      if (row.decision.status === 'confirmed' && row.sourceStatus !== 'matched')
        throw new Error('VERIFIER_NARRATIVE_SOURCE_CONFLICT')
    }
  }
}
