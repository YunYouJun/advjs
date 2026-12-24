import type { AdvMusicUsage } from '@advjs/types'
import type { AgentRevisionScheme } from '../proposals/fingerprints'

export const MEDIA_SCHEMA_VERSION = 1 as const

export const MEDIA_ORIGIN_KINDS = Object.freeze([
  'manual-import',
  'managed-job',
] as const)
export type MediaOriginKind = typeof MEDIA_ORIGIN_KINDS[number]

export const MEDIA_TARGET_KINDS = Object.freeze([
  'image',
  'voice',
  'music',
] as const)
export type MediaTargetKind = typeof MEDIA_TARGET_KINDS[number]

export const MEDIA_LIFECYCLE_STATES = Object.freeze([
  'briefed',
  'job_queued',
  'job_running',
  'staged',
  'verified',
  'candidate',
  'registered',
  'selected',
  'adopted',
  'published',
  'stale',
  'failed',
  'cancelled',
  'reconcile_required',
] as const)
export type MediaLifecycleState = typeof MEDIA_LIFECYCLE_STATES[number]

export const MEDIA_IMAGE_MIME_TYPES = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/webp',
] as const)
export type MediaImageMimeType = typeof MEDIA_IMAGE_MIME_TYPES[number]

export const MEDIA_VOICE_MIME_TYPES = Object.freeze([
  'audio/wav',
] as const)
export type MediaVoiceMimeType = typeof MEDIA_VOICE_MIME_TYPES[number]

export const MEDIA_MUSIC_MIME_TYPES = Object.freeze([
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/flac',
] as const)
export type MediaMusicMimeType = typeof MEDIA_MUSIC_MIME_TYPES[number]

export const MEDIA_VERIFICATION_SOURCES = Object.freeze([
  'author-host',
  'managed-receipt',
] as const)
export type MediaVerificationSource = typeof MEDIA_VERIFICATION_SOURCES[number]

export const MEDIA_HARD_LIMITS = Object.freeze({
  maxImageBytes: 20 * 1024 * 1024,
  maxVoiceBytes: 32 * 1024 * 1024,
  maxMusicBytes: 64 * 1024 * 1024,
  maxImageDimension: 16384,
  maxImagePixels: 64_000_000,
  maxVoiceDurationSec: 120,
  maxMusicDurationSec: 600,
  maxWritesPerCandidate: 8,
  maxWriteBytes: 256 * 1024,
  maxFiles: 2048,
  maxTotalBytes: 16 * 1024 * 1024,
  maxCatalogIncludes: 128,
  maxCatalogAssets: 2048,
  maxVoiceTakesPerLineLocale: 256,
  maxTextLength: 4000,
  maxIdLength: 200,
  maxLocaleLength: 40,
  maxCanonicalBudget: 16000,
  maxCanonicalBytes: 512 * 1024,
  maxCanonicalDepth: 24,
  maxYamlSourceBytes: 64 * 1024,
} as const)

export type MediaLifecycleErrorCode
  = | 'invalid_input'
    | 'invalid_authority'
    | 'invalid_catalog'
    | 'invalid_binding'
    | 'invalid_media'
    | 'invalid_voice'
    | 'source_conflict'
    | 'registration_required'
    | 'consent_required'
    | 'empty_change'
    | 'admission_denied'

export class MediaLifecycleError extends Error {
  readonly code: MediaLifecycleErrorCode

  constructor(code: MediaLifecycleErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'MediaLifecycleError'
    this.code = code
  }
}

export type MediaTarget
  = | {
    readonly kind: 'image'
    readonly role: 'background'
    readonly assetId: string
    readonly sceneId: string
    readonly locationId?: string
    readonly allowReplace?: boolean
  }
  | {
    readonly kind: 'image'
    readonly role: 'character' | 'expression'
    readonly assetId: string
    readonly characterId: string
    readonly expression?: string
    readonly allowReplace?: boolean
  }
  | {
    readonly kind: 'voice'
    readonly assetId: string
    readonly lineId: string
    readonly locale: string
    readonly takeId: string
    readonly speakerId: string
    readonly lineText: string
    readonly sourcePath: string
    readonly sourceSpan?: { readonly line: number, readonly endLine: number, readonly text: string }
    readonly phase: 'registered' | 'selected'
    readonly replaceSelected?: boolean
  }
  | {
    readonly kind: 'music'
    readonly assetId: string
    readonly usage: AdvMusicUsage
    readonly allowReplace?: boolean
  }

