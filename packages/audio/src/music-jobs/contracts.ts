import type {
  AdvMusicBrief,
  AdvMusicCandidate,
  AdvMusicGenerationDispatchResult,
  AdvMusicGenerationFormat,
  AdvMusicProviderQueryResult,
  AdvMusicUsage,
} from '@advjs/types'
import type { AudioGenerationCost } from '../jobs/contracts'

/** Trusted transports throw this only before any billed supplier call is sent. */
export class MusicGenerationNotDispatchedError extends Error {
  readonly code: string

  constructor(code = 'MUSIC_JOB_NOT_DISPATCHED') {
    super(code)
    this.name = 'MusicGenerationNotDispatchedError'
    this.code = code
  }
}

/** Thrown after dispatch when billing/result state cannot be safely determined. */
export class MusicProviderUncertainError extends Error {
  readonly code: string

  constructor(code = 'MUSIC_PROVIDER_RESULT_UNCERTAIN') {
    super(code)
    this.name = 'MusicProviderUncertainError'
    this.code = code
  }
}

export interface MusicGenerationBudget {
  maxTracks: number
  maxCost?: AudioGenerationCost
  /** Explicit author review decision when provider cost estimate is unavailable. */
  allowUnknownCost: boolean
}

export type MusicGenerationJobStatus = 'queued' | 'running' | 'unknown' | 'generated' | 'committed' | 'failed' | 'cancelled' | 'blocked'

/** Durable state deliberately excludes brief prose, lyrics, and credentials. */
export interface MusicGenerationJob {
  schemaVersion: 1
  id: string
  accountId: string
  projectId: string
  providerId: string
  model: string
  usage: AdvMusicUsage
  format: AdvMusicGenerationFormat
  createdAt: string
  updatedAt: string
  expiresAt: string
  retentionDays: number
  budget: MusicGenerationBudget
  inputFingerprint: string
  idempotencyKey: string
  briefHash: string
  estimatedCost: AudioGenerationCost | null
  /** Reserved before dispatch; uncertain results retain their reservation. */
  chargedCostMicros: number
  status: MusicGenerationJobStatus
  attempts: number
  cancelled: boolean
  remoteJobId?: string
  assetId?: string
  receiptId?: string
  sha256?: string
  errorCode?: string
}

export type StoredMusicCandidate = Omit<AdvMusicCandidate, 'inputFingerprint'>

export interface MusicGenerationReceipt {
  receiptId: string
  jobId: string
  providerId: string
  model: string
  interactionId?: string
  inputFingerprint: string
  assetId: string
  assetPath: string
  sha256: string
  bytes: number
  mimeType: string
  durationSeconds?: number
  sampleRate?: number
  estimatedCost: AudioGenerationCost | null
  createdAt: string
  /** Optional relative authenticated route on the service origin. */
  mediaUrl?: string
}

export interface MusicGenerationIdempotency {
  key: string
  accountId: string
  projectId: string
  inputFingerprint: string
  ownerJobId: string
  status: 'running' | 'unknown' | 'generated' | 'committed' | 'failed'
  createdAt: string
  updatedAt: string
  expiresAt: string
  remoteJobId?: string
  candidate?: StoredMusicCandidate
  receipt?: MusicGenerationReceipt
  errorCode?: string
}

export interface MusicGenerationStoreDocument {
  schemaVersion: 1
  jobs: Record<string, MusicGenerationJob>
  idempotency: Record<string, MusicGenerationIdempotency>
  receipts: Record<string, MusicGenerationReceipt>
}

export interface MusicGenerationStore {
  read: () => Promise<MusicGenerationStoreDocument>
  mutate: <T>(mutation: (document: MusicGenerationStoreDocument) => T) => Promise<T>
}

/** Ephemeral generation input; raw brief/lyrics stay out of durable job records. */
export interface MusicGenerationResolvedInput {
  providerId: string
  model: string
  usage: AdvMusicUsage
  format: AdvMusicGenerationFormat
  brief: AdvMusicBrief
  estimatedCost: AudioGenerationCost | null
  background?: boolean
}

export interface MusicGenerationCommitResult {
  assetId: string
  assetPath: string
  sha256: string
  bytes: number
  mimeType: string
  durationSeconds?: number
  sampleRate?: number
  receiptId: string
  mediaUrl?: string
}

export interface MusicGenerationRunnerOptions {
  store: MusicGenerationStore
  resolve: (job: MusicGenerationJob) => Promise<MusicGenerationResolvedInput>
  verifyInput?: (input: MusicGenerationResolvedInput, job: MusicGenerationJob) => Promise<void>
  execute: (input: MusicGenerationResolvedInput, context: { job: MusicGenerationJob, idempotencyKey: string, signal: AbortSignal }) => Promise<AdvMusicGenerationDispatchResult>
  query?: (job: MusicGenerationJob, remoteJobId: string, signal?: AbortSignal) => Promise<AdvMusicProviderQueryResult>
  cancelRemote?: (job: MusicGenerationJob, remoteJobId: string, signal?: AbortSignal) => Promise<{ cancelled: boolean }>
  commitCandidate: (job: MusicGenerationJob, candidate: AdvMusicCandidate, context: { input?: MusicGenerationResolvedInput, receiptId: string, createdAt: string }) => Promise<MusicGenerationCommitResult>
  now?: () => number
}
