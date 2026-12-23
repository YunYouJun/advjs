import type {
  RuntimeCheckpoint,
  RuntimeProgram,
  RuntimeSnapshot,
  RuntimeSnapshotCheckpoint,
  RuntimeState,
} from '@advjs/types'
import { RUNTIME_SNAPSHOT_SCHEMA_VERSION } from '@advjs/types'
import { isHistoryValue } from './history'
import { getRuntimeNode } from './state'

export class RuntimeSnapshotError extends Error {
  constructor(
    public readonly code: 'ADV_RUNTIME_INVALID_SNAPSHOT' | 'ADV_RUNTIME_SNAPSHOT_MISMATCH',
    message: string,
  ) {
    super(`${code}: ${message}`)
    this.name = 'RuntimeSnapshotError'
  }
}

function invalid(message: string): never {
  throw new RuntimeSnapshotError('ADV_RUNTIME_INVALID_SNAPSHOT', message)
}

function mismatch(message: string): never {
  throw new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertJsonData(value: unknown, path: string, ancestors: Set<object>): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      invalid(`${path} must contain a finite number`)
    return
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value))
      invalid(`${path} must not contain a cycle`)
    ancestors.add(value)
    value.forEach((child, index) => assertJsonData(child, `${path}[${index}]`, ancestors))
    ancestors.delete(value)
    return
  }
  if (!isRecord(value))
    invalid(`${path} must contain JSON data only`)
  if (ancestors.has(value))
    invalid(`${path} must not contain a cycle`)
  ancestors.add(value)
  for (const [key, child] of Object.entries(value))
    assertJsonData(child, `${path}.${key}`, ancestors)
  ancestors.delete(value)
}

function assertRuntimeState(value: unknown, program: RuntimeProgram, path: string, history?: RuntimeState): void {
  if (!isRecord(value))
    invalid(`${path} must be an object`)

  const statuses = new Set(['idle', 'playing', 'waiting-choice', 'waiting-activity', 'ended', 'error'])
  if (typeof value.status !== 'string' || !statuses.has(value.status))
    invalid(`${path}.status is invalid`)
  if (!isRecord(value.cursor)
    || typeof value.cursor.chapterId !== 'string'
    || typeof value.cursor.nodeId !== 'string') {
    invalid(`${path}.cursor is invalid`)
  }
  if (!getRuntimeNode(program, {
    chapterId: value.cursor.chapterId,
    nodeId: value.cursor.nodeId,
  })) {
    invalid(`${path}.cursor references unknown node ${value.cursor.chapterId}#${value.cursor.nodeId}`)
  }
  if (!isRecord(value.variables))
    invalid(`${path}.variables must be an object`)
  if (!isRecord(value.stage)
    || typeof value.stage.background !== 'string'
    || Object.hasOwn(value.stage, 'bgm')
    || !isRecord(value.stage.audio)
    || typeof value.stage.cg !== 'string'
    || !isRecord(value.stage.tachies)) {
    invalid(`${path}.stage is invalid`)
  }
  const audio = value.stage.audio
  if (Object.keys(audio).some(key => !['bgm', 'ambience'].includes(key)) || !isRecord(audio.ambience))
    invalid(`${path}.stage.audio must contain persistent BGM and ambience only`)
  const track = (entry: unknown, trackPath: string): void => {
    if (!isRecord(entry) || typeof entry.assetId !== 'string' || !/^\w[\w./-]*$/u.test(entry.assetId)
      || entry.assetId.split('/').some(segment => !segment || segment === '.' || segment === '..')
      || Object.keys(entry).some(key => !['assetId', 'gain', 'loop', 'fadeInMs', 'fadeOutMs'].includes(key))) {
      invalid(`${trackPath} must be a canonical audio track`)
    }
    if (entry.loop !== undefined && typeof entry.loop !== 'boolean')
      invalid(`${trackPath}.loop must be a boolean`)
    if (entry.gain !== undefined && (typeof entry.gain !== 'number' || entry.gain < 0 || entry.gain > 1))
      invalid(`${trackPath}.gain must be between 0 and 1`)
    for (const key of ['fadeInMs', 'fadeOutMs']) {
      const timing = entry[key]
      if (timing !== undefined && (typeof timing !== 'number' || timing < 0 || timing > 60_000))
        invalid(`${trackPath}.${key} must be milliseconds between 0 and 60000`)
    }
  }
  if (audio.bgm !== null)
    track(audio.bgm, `${path}.stage.audio.bgm`)
  for (const [slot, entry] of Object.entries(audio.ambience)) {
    if (!['bed', 'weather', 'crowd', 'detail'].includes(slot))
      invalid(`${path}.stage.audio.ambience has an unknown slot: ${slot}`)
    track(entry, `${path}.stage.audio.ambience.${slot}`)
  }
  for (const key of ['visited', 'choices'] as const) {
    if (!isHistoryValue(value[key], history?.[key]))
      invalid(`${path}.${key} history is invalid`)
  }
  if (value.pendingActivity !== undefined) {
    if (!isRecord(value.pendingActivity)
      || typeof value.pendingActivity.id !== 'string'
      || typeof value.pendingActivity.type !== 'string'
      || !isRecord(value.pendingActivity.input)
      || !isRecord(value.pendingActivity.node)
      || typeof value.pendingActivity.node.chapterId !== 'string'
      || typeof value.pendingActivity.node.nodeId !== 'string') {
      invalid(`${path}.pendingActivity is invalid`)
    }
    if (!getRuntimeNode(program, {
      chapterId: value.pendingActivity.node.chapterId,
      nodeId: value.pendingActivity.node.nodeId,
    })) {
      invalid(`${path}.pendingActivity references an unknown node`)
    }
  }
}

