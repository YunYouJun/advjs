export type { AudioAmbienceSlot, AudioTrackState, RuntimeAudioState } from '@advjs/runtime'

/** Pure JSON runtime audio contracts shared by all ADV.JS hosts. */
export type AudioBus = 'master' | 'music' | 'ambience' | 'voice' | 'sfx' | 'ui'

export interface AudioSfxRequest {
  assetId: string
  group?: string
  priority?: number
  gain?: number
}

export interface AudioVoiceRequest {
  assetId: string
  lineId?: string
  locale?: string
  gain?: number
}

export type AudioSyncReason = 'advance' | 'history' | 'restore' | 'locale' | 'skip'