export interface MediaDimensions {
  readonly width: number
  readonly height: number
}

export interface MediaRights {
  readonly license: string
  readonly subject: string
  readonly consentRecord: string
}

export interface MediaCandidateEvidence {
  readonly verification: MediaVerificationSource
  readonly origin: MediaOriginKind
  readonly jobId?: string
  readonly target:
    | { readonly kind: 'image', readonly assetId: string }
    | {
      readonly kind: 'voice'
      readonly assetId: string
      readonly lineId: string
      readonly locale: string
      readonly takeId: string
      readonly phase: 'registered' | 'selected'
    }
    | {
      readonly kind: 'music'
      readonly assetId: string
      readonly usage: AdvMusicUsage
    }
  readonly sha256: string
  readonly bytes: number
  readonly mimeType: MediaImageMimeType | MediaVoiceMimeType | MediaMusicMimeType
  readonly mediaPath: string
  readonly dimensions?: MediaDimensions
  readonly durationSec?: number
  readonly rights?: MediaRights
}

export interface MediaFileChange {
  readonly path: string
  readonly before: string | null
  readonly after: string | null
}

export interface MediaJobAdmissionState {
  readonly accountId: string
  readonly applicationId: string
  readonly projectId: string
  readonly activeJobCount: number
  readonly maxConcurrentJobs: number
  readonly availableMicroPoints: number
  readonly reservedMicroPoints: number
  readonly hasReconcileRequired: boolean
  readonly generationEnabled: boolean
}

export interface MediaJobAdmissionRequest {
  readonly operation: 'dispatch' | 'query' | 'cancel' | 'reconcile'
  readonly origin: MediaOriginKind
  readonly accountId: string
  readonly applicationId: string
  readonly projectId: string
  readonly estimatedMicroPoints?: number
}

export interface MediaJobAdmissionDecision {
  readonly allowed: boolean
  readonly reason:
    | 'allowed'
    | 'generation_disabled'
    | 'reconcile_required'
    | 'concurrency_limit'
    | 'reservation_pending'
    | 'balance_insufficient'
    | 'boundary_mismatch'
    | 'invalid_request'
}

export interface MediaAdoptionReceipt {
  readonly candidateId: string
  readonly candidateFingerprint: string
  readonly projectId: string
  readonly workspaceId?: string
  readonly adoptedAt: string
}

export interface AuthoringMediaCandidate {
  readonly schemaVersion: typeof MEDIA_SCHEMA_VERSION
  readonly id: string
  readonly projectId: string
  readonly workspaceId?: string
  readonly origin: {
    readonly kind: MediaOriginKind
    readonly jobId?: string
  }
  readonly baseline: {
    readonly revisionScheme: AgentRevisionScheme
    readonly projectRevision: string
    readonly root: string
    readonly dependencies: Readonly<Record<string, string | null>>
  }
  readonly evidence: MediaCandidateEvidence
  readonly changes: readonly MediaFileChange[]
  readonly requiredHostCapabilities: readonly string[]
  readonly state: 'candidate' | 'adopted'
  readonly fingerprint: string
  readonly reason: string
}

export const SHA256_HEX_RE = /^[a-f0-9]{64}$/
const UUID_V7_BODY = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
export const AUDIO_LINE_ID_RE = new RegExp(`^line_${UUID_V7_BODY}$`, 'u')
export const AUDIO_TAKE_ID_RE = new RegExp(`^take_${UUID_V7_BODY}$`, 'u')
export const AUDIO_ASSET_ID_RE = new RegExp(`^audio_${UUID_V7_BODY}$`, 'u')
export const VOICE_SPEAKER_SLUG_RE = /^[a-z0-9][a-z0-9._-]*$/u
export const RESERVED_MEDIA_SEGMENTS = Object.freeze(['.', '..', '.git', 'node_modules'] as const)
const UNSAFE_MEDIA_SEGMENT_RE = /[\p{Cc}\\/]/u
const CONTROL_CHAR_RE = /\p{Cc}/u
const WINDOWS_DRIVE_RE = /^[a-z]:/iu

