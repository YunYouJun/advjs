import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { VerifierSourceLocation } from './contracts'
import {
  assertSafeVerifierReportPath,
  assertVerifierReadPath,
  MAX_VERIFIER_PATH_LENGTH,
  resolveVerifierProjectRoot,
} from './paths'

export const VERIFIER_VOICE_STATUSES = Object.freeze(['missing', 'unselected', 'stale', 'unavailable', 'ready', 'unresolved'] as const)
export const VERIFIER_MEDIA_STATUSES = Object.freeze(['missing', 'unselected', 'stale', 'unavailable', 'ready', 'unresolved'] as const)
export const VERIFIER_MEDIA_KINDS = Object.freeze(['image', 'audio', 'voice', 'other'] as const)

export type VerifierCoverageStatus = typeof VERIFIER_VOICE_STATUSES[number]
export type VerifierMediaKind = typeof VERIFIER_MEDIA_KINDS[number]

export interface VerifierVoiceRow {
  address: string
  lineId?: string
  speakerId: string
  source?: VerifierSourceLocation
  status: VerifierCoverageStatus
  takes: number
  profileMissing: boolean
  selected?: { takeId: string, assetId: string, sha256: string }
}

/** Bounded author-host voice inventory; byte matching never certifies audio playback. */
export interface VerifierVoiceCoverage {
  verification: 'author-host-byte-check'
  snapshotRevision: string
  locale: string
  complete: boolean
  rows: readonly VerifierVoiceRow[]
  rowsOmitted: number
}

export interface VerifierMediaRow {
  assetId: string
  kind: VerifierMediaKind
  status: VerifierCoverageStatus
  bindingPath?: string
  source?: VerifierSourceLocation
  sha256?: string
  dimensions?: { width: number, height: number }
  durationMs?: number
  note?: string
}

/** Bounded author-host media byte/decode inventory; never certifies visual rendering or audio playback. */
export interface VerifierMediaCoverage {
  verification: 'author-host-byte-check'
  snapshotRevision: string
  complete: boolean
  rows: readonly VerifierMediaRow[]
  rowsOmitted: number
}

export interface VerifierSnapshotContext {
  readonly projectId: string
  readonly revisionScheme: AgentRevisionScheme
  readonly revision: string
  readonly files: Readonly<Record<string, string>>
}

export type VerifierVoiceCoverageInspector = (
  snapshot: VerifierSnapshotContext,
  signal?: AbortSignal,
) => Promise<VerifierVoiceCoverage>

export type VerifierMediaCoverageInspector = (
  snapshot: VerifierSnapshotContext,
  signal?: AbortSignal,
) => Promise<VerifierMediaCoverage>

const RUNTIME_ADDRESS_RE = /^[\w.-]+#[\w.$-]+$/
const SHA256_HEX_RE = /^[a-f0-9]{64}$/
const SHA256_PREFIXED_RE = /^sha256:[a-f0-9]{64}$/
const MAX_COVERAGE_ROWS = 128
const MAX_COVERAGE_BYTES = 16384
const textEncoder = new TextEncoder()

function asObject(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key)))
    throw new TypeError(`Invalid ${label}`)
  return value as Record<string, unknown>
}

function asText(value: unknown, max = 200, label = 'coverage text'): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new TypeError(`Invalid ${label}`)
  return value
}

function asCount(value: unknown, max = 100000, label = 'coverage count'): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > max)
    throw new TypeError(`Invalid ${label}`)
  return Number(value)
}

function asSource(value: unknown): VerifierSourceLocation {
  const source = asObject(value, ['path', 'line', 'column'], 'coverage source location')
  const path = asText(source.path, MAX_VERIFIER_PATH_LENGTH, 'coverage source path')
  assertSafeVerifierReportPath(path)
  if (source.line !== undefined && asCount(source.line, 1000000, 'coverage source line') < 1)
    throw new TypeError('Invalid coverage source line')
  if (source.column !== undefined && asCount(source.column, 1000000, 'coverage source column') < 1)
    throw new TypeError('Invalid coverage source column')
  return {
    path,
    ...(source.line === undefined ? {} : { line: asCount(source.line, 1000000, 'coverage source line') }),
    ...(source.column === undefined ? {} : { column: asCount(source.column, 1000000, 'coverage source column') }),
  }
}

