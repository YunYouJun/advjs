import type { MusicGenerationStore, MusicGenerationStoreDocument } from './contracts'
import { musicUsages } from '@advjs/assets'
import { canonicalAudioJson } from '../fingerprint'
import { assertAudioId } from '../ids'
import { validateAudioGenerationCost } from '../jobs/planner'
import { validateMusicGenerationBudget } from './planner'

export function emptyMusicGenerationStore(): MusicGenerationStoreDocument {
  return { schemaVersion: 1, jobs: {}, idempotency: {}, receipts: {} }
}

const JOB_STATUSES = ['queued', 'running', 'unknown', 'generated', 'committed', 'failed', 'cancelled', 'blocked'] as const
const IDEMPOTENCY_STATUSES = ['running', 'unknown', 'generated', 'committed', 'failed'] as const
const ERROR_CODE_RE = /^[A-Z][A-Z0-9_]{0,79}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u

function assertRecord(raw: unknown, allowed: readonly string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !allowed.includes(key)))
    throw new Error('MUSIC_JOB_STORE_INVALID: Unsupported durable music job fields')
}

function assertDictionary(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype)
    throw new Error('MUSIC_JOB_STORE_INVALID: Durable music collections must be plain JSON records')
}

function assertDate(raw: unknown) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(raw) || !Number.isFinite(Date.parse(raw)) || new Date(raw).toISOString() !== raw)
    throw new Error('MUSIC_JOB_STORE_INVALID: Durable timestamps must use canonical UTC dates')
}

function assertSafePath(path: unknown) {
  if (typeof path !== 'string' || !path || /^(?:[a-z]+:|\/|\\)/iu.test(path) || path.includes('\\') || path.split('/').some(part => !part || ['.', '..', '.git', 'node_modules'].includes(part.toLowerCase())))
    throw new Error('MUSIC_JOB_STORE_INVALID: Media recovery coordinates must be bounded project paths')
}

function assertCost(raw: unknown) {
  assertRecord(raw, ['currency', 'amountMicros'])
  validateAudioGenerationCost(raw as { currency: string, amountMicros: number })
}

/** Reject prompt prose, credentials, and malformed records even on restored disk state. */
export function parseMusicGenerationStore(value: unknown): MusicGenerationStoreDocument {
  canonicalAudioJson(value)
  assertRecord(value, ['schemaVersion', 'jobs', 'idempotency', 'receipts'])
  const state = value as MusicGenerationStoreDocument
  if (state.schemaVersion !== 1 || !state.jobs || !state.idempotency || !state.receipts)
    throw new Error('MUSIC_JOB_STORE_INVALID: Expected music generation store schema v1')
  assertDictionary(state.jobs)
  assertDictionary(state.idempotency)
  assertDictionary(state.receipts)

  for (const [id, job] of Object.entries(state.jobs)) {
    assertRecord(job, [
      'schemaVersion',
      'id',
      'accountId',
      'projectId',
      'providerId',
      'model',
      'usage',
      'format',
      'createdAt',
      'updatedAt',
      'expiresAt',
      'retentionDays',
      'budget',
      'inputFingerprint',
      'idempotencyKey',
      'briefHash',
      'estimatedCost',
      'chargedCostMicros',
      'status',
      'attempts',
      'cancelled',
      'remoteJobId',
      'assetId',
      'receiptId',
      'sha256',
      'errorCode',
    ])
    assertAudioId(id, 'job')
    assertDate(job.createdAt)
    assertDate(job.updatedAt)
    assertDate(job.expiresAt)
    if (
      id !== job.id
      || job.schemaVersion !== 1
      || !Number.isInteger(job.retentionDays)
      || job.retentionDays < 30
      || job.retentionDays > 3650
      || Date.parse(job.expiresAt) - Date.parse(job.createdAt) < job.retentionDays * 86_400_000
      || typeof job.accountId !== 'string' || !job.accountId.trim()
      || typeof job.projectId !== 'string' || !job.projectId.trim()
      || typeof job.providerId !== 'string' || !job.providerId.trim()
      || typeof job.model !== 'string' || !job.model.trim()
      || !musicUsages.includes(job.usage)
      || (job.format !== 'mp3' && job.format !== 'wav')
      || !SHA256_RE.test(job.inputFingerprint)
      || !SHA256_RE.test(job.idempotencyKey)
      || !SHA256_RE.test(job.briefHash)
      || !JOB_STATUSES.includes(job.status)
      || !Number.isSafeInteger(job.attempts) || job.attempts < 0
      || !Number.isSafeInteger(job.chargedCostMicros) || job.chargedCostMicros < 0
      || typeof job.cancelled !== 'boolean'
    ) {
      throw new Error('MUSIC_JOB_STORE_INVALID: Invalid music job identity or state')
    }
    assertRecord(job.budget, ['maxTracks', 'maxCost', 'allowUnknownCost'])
    validateMusicGenerationBudget(job.budget)
    if (job.budget.maxCost !== undefined)
      assertCost(job.budget.maxCost)
    if (job.estimatedCost !== null)
      assertCost(job.estimatedCost)
    if (job.assetId !== undefined)
      assertAudioId(job.assetId, 'audio')
    if (job.sha256 !== undefined && !SHA256_RE.test(job.sha256))
      throw new Error('MUSIC_JOB_STORE_INVALID: Invalid master SHA-256')
    if (job.errorCode !== undefined && !ERROR_CODE_RE.test(job.errorCode))
      throw new Error('MUSIC_JOB_STORE_INVALID: Store only safe error codes, never provider logs')
    if (job.status === 'committed' && (!job.assetId || !job.receiptId || !job.sha256))
      throw new Error('MUSIC_JOB_STORE_INVALID: Committed music job requires assetId, receiptId, and sha256')
  }

  for (const [receiptId, receipt] of Object.entries(state.receipts)) {
    assertRecord(receipt, [
      'receiptId',
      'jobId',
      'providerId',
      'model',
      'interactionId',
      'inputFingerprint',
      'assetId',
      'assetPath',
      'sha256',
      'bytes',
      'mimeType',
      'durationSeconds',
      'sampleRate',
      'estimatedCost',
      'createdAt',
      'mediaUrl',
    ])
    if (receiptId !== receipt.receiptId || typeof receipt.receiptId !== 'string' || !receipt.receiptId.trim())
      throw new Error('MUSIC_JOB_STORE_INVALID: Invalid receipt ID')
    assertAudioId(receipt.jobId, 'job')
    assertAudioId(receipt.assetId, 'audio')
    assertSafePath(receipt.assetPath)
    assertDate(receipt.createdAt)
    if (
      !SHA256_RE.test(receipt.inputFingerprint)
      || !SHA256_RE.test(receipt.sha256)
      || !Number.isSafeInteger(receipt.bytes) || receipt.bytes <= 0
      || typeof receipt.mimeType !== 'string' || !/^audio\/[\w.+-]+$/u.test(receipt.mimeType)
      || (receipt.durationSeconds !== undefined && (!Number.isFinite(receipt.durationSeconds) || receipt.durationSeconds <= 0))
      || (receipt.sampleRate !== undefined && (!Number.isInteger(receipt.sampleRate) || receipt.sampleRate <= 0))
    ) {
      throw new Error('MUSIC_JOB_STORE_INVALID: Invalid music receipt metadata')
    }
    if (receipt.estimatedCost !== null)
      assertCost(receipt.estimatedCost)
  }

  for (const [key, item] of Object.entries(state.idempotency)) {
    assertRecord(item, [
      'key',
      'accountId',
      'projectId',
      'inputFingerprint',
      'ownerJobId',
      'status',
      'createdAt',
      'updatedAt',
      'expiresAt',
      'remoteJobId',
      'candidate',
      'receipt',
      'errorCode',
    ])
    assertDate(item.createdAt)
    assertDate(item.updatedAt)
    assertDate(item.expiresAt)
    assertAudioId(item.ownerJobId, 'job')
    if (
      key !== item.key
      || !SHA256_RE.test(key)
      || !SHA256_RE.test(item.inputFingerprint)
      || typeof item.accountId !== 'string' || !item.accountId.trim()
      || typeof item.projectId !== 'string' || !item.projectId.trim()
      || !IDEMPOTENCY_STATUSES.includes(item.status)
    ) {
      throw new Error('MUSIC_JOB_STORE_INVALID: Invalid music idempotency record')
    }
    if (item.candidate) {
      assertRecord(item.candidate, ['id', 'providerId', 'model', 'format', 'mimeType', 'path', 'sha256', 'bytes', 'durationSeconds', 'sampleRate', 'interactionId'])
      assertSafePath(item.candidate.path)
      if (!SHA256_RE.test(item.candidate.sha256) || !Number.isSafeInteger(item.candidate.bytes) || item.candidate.bytes <= 0 || !/^audio\/[\w.+-]+$/u.test(item.candidate.mimeType))
        throw new Error('MUSIC_JOB_STORE_INVALID: Invalid music candidate metadata')
    }
    if (item.errorCode !== undefined && !ERROR_CODE_RE.test(item.errorCode))
      throw new Error('MUSIC_JOB_STORE_INVALID: Store only safe error codes')
  }

  return state
}

