import type { TachiePosition } from '../ast'
import type { RuntimeAudioState } from '../audio/runtime'
import type { JsonObject } from './json'
import type { RuntimeAddress, RuntimeEffect } from './program'

export const RUNTIME_SNAPSHOT_SCHEMA_VERSION = 3 as const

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

export interface RuntimeStageState {
  background: string
  audio: RuntimeAudioState
  cg: string
  tachies: Record<string, RuntimeTachieState>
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

/** In a v3 snapshot a number denotes the length of a prefix of the current state's array. */
export interface RuntimeSnapshotCheckpoint extends Omit<RuntimeCheckpoint, 'state'> {
  state: Omit<RuntimeState, 'visited' | 'choices'> & {
    visited: string[] | number
    choices: RuntimeChoiceRecord[] | number
  }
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
  | { schemaVersion: typeof RUNTIME_SNAPSHOT_SCHEMA_VERSION, checkpoints: RuntimeSnapshotCheckpoint[] }
)