/**
 * Strictly validate and normalize a project root directory once.
 * Never silently falls back to `adv` on malformed input.
 */
export function normalizeStrictMediaRoot(rawRoot: unknown): string {
  if (rawRoot === undefined)
    return 'adv'
  if (typeof rawRoot !== 'string' || !rawRoot.trim() || CONTROL_CHAR_RE.test(rawRoot))
    throw new MediaLifecycleError('invalid_authority', 'Invalid project root')
  if (rawRoot.startsWith('/') || rawRoot.includes('\\'))
    throw new MediaLifecycleError('invalid_authority', `Unsafe project root: ${rawRoot}`)
  let trimmed = rawRoot
  while (trimmed.startsWith('./'))
    trimmed = trimmed.slice(2)
  while (trimmed.endsWith('/'))
    trimmed = trimmed.slice(0, -1)
  if (!trimmed || trimmed === '.')
    throw new MediaLifecycleError('invalid_authority', `Invalid project root: ${rawRoot}`)
  const segments = trimmed.split('/')
  if (segments.some(seg => !seg
    || !seg.trim()
    || WINDOWS_DRIVE_RE.test(seg)
    || RESERVED_MEDIA_SEGMENTS.includes(seg.toLowerCase() as typeof RESERVED_MEDIA_SEGMENTS[number])
    || UNSAFE_MEDIA_SEGMENT_RE.test(seg))) {
    throw new MediaLifecycleError('invalid_authority', `Unsafe project root: ${rawRoot}`)
  }
  const normalized = segments.join('/')
  if (normalized.length > 128)
    throw new MediaLifecycleError('invalid_authority', `Project root exceeds 128 characters: ${normalized.length}`)
  return normalized
}

/** Deeply freeze plain object/array values so callers cannot mutate invariants. */
export function deepFreezeMedia<T>(value: T): T {
  if (value === null || typeof value !== 'object')
    return value
  if (!Object.isFrozen(value))
    Object.freeze(value)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++)
      deepFreezeMedia(value[i])
  }
  else {
    for (const key of Object.keys(value as Record<string, unknown>))
      deepFreezeMedia((value as Record<string, unknown>)[key])
  }
  return value
}

/**
 * Read an own data property exactly once, rejecting accessor properties (getters/setters)
 * that could return different values between validation and use.
 */
export function readOwnDataProperty(source: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key)
  if (!descriptor)
    return undefined
  if ('get' in descriptor || 'set' in descriptor)
    throw new MediaLifecycleError('invalid_input', `Accessor property is not allowed: ${key}`)
  return descriptor.value
}

export function readPlainRecord(value: unknown, label: string, allowedKeys?: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new MediaLifecycleError('invalid_input', `${label} must be a plain object`)
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null)
    throw new MediaLifecycleError('invalid_input', `${label} must be a plain object`)
  if (Object.getOwnPropertySymbols(value).length > 0)
    throw new MediaLifecycleError('invalid_input', `Symbol properties are not allowed in ${label}`)
  const allNames = Object.getOwnPropertyNames(value)
  const keys: string[] = []
  for (const name of allNames) {
    const desc = Object.getOwnPropertyDescriptor(value, name)
    if (!desc)
      continue
    if ('get' in desc || 'set' in desc)
      throw new MediaLifecycleError('invalid_input', `Accessor property is not allowed: ${name}`)
    if (desc.enumerable)
      keys.push(name)
  }
  if (allowedKeys) {
    const allowedSet = new Set(allowedKeys)
    for (const key of keys) {
      if (!allowedSet.has(key))
        throw new MediaLifecycleError('invalid_input', `Unknown field in ${label}: ${key}`)
    }
  }
  const result: Record<string, unknown> = Object.create(null)
  for (const key of keys)
    result[key] = readOwnDataProperty(value as Record<string, unknown>, key)
  return result
}