export function pruneMusicGenerationStore(document: MusicGenerationStoreDocument, now = Date.now()): MusicGenerationStoreDocument {
  const activeIdempotency = new Set<string>()
  const jobs: MusicGenerationStoreDocument['jobs'] = {}
  for (const [id, job] of Object.entries(document.jobs)) {
    const expired = Date.parse(job.expiresAt) <= now
    const unsettled = ['queued', 'running', 'unknown', 'generated'].includes(job.status)
    if (!expired || unsettled) {
      jobs[id] = job
      activeIdempotency.add(job.idempotencyKey)
    }
  }
  const idempotency: MusicGenerationStoreDocument['idempotency'] = {}
  for (const [key, item] of Object.entries(document.idempotency)) {
    const expired = Date.parse(item.expiresAt) <= now
    const unsettled = ['running', 'unknown', 'generated'].includes(item.status)
    if (!expired || unsettled || activeIdempotency.has(key))
      idempotency[key] = item
  }
  const activeReceipts = new Set(Object.values(jobs).map(job => job.receiptId).filter((id): id is string => Boolean(id)))
  const receipts: MusicGenerationStoreDocument['receipts'] = {}
  for (const [id, receipt] of Object.entries(document.receipts)) {
    if (activeReceipts.has(id))
      receipts[id] = receipt
  }
  return { schemaVersion: 1, jobs, idempotency, receipts }
}

export function createMemoryMusicGenerationStore(initial?: MusicGenerationStoreDocument): MusicGenerationStore {
  let document = parseMusicGenerationStore(initial ? JSON.parse(JSON.stringify(initial)) : emptyMusicGenerationStore())
  let chain = Promise.resolve()
  return {
    async read() {
      return JSON.parse(JSON.stringify(document)) as MusicGenerationStoreDocument
    },
    async mutate<T>(mutation: (draft: MusicGenerationStoreDocument) => T): Promise<T> {
      let result!: T
      const next = chain.then(() => {
        const draft = JSON.parse(JSON.stringify(document)) as MusicGenerationStoreDocument
        result = mutation(draft)
        document = parseMusicGenerationStore(draft)
      })
      chain = next.catch(() => {})
      await next
      return result
    },
  }
}