export function parseVerifierVoiceCoverage(value: unknown): VerifierVoiceCoverage {
  const root = asObject(value, ['verification', 'snapshotRevision', 'locale', 'complete', 'rows', 'rowsOmitted'], 'verifier voice coverage')
  if (root.verification !== 'author-host-byte-check'
    || typeof root.complete !== 'boolean'
    || !SHA256_PREFIXED_RE.test(String(root.snapshotRevision))
    || !Array.isArray(root.rows)
    || root.rows.length > MAX_COVERAGE_ROWS
    || textEncoder.encode(JSON.stringify(value)).byteLength > MAX_COVERAGE_BYTES) {
    throw new TypeError('Invalid verifier voice coverage')
  }
  const rows = root.rows.map((raw): VerifierVoiceRow => {
    const item = asObject(raw, ['address', 'lineId', 'speakerId', 'source', 'status', 'takes', 'profileMissing', 'selected'], 'verifier voice row')
    const address = asText(item.address, 200, 'voice row address')
    if (!RUNTIME_ADDRESS_RE.test(address)
      || !VERIFIER_VOICE_STATUSES.includes(item.status as VerifierCoverageStatus)
      || typeof item.profileMissing !== 'boolean') {
      throw new TypeError('Invalid verifier voice row')
    }
    const source = item.source === undefined ? undefined : asSource(item.source)
    const selectedRaw = item.selected === undefined ? undefined : asObject(item.selected, ['takeId', 'assetId', 'sha256'], 'voice selected take')
    if (selectedRaw && !SHA256_HEX_RE.test(String(selectedRaw.sha256)))
      throw new TypeError('Invalid verifier voice digest')
    const selected = selectedRaw
      ? { takeId: asText(selectedRaw.takeId), assetId: asText(selectedRaw.assetId), sha256: asText(selectedRaw.sha256) }
      : undefined
    const takes = asCount(item.takes, 100000, 'voice takes')
    if ((['ready', 'stale', 'unavailable'].includes(String(item.status)) && !selected)
      || (selected && !takes)
      || (item.status === 'missing' && takes !== 0)
      || (item.status === 'unselected' && (!takes || selected))
      || (item.status !== 'unresolved' && !item.lineId)) {
      throw new TypeError('Inconsistent verifier voice selection')
    }
    return {
      address,
      ...(item.lineId === undefined ? {} : { lineId: asText(item.lineId) }),
      speakerId: asText(item.speakerId),
      status: item.status as VerifierCoverageStatus,
      takes,
      profileMissing: item.profileMissing,
      ...(source ? { source } : {}),
      ...(selected ? { selected } : {}),
    }
  })
  if (new Set(rows.map(item => item.address)).size !== rows.length)
    throw new TypeError('Duplicate verifier voice address')
  return {
    verification: 'author-host-byte-check',
    snapshotRevision: asText(root.snapshotRevision),
    locale: asText(root.locale, 64, 'voice locale'),
    complete: root.complete,
    rows,
    rowsOmitted: asCount(root.rowsOmitted, 100000, 'voice rowsOmitted'),
  }
}

/** Prioritize non-ready voice rows before matching bytes and record omissions explicitly. */
export function createVerifierVoiceCoverage(
  input: Omit<VerifierVoiceCoverage, 'verification' | 'rowsOmitted'>,
): VerifierVoiceCoverage {
  const ordered = [...input.rows.filter(item => item.status !== 'ready'), ...input.rows.filter(item => item.status === 'ready')]
  const rows: VerifierVoiceRow[] = []
  let bytes = 512
  for (const row of ordered) {
    const size = textEncoder.encode(JSON.stringify(row)).byteLength + 1
    if (rows.length >= MAX_COVERAGE_ROWS || bytes + size > MAX_COVERAGE_BYTES)
      break
    rows.push(row)
    bytes += size
  }
  return parseVerifierVoiceCoverage({
    ...input,
    verification: 'author-host-byte-check',
    rows,
    rowsOmitted: input.rows.length - rows.length,
  })
}

export interface ParseVerifierMediaCoverageSnapshot {
  files: Readonly<Record<string, string>>
  root?: string
}

