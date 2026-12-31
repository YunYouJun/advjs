import type { JsonObject, RuntimeAddress, RuntimeNode, RuntimeProgram, RuntimeState } from './types'
import { cloneJsonData } from './json'

/**
 * A long route is mostly a flat array of immutable address strings. Do not
 * serialize every string on every step. Keep plugin and legacy data isolated
 * even when a host supplied values outside the typed contract.
 */
export function cloneRuntimeState(state: RuntimeState): RuntimeState {
  const { visited } = state
  if (visited.length < 64 || !visited.every(value => typeof value === 'string'))
    return structuredClone(state)
  const copy = structuredClone({ ...state, visited: [] as string[] })
  copy.visited = visited.slice()
  return copy
}

export function runtimeAddressKey(address: RuntimeAddress): string {
  return `${address.chapterId}#${address.nodeId}`
}

export function getRuntimeNode(program: RuntimeProgram, address: RuntimeAddress): RuntimeNode | undefined {
  return program.chapters[address.chapterId]?.nodes[address.nodeId]
}

export function createInitialRuntimeState(program: RuntimeProgram, variables: JsonObject = {}): RuntimeState {
  return {
    status: 'idle',
    cursor: structuredClone(program.entry),
    variables: cloneJsonData(variables),
    stage: {
      background: '',
      audio: { bgm: null, ambience: {} },
      cg: '',
      tachies: {},
    },
    choices: [],
    visited: [],
  }
}
