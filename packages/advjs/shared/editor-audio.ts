import type {
  MusicGenerationBudget,
  MusicGenerationJob,
  MusicGenerationReceipt,
  VoiceGenerationBudget,
  VoiceGenerationJob,
  VoiceGenerationSelectionMode,
} from '@advjs/audio'
import type {
  AdvMusicBrief,
  AdvMusicGenerationFormat,
  AdvMusicModelCapability,
  AdvMusicUsage,
} from '@advjs/types'

export const EDITOR_VOICE_JOB_MAX_LINES = 5000
export const EDITOR_VOICE_JOB_BATCH_SIZE = 200

/** Finite authenticated authoring commands; native coordinates stay in the host. */
export interface EditorVoiceJobsSnapshot {
  configured: boolean
  unavailableCode?: string
  defaultPreset?: string
  maxLines?: number
  batchSize?: number
  /** Local host promises, including intervals before task status is updated. */
  activeJobIds?: string[]
  providers: Array<{ id: string, backend: 'local' | 'cloud', models: string[], default: boolean }>
  jobs: VoiceGenerationJob[]
}

export interface EditorVoiceJobsPlanInput {
  lineIds: string[]
  locale: string
  providerId: string
  chapterId?: string
  mode?: VoiceGenerationSelectionMode
  budget: VoiceGenerationBudget
}

export interface EditorVoiceJobsReviewedPlan {
  plan: VoiceGenerationJob
  planHash: string
  snapshotRevision: string
  selection?: { mode: VoiceGenerationSelectionMode, requestedLines: number, skippedLines: number }
}

export type EditorVoiceJobAction = 'run' | 'cancel' | 'resume' | 'retry'

export interface EditorVoiceJobsPort {
  read: (signal?: AbortSignal) => Promise<EditorVoiceJobsSnapshot>
  plan: (input: EditorVoiceJobsPlanInput, signal?: AbortSignal) => Promise<EditorVoiceJobsReviewedPlan>
  enqueue: (input: { planId: string, planHash: string }, signal?: AbortSignal) => Promise<VoiceGenerationJob>
  command: (input: { jobId: string, action: EditorVoiceJobAction, taskIds?: string[] }, signal?: AbortSignal) => Promise<VoiceGenerationJob>
}

export interface EditorMusicProviderSummary {
  id: string
  label: string
  backend: 'local' | 'cloud'
  query: boolean
  cancel: boolean
  default: boolean
  models: readonly AdvMusicModelCapability[]
}

export interface EditorMusicJobsSnapshot {
  configured: boolean
  unavailableCode?: string
  defaultProvider?: string
  defaultModel?: string
  activeJobIds?: string[]
  providers: EditorMusicProviderSummary[]
  jobs: MusicGenerationJob[]
  receipts: MusicGenerationReceipt[]
}

export interface EditorMusicJobsPlanInput {
  providerId: string
  model: string
  usage: AdvMusicUsage
  format: AdvMusicGenerationFormat
  brief: AdvMusicBrief
  rights?: {
    license: string
    credit?: string
    permissionNote?: string
  }
  budget: MusicGenerationBudget
  title?: string
  background?: boolean
}

export interface EditorMusicJobsReviewedPlan {
  plan: MusicGenerationJob
  planHash: string
  snapshotRevision: string
  cacheHit: boolean
  existingAssetId?: string
  existingReceiptId?: string
}

export type EditorMusicJobAction = 'run' | 'cancel' | 'resume' | 'poll'

export interface EditorMusicJobsPort {
  read: (signal?: AbortSignal) => Promise<EditorMusicJobsSnapshot>
  plan: (input: EditorMusicJobsPlanInput, signal?: AbortSignal) => Promise<EditorMusicJobsReviewedPlan>
  enqueue: (input: { planId: string, planHash: string }, signal?: AbortSignal) => Promise<MusicGenerationJob>
  command: (input: { jobId: string, action: EditorMusicJobAction }, signal?: AbortSignal) => Promise<MusicGenerationJob>
}
