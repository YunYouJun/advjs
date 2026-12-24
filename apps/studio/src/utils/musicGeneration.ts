import type { MusicGenerationJob, MusicGenerationReceipt } from '@advjs/audio'
import type { InjectionKey } from 'vue'
import type {
  EditorMusicJobAction,
  EditorMusicJobsPlanInput,
  EditorMusicJobsReviewedPlan,
  EditorMusicJobsSnapshot,
} from '../../../../packages/advjs/shared/editor-audio'
import type {
  HostedMusicJobsSnapshot,
  HostedMusicReceipts,
} from '../../../../packages/advjs/shared/hosted-audio'
import type { ManagedVoiceHttpOptions } from './managedVoiceHttp'
import { createManagedVoiceHttp } from './managedVoiceHttp'

export interface StudioMusicGenerationTransport {
  read: (signal?: AbortSignal) => Promise<EditorMusicJobsSnapshot>
  plan: (input: EditorMusicJobsPlanInput, signal?: AbortSignal) => Promise<EditorMusicJobsReviewedPlan>
  enqueue: (input: { planId: string, planHash: string }, signal?: AbortSignal) => Promise<MusicGenerationJob>
  command: (input: { jobId: string, action: EditorMusicJobAction }, signal?: AbortSignal) => Promise<MusicGenerationJob>
  receipts: (jobId: string, signal?: AbortSignal) => Promise<{ job: MusicGenerationJob, receipts: MusicGenerationReceipt[] }>
  downloadMedia: (receipt: MusicGenerationReceipt, signal?: AbortSignal) => Promise<ArrayBuffer>
}

export const studioMusicGenerationTransportKey: InjectionKey<StudioMusicGenerationTransport> = Symbol('studio-music-generation-transport')

/** Create a hosted Studio music generation transport backed by `/v1/audio/projects/:id/music-jobs*`. */
export function createHostedMusicGenerationTransport(options: ManagedVoiceHttpOptions): StudioMusicGenerationTransport {
  const http = createManagedVoiceHttp(options)

  return {
    async read(signal) {
      const value = await http.json<HostedMusicJobsSnapshot>('/music-jobs', 'GET', undefined, signal)
      if (value.accountId !== options.accountId || value.projectId !== options.projectId || !Array.isArray(value.providers) || !Array.isArray(value.jobs))
        throw new Error('MUSIC_JOB_SCOPE_MISMATCH')
      return value
    },
    async plan(input, signal) {
      return await http.json<EditorMusicJobsReviewedPlan>('/music-jobs/plan', 'POST', input, signal)
    },
    async enqueue(input, signal) {
      return await http.json<MusicGenerationJob>('/music-jobs/enqueue', 'POST', input, signal)
    },
    async command(input, signal) {
      return await http.json<MusicGenerationJob>('/music-jobs/command', 'POST', input, signal)
    },
    async receipts(jobId, signal) {
      return await http.json<HostedMusicReceipts>(`/music-jobs/${encodeURIComponent(jobId)}/receipts`, 'GET', undefined, signal)
    },
    async downloadMedia(receipt, signal) {
      if (!receipt.mediaUrl)
        throw new Error('MUSIC_RECEIPT_MEDIA_UNAVAILABLE')
      return await http.media(receipt.mediaUrl, receipt.bytes, signal)
    },
  }
}
