import type { RuntimeAudioState } from './audio'
import type { JsonObject } from './json'
import type { RuntimeAddress, RuntimeEffect } from './program'
import type { RuntimeReadingState, StageFxPreset, TachiePosition } from './stage-types'

export const RUNTIME_SNAPSHOT_SCHEMA_VERSION = 4 as const

export type RuntimeStatus
  = | 'idle'
    | 'playing'
    | 'waiting-choice'
    | 'waiting-activity'
    | 'ended'
    | 'error'

export interface RuntimeTachieState {
  status: string
  position?: TachiePosition
  scale?: number
  mirror?: boolean
}

export interface RuntimeStageFxState {
  preset: StageFxPreset
  intensity?: number
  vignette?: number
}

export interface RuntimeStageCameraState {
  zoom: number
  panX?: number
  panY?: number
}

export interface RuntimeStageState {
  background: string
  audio: RuntimeAudioState
  cg: string
  tachies: Record<string, RuntimeTachieState>
  fx?: RuntimeStageFxState
  camera?: RuntimeStageCameraState
  reading?: RuntimeReadingState
}

export interface RuntimeErrorData {
  code: string
  message: string
}

export interface RuntimeChoiceRecord {
  node: RuntimeAddress
  choiceId: string
}

export interface RuntimePendingActivity {
  id: string
  type: string
  input: JsonObject
  node: RuntimeAddress
}

export interface RuntimeState {
  status: RuntimeStatus
  cursor: RuntimeAddress
  variables: JsonObject
  stage: RuntimeStageState
  choices: RuntimeChoiceRecord[]
  visited: string[]
  pendingActivity?: RuntimePendingActivity
  error?: RuntimeErrorData
}

export interface RuntimeUpdate {
  state: RuntimeState
  effects: RuntimeEffect[]
}

export interface RuntimeCheckpoint {
  id: string
  state: RuntimeState
  createdAt: number
}

/** In a compact snapshot a number denotes the length of a prefix of the current state's array. */
export interface RuntimeSnapshotCheckpoint extends Omit<RuntimeCheckpoint, 'state'> {
  state: Omit<RuntimeState, 'visited' | 'choices'> & {
    visited: string[] | number
    choices: RuntimeChoiceRecord[] | number
  }
}

/** A recorded stop before the current position. IDs distinguish visits to the same address. */
export interface RuntimeTimelineEntry {
  id: string
  cursor: RuntimeAddress
  status: RuntimeStatus
  /** Chapter entries and anchors crossed on the way into this stop. */
  routes: string[]
  canRewind: boolean
}

/** Omitted variables and stage inherit the corresponding block from the preceding stop. */
export interface RuntimeTimelineCheckpoint extends Omit<RuntimeCheckpoint, 'state'> {
  routes?: string[]
  state: Omit<RuntimeSnapshotCheckpoint['state'], 'variables' | 'stage'> & Partial<Pick<RuntimeState, 'variables' | 'stage'>>
}

interface RuntimeSnapshotBase {
  program: {
    id: string
    hash: string
  }
  state: RuntimeState
  createdAt: number
}

export type RuntimeSnapshot = RuntimeSnapshotBase & (
  | { schemaVersion: 2, checkpoints: RuntimeCheckpoint[] }
  | { schemaVersion: 3, checkpoints: RuntimeSnapshotCheckpoint[] }
  | { schemaVersion: typeof RUNTIME_SNAPSHOT_SCHEMA_VERSION, checkpoints: RuntimeTimelineCheckpoint[], routes?: string[] }
)
