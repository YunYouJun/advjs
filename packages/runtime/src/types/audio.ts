/** Pure JSON runtime audio state contracts shared by all ADV.JS hosts. */
export type AudioAmbienceSlot = 'bed' | 'weather' | 'crowd' | 'detail'

export interface AudioTrackState {
  assetId: string
  gain?: number
  loop?: boolean
  fadeInMs?: number
  fadeOutMs?: number
}

export interface RuntimeAudioState {
  bgm: AudioTrackState | null
  ambience: Partial<Record<AudioAmbienceSlot, AudioTrackState>>
}