export function readPlainArray(value: unknown, label: string, maxLength: number): unknown[] {
  if (!Array.isArray(value))
    throw new MediaLifecycleError('invalid_input', `${label} must be an array`)
  const lengthDesc = Object.getOwnPropertyDescriptor(value, 'length')
  const length = lengthDesc && typeof lengthDesc.value === 'number' ? lengthDesc.value : -1
  if (!Number.isSafeInteger(length) || length < 0 || length > maxLength)
    throw new MediaLifecycleError('invalid_input', `${label} exceeds length limit`)
  const items: unknown[] = []
  for (let i = 0; i < length; i++) {
    const desc = Object.getOwnPropertyDescriptor(value, String(i))
    if (!desc)
      throw new MediaLifecycleError('invalid_input', `${label}[${i}] is missing`)
    if ('get' in desc || 'set' in desc)
      throw new MediaLifecycleError('invalid_input', `${label}[${i}] cannot be an accessor`)
    items.push(desc.value)
  }
  return items
}

export function readNonEmptyString(value: unknown, label: string, maxLength: number = MEDIA_HARD_LIMITS.maxIdLength): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength)
    throw new MediaLifecycleError('invalid_input', `${label} must be a non-empty string within ${maxLength} chars`)
  return value
}

export function readBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean')
    throw new MediaLifecycleError('invalid_input', `${label} must be a boolean`)
  return value
}

export function readSafeMediaPath(value: unknown, label: string): string {
  const path = readNonEmptyString(value, label, 512)
  if (path.startsWith('/') || path.endsWith('/') || path.includes('\\') || WINDOWS_DRIVE_RE.test(path))
    throw new MediaLifecycleError('invalid_media', `Unsafe ${label}: ${path}`)
  const segments = path.split('/')
  if (segments.some(segment => !segment
    || !segment.trim()
    || RESERVED_MEDIA_SEGMENTS.includes(segment.toLowerCase() as typeof RESERVED_MEDIA_SEGMENTS[number])
    || UNSAFE_MEDIA_SEGMENT_RE.test(segment))) {
    throw new MediaLifecycleError('invalid_media', `Unsafe ${label}: ${path}`)
  }
  return path
}

export function readPositiveInt(value: unknown, label: string, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > max)
    throw new MediaLifecycleError('invalid_media', `${label} must be a positive integer <= ${max}`)
  return value
}

export function readNonNegativeInt(value: unknown, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)
    throw new MediaLifecycleError('invalid_input', `${label} must be a non-negative integer <= ${max}`)
  return value
}

export function readMember<const T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T))
    throw new MediaLifecycleError('invalid_input', `Invalid ${label}: ${String(value)}`)
  return value as T
}

const textEncoder = new TextEncoder()

export function boundedCanonicalJson(value: unknown): string {
  let budget = MEDIA_HARD_LIMITS.maxCanonicalBudget
  let bytes = 0
  function append(chunk: string): string {
    bytes += textEncoder.encode(chunk).byteLength
    if (bytes > MEDIA_HARD_LIMITS.maxCanonicalBytes)
      throw new MediaLifecycleError('invalid_input', 'Canonical JSON exceeded byte budget')
    return chunk
  }
  function encode(input: unknown, depth: number): string {
    if (--budget < 0 || depth > MEDIA_HARD_LIMITS.maxCanonicalDepth)
      throw new MediaLifecycleError('invalid_input', 'Canonical JSON exceeded complexity budget')
    if (input === null || typeof input === 'string' || typeof input === 'boolean' || (typeof input === 'number' && Number.isFinite(input)))
      return append(JSON.stringify(input))
    if (Array.isArray(input)) {
      const items = readPlainArray(input, 'canonical array', MEDIA_HARD_LIMITS.maxCatalogAssets)
      append('[]')
      const encoded: string[] = []
      for (let i = 0; i < items.length; i++) {
        if (i > 0)
          append(',')
        encoded.push(encode(items[i], depth + 1))
      }
      return `[${encoded.join(',')}]`
    }
    const record = readPlainRecord(input, 'canonical object')
    const keys = Object.keys(record).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
    append('{}')
    const entries: string[] = []
    for (let i = 0; i < keys.length; i++) {
      if (i > 0)
        append(',')
      const key = keys[i]!
      const encodedKey = append(JSON.stringify(key))
      append(':')
      entries.push(`${encodedKey}:${encode(record[key], depth + 1)}`)
    }
    return `{${entries.join(',')}}`
  }
  return encode(value, 0)
}