function compareKeys(left: string, right: string): number {
  if (left < right)
    return -1
  if (left > right)
    return 1
  return 0
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(canonicalJson)
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => compareKeys(left, right))
        .map(([key, child]) => [key, canonicalJson(child)]),
    )
  }
  return value
}

export function runtimeStatesEqual(left: RuntimeState, right: RuntimeState): boolean {
  return JSON.stringify(canonicalJson(left)) === JSON.stringify(canonicalJson(right))
}

export function validateRuntimeSnapshot(snapshot: unknown, program: RuntimeProgram): RuntimeSnapshot {
  assertJsonData(snapshot, 'snapshot', new Set())
  if (!isRecord(snapshot))
    invalid('snapshot must be an object')
  if (snapshot.schemaVersion !== 2 && snapshot.schemaVersion !== RUNTIME_SNAPSHOT_SCHEMA_VERSION)
    invalid(`unsupported schema version: ${String(snapshot.schemaVersion)}`)
  if (!isRecord(snapshot.program)
    || typeof snapshot.program.id !== 'string'
    || typeof snapshot.program.hash !== 'string') {
    invalid('snapshot.program is invalid')
  }
  if (snapshot.program.id !== program.id)
    mismatch(`program id ${snapshot.program.id} does not match ${program.id}`)
  if (snapshot.program.hash !== program.hash)
    mismatch(`program hash ${snapshot.program.hash} does not match ${program.hash}`)
  if (!Number.isFinite(snapshot.createdAt))
    invalid('snapshot.createdAt must be finite')

  assertRuntimeState(snapshot.state, program, 'snapshot.state')
  const history = snapshot.schemaVersion === 2 ? undefined : snapshot.state as RuntimeState
  if (!Array.isArray(snapshot.checkpoints))
    invalid('snapshot.checkpoints must be an array')
  snapshot.checkpoints.forEach((checkpoint, index) => {
    if (!isRecord(checkpoint)
      || typeof checkpoint.id !== 'string'
      || !Number.isFinite(checkpoint.createdAt)) {
      invalid(`snapshot.checkpoints[${index}] is invalid`)
    }
    assertRuntimeState(checkpoint.state, program, `snapshot.checkpoints[${index}].state`, history)
  })

  return structuredClone(snapshot) as unknown as RuntimeSnapshot
}

// A restored or plugin-modified checkpoint need not be on the current branch.
// Only replace exact prefixes. Divergent histories stay self-contained.
function compactCheckpoint(checkpoint: RuntimeCheckpoint, current: RuntimeState): RuntimeSnapshotCheckpoint {
  const { visited, choices } = checkpoint.state
  const sharedVisits = visited.length <= current.visited.length
    && visited.every((address, index) => address === current.visited[index])
  const sharedChoices = choices.length <= current.choices.length
    && choices.every((choice, index) => JSON.stringify(choice) === JSON.stringify(current.choices[index]))
  return {
    ...checkpoint,
    state: {
      ...checkpoint.state,
      visited: sharedVisits ? visited.length : visited,
      choices: sharedChoices ? choices.length : choices,
    },
  }
}

/** Called only after validation and cloning, before installing the restored timeline. */
export function restoreCheckpoints(snapshot: RuntimeSnapshot): RuntimeCheckpoint[] {
  if (snapshot.schemaVersion === 2)
    return snapshot.checkpoints
  return snapshot.checkpoints.map((checkpoint) => {
    const { visited, choices } = checkpoint.state
    return {
      ...checkpoint,
      state: {
        ...checkpoint.state,
        visited: typeof visited === 'number' ? snapshot.state.visited.slice(0, visited) : visited,
        choices: typeof choices === 'number' ? snapshot.state.choices.slice(0, choices) : choices,
      },
    }
  })
}

export function createRuntimeSnapshot(
  program: RuntimeProgram,
  state: RuntimeState,
  checkpoints: RuntimeCheckpoint[],
  createdAt: number,
): RuntimeSnapshot {
  const snapshot: RuntimeSnapshot = {
    schemaVersion: RUNTIME_SNAPSHOT_SCHEMA_VERSION,
    program: { id: program.id, hash: program.hash },
    state,
    checkpoints: checkpoints.map(checkpoint => compactCheckpoint(checkpoint, state)),
    createdAt,
  }
  return validateRuntimeSnapshot(snapshot, program)
}