export function parseVerifierMediaCoverage(
  value: unknown,
  snapshot?: ParseVerifierMediaCoverageSnapshot,
): VerifierMediaCoverage {
  const root = asObject(value, ['verification', 'snapshotRevision', 'complete', 'rows', 'rowsOmitted'], 'verifier media coverage')
  if (root.verification !== 'author-host-byte-check'
    || typeof root.complete !== 'boolean'
    || !SHA256_PREFIXED_RE.test(String(root.snapshotRevision))
    || !Array.isArray(root.rows)
    || root.rows.length > MAX_COVERAGE_ROWS
    || textEncoder.encode(JSON.stringify(value)).byteLength > MAX_COVERAGE_BYTES) {
    throw new TypeError('Invalid verifier media coverage')
  }
  const activeRoot = snapshot ? (snapshot.root ?? resolveVerifierProjectRoot(snapshot.files)) : undefined
  const rows = root.rows.map((raw): VerifierMediaRow => {
    const item = asObject(raw, ['assetId', 'kind', 'status', 'bindingPath', 'source', 'sha256', 'dimensions', 'durationMs', 'note'], 'verifier media row')
    const kind = item.kind as VerifierMediaKind
    const status = item.status as VerifierCoverageStatus
    if (!VERIFIER_MEDIA_KINDS.includes(kind) || !VERIFIER_MEDIA_STATUSES.includes(status))
      throw new TypeError('Invalid verifier media row kind or status')
    const bindingPath = item.bindingPath === undefined ? undefined : asText(item.bindingPath, MAX_VERIFIER_PATH_LENGTH, 'media bindingPath')
    if (bindingPath !== undefined)
      assertSafeVerifierReportPath(bindingPath)
    const source = item.source === undefined ? undefined : asSource(item.source)
    if (item.sha256 !== undefined && !SHA256_HEX_RE.test(String(item.sha256)))
      throw new TypeError('Invalid verifier media sha256')
    const dimensionsRaw = item.dimensions === undefined ? undefined : asObject(item.dimensions, ['width', 'height'], 'media dimensions')
    const dimensions = dimensionsRaw
      ? { width: asCount(dimensionsRaw.width, 65536, 'media width'), height: asCount(dimensionsRaw.height, 65536, 'media height') }
      : undefined
    const durationMs = item.durationMs === undefined ? undefined : asCount(item.durationMs, Number.MAX_SAFE_INTEGER, 'media durationMs')
    if (dimensions && (dimensions.width < 1 || dimensions.height < 1))
      throw new TypeError('Invalid verifier media dimensions: width and height must be positive')
    if (status === 'ready') {
      if (!item.sha256)
        throw new TypeError('Ready media row requires a verified sha256 digest')
      if (!bindingPath)
        throw new TypeError('Ready media row requires a bindingPath')
      if (snapshot) {
        assertVerifierReadPath(bindingPath, activeRoot)
        if (!Object.hasOwn(snapshot.files, bindingPath))
          throw new TypeError(`Ready media bindingPath does not exist in snapshot: ${bindingPath}`)
      }
      if (kind === 'image' && !dimensions)
        throw new TypeError('Ready image row requires positive decoded dimensions')
      if ((kind === 'audio' || kind === 'voice') && (durationMs === undefined || durationMs < 1))
        throw new TypeError('Ready audio/voice row requires a positive durationMs')
    }
    return {
      assetId: asText(item.assetId, 200, 'media assetId'),
      kind,
      status,
      ...(bindingPath === undefined ? {} : { bindingPath }),
      ...(source ? { source } : {}),
      ...(item.sha256 === undefined ? {} : { sha256: asText(item.sha256, 64, 'media sha256') }),
      ...(dimensions ? { dimensions } : {}),
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(item.note === undefined ? {} : { note: asText(item.note, 500, 'media note') }),
    }
  })
  if (new Set(rows.map(item => item.assetId)).size !== rows.length)
    throw new TypeError('Duplicate verifier media assetId')
  return {
    verification: 'author-host-byte-check',
    snapshotRevision: asText(root.snapshotRevision),
    complete: root.complete,
    rows,
    rowsOmitted: asCount(root.rowsOmitted, 100000, 'media rowsOmitted'),
  }
}

/** Prioritize non-ready media rows before matching bytes and record omissions explicitly. */
export function createVerifierMediaCoverage(
  input: Omit<VerifierMediaCoverage, 'verification' | 'rowsOmitted'>,
): VerifierMediaCoverage {
  const ordered = [...input.rows.filter(item => item.status !== 'ready'), ...input.rows.filter(item => item.status === 'ready')]
  const rows: VerifierMediaRow[] = []
  let bytes = 512
  for (const row of ordered) {
    const size = textEncoder.encode(JSON.stringify(row)).byteLength + 1
    if (rows.length >= MAX_COVERAGE_ROWS || bytes + size > MAX_COVERAGE_BYTES)
      break
    rows.push(row)
    bytes += size
  }
  return parseVerifierMediaCoverage({
    ...input,
    verification: 'author-host-byte-check',
    rows,
    rowsOmitted: input.rows.length - rows.length,
  })
}