export const MUSIC_USAGE_KINDS = Object.freeze([
  'background',
  'theme',
  'opening',
  'ending',
  'insert',
] as const)

export function parseMediaCandidateEvidence(value: unknown): MediaCandidateEvidence {
  const source = readPlainRecord(value, 'MediaCandidateEvidence', [
    'verification',
    'origin',
    'jobId',
    'target',
    'sha256',
    'bytes',
    'mimeType',
    'mediaPath',
    'dimensions',
    'durationSec',
    'rights',
  ])
  const verification = readMember(source.verification, MEDIA_VERIFICATION_SOURCES, 'verification')
  const origin = readMember(source.origin, MEDIA_ORIGIN_KINDS, 'origin')
  if (origin === 'manual-import' && verification !== 'author-host')
    throw new MediaLifecycleError('invalid_media', 'manual-import evidence must use author-host verification')
  let jobId: string | undefined
  if (source.jobId !== undefined) {
    if (origin !== 'managed-job')
      throw new MediaLifecycleError('invalid_media', 'manual-import evidence cannot carry a jobId')
    jobId = readNonEmptyString(source.jobId, 'jobId')
  }
  else if (origin === 'managed-job' && verification === 'managed-receipt') {
    throw new MediaLifecycleError('invalid_media', 'managed-receipt evidence requires a jobId')
  }

  const sha256 = readNonEmptyString(source.sha256, 'sha256', 64)
  if (!SHA256_HEX_RE.test(sha256))
    throw new MediaLifecycleError('invalid_media', 'sha256 must be 64 lowercase hex characters')

  const rawTarget = readPlainRecord(source.target, 'evidence.target')
  const targetKind = readMember(rawTarget.kind, MEDIA_TARGET_KINDS, 'evidence.target.kind')
  const mediaPath = readSafeMediaPath(source.mediaPath, 'mediaPath')

  if (targetKind === 'image') {
    const allowedTarget = readPlainRecord(rawTarget, 'evidence.target', ['kind', 'assetId'])
    const assetId = readNonEmptyString(allowedTarget.assetId, 'evidence.target.assetId')
    const mimeType = readMember(source.mimeType, MEDIA_IMAGE_MIME_TYPES, 'mimeType')
    const bytes = readPositiveInt(source.bytes, 'bytes', MEDIA_HARD_LIMITS.maxImageBytes)
    if (source.durationSec !== undefined)
      throw new MediaLifecycleError('invalid_media', 'Image evidence must not carry durationSec')
    const rawDimensions = readPlainRecord(source.dimensions, 'dimensions', ['width', 'height'])
    const width = readPositiveInt(rawDimensions.width, 'dimensions.width', MEDIA_HARD_LIMITS.maxImageDimension)
    const height = readPositiveInt(rawDimensions.height, 'dimensions.height', MEDIA_HARD_LIMITS.maxImageDimension)
    if (width * height > MEDIA_HARD_LIMITS.maxImagePixels)
      throw new MediaLifecycleError('invalid_media', 'Image pixel count exceeds limit')
    const rights = source.rights === undefined ? undefined : parseMediaRights(source.rights)
    return deepFreezeMedia({
      verification,
      origin,
      ...(jobId ? { jobId } : {}),
      target: { kind: 'image', assetId },
      sha256,
      bytes,
      mimeType,
      mediaPath,
      dimensions: { width, height },
      ...(rights ? { rights } : {}),
    })
  }

  if (targetKind === 'music') {
    const allowedTarget = readPlainRecord(rawTarget, 'evidence.target', ['kind', 'assetId', 'usage'])
    const assetId = readNonEmptyString(allowedTarget.assetId, 'evidence.target.assetId')
    if (!AUDIO_ASSET_ID_RE.test(assetId))
      throw new MediaLifecycleError('invalid_media', 'Music assetId must use a prefixed UUIDv7 identifier')
    const usage = readMember(allowedTarget.usage, MUSIC_USAGE_KINDS, 'evidence.target.usage')
    const mimeType = readMember(source.mimeType, MEDIA_MUSIC_MIME_TYPES, 'mimeType')
    const bytes = readPositiveInt(source.bytes, 'bytes', MEDIA_HARD_LIMITS.maxMusicBytes)
    if (source.dimensions !== undefined)
      throw new MediaLifecycleError('invalid_media', 'Music evidence must not carry dimensions')
    if (source.durationSec !== undefined && (typeof source.durationSec !== 'number' || !Number.isFinite(source.durationSec) || source.durationSec <= 0 || source.durationSec > MEDIA_HARD_LIMITS.maxMusicDurationSec))
      throw new MediaLifecycleError('invalid_media', 'Music durationSec must be in (0, 600]')
    const rights = source.rights === undefined ? undefined : parseMediaRights(source.rights)
    return deepFreezeMedia({
      verification,
      origin,
      ...(jobId ? { jobId } : {}),
      target: { kind: 'music', assetId, usage },
      sha256,
      bytes,
      mimeType,
      mediaPath,
      ...(source.durationSec !== undefined ? { durationSec: source.durationSec } : {}),
      ...(rights ? { rights } : {}),
    })
  }

  const allowedTarget = readPlainRecord(rawTarget, 'evidence.target', ['kind', 'assetId', 'lineId', 'locale', 'takeId', 'phase'])
  const assetId = readNonEmptyString(allowedTarget.assetId, 'evidence.target.assetId')
  const lineId = readNonEmptyString(allowedTarget.lineId, 'evidence.target.lineId')
  const locale = readNonEmptyString(allowedTarget.locale, 'evidence.target.locale', MEDIA_HARD_LIMITS.maxLocaleLength)
  const takeId = readNonEmptyString(allowedTarget.takeId, 'evidence.target.takeId')
  const phase = readMember(allowedTarget.phase, ['registered', 'selected'] as const, 'evidence.target.phase')
  if (!AUDIO_LINE_ID_RE.test(lineId) || !AUDIO_TAKE_ID_RE.test(takeId) || !AUDIO_ASSET_ID_RE.test(assetId))
    throw new MediaLifecycleError('invalid_voice', 'Voice assetId, lineId, and takeId must use prefixed UUIDv7 identifiers')
  const mimeType = readMember(source.mimeType, MEDIA_VOICE_MIME_TYPES, 'mimeType')
  const bytes = readPositiveInt(source.bytes, 'bytes', MEDIA_HARD_LIMITS.maxVoiceBytes)
  if (source.dimensions !== undefined)
    throw new MediaLifecycleError('invalid_media', 'Voice evidence must not carry dimensions')
  if (typeof source.durationSec !== 'number' || !Number.isFinite(source.durationSec) || source.durationSec <= 0 || source.durationSec > MEDIA_HARD_LIMITS.maxVoiceDurationSec)
    throw new MediaLifecycleError('invalid_voice', 'Voice durationSec must be in (0, 120]')
  const rights = source.rights === undefined ? undefined : parseMediaRights(source.rights)
  return deepFreezeMedia({
    verification,
    origin,
    ...(jobId ? { jobId } : {}),
    target: { kind: 'voice', assetId, lineId, locale, takeId, phase },
    sha256,
    bytes,
    mimeType,
    mediaPath,
    durationSec: source.durationSec,
    ...(rights ? { rights } : {}),
  })
}

export function parseMediaRights(value: unknown): MediaRights {
  const source = readPlainRecord(value, 'rights', ['license', 'subject', 'consentRecord'])
  return deepFreezeMedia({
    license: readNonEmptyString(source.license, 'rights.license'),
    subject: readNonEmptyString(source.subject, 'rights.subject'),
    consentRecord: readSafeMediaPath(source.consentRecord, 'rights.consentRecord'),
  })
}
