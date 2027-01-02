import type { Frame } from './checkpoints'
import type {
  RuntimeCheckpoint,
  RuntimeProgram,
  RuntimeSnapshot,
  RuntimeState,
} from './types'
import { encodeFrames, frameFor } from './checkpoints'
import { isHistoryValue, isRouteList, TIMELINE_INTERVAL } from './history'
import { STAGE_FX_PRESETS } from './stage-validation'
import { getRuntimeNode } from './state'
import {
  MAX_READING_ENTRIES,
  MAX_READING_TITLE_LENGTH,
  READING_ALIGNS,
  READING_CHOICE_STYLES,
  READING_SURFACE_PRESETS,
  RUNTIME_SNAPSHOT_SCHEMA_VERSION,
} from './types'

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

const statuses = new Set(['idle', 'playing', 'waiting-choice', 'waiting-activity', 'ended', 'error'])
const stageFxPresets = new Set<string>(STAGE_FX_PRESETS)
const readingSurfaces = new Set<string>(READING_SURFACE_PRESETS)
const readingAligns = new Set<string>(READING_ALIGNS)
const readingChoiceStyles = new Set<string>(READING_CHOICE_STYLES)
const readingKeys = new Set(['mode', 'surface', 'title', 'align', 'choiceStyle', 'echoChoice', 'entries'])
const readableNodeKinds = new Set(['dialog', 'text', 'narration'])

function resolveOwnedNode(program: RuntimeProgram, address: string) {
  const hash = address.indexOf('#')
  if (hash <= 0 || hash === address.length - 1 || address.includes('#', hash + 1))
    return undefined
  const chapterId = address.slice(0, hash)
  const nodeId = address.slice(hash + 1)
  if (!Object.hasOwn(program.chapters, chapterId))
    return undefined
  const chapter = program.chapters[chapterId]
  if (!chapter || !Object.hasOwn(chapter.nodes, nodeId))
    return undefined
  return chapter.nodes[nodeId]
}

function assertReadingState(reading: unknown, program: RuntimeProgram, path: string): void {
  if (!isRecord(reading))
    invalid(`${path}.stage.reading must be an object`)
  if (Object.keys(reading).some(key => !readingKeys.has(key)))
    invalid(`${path}.stage.reading contains unsupported fields`)
  if (reading.mode !== 'nvl')
    invalid(`${path}.stage.reading.mode must be "nvl"`)
  if (reading.surface !== undefined && (typeof reading.surface !== 'string' || !readingSurfaces.has(reading.surface)))
    invalid(`${path}.stage.reading.surface is invalid`)
  if (reading.title !== undefined && (typeof reading.title !== 'string' || reading.title.length > MAX_READING_TITLE_LENGTH))
    invalid(`${path}.stage.reading.title is invalid`)
  if (reading.align !== undefined && (typeof reading.align !== 'string' || !readingAligns.has(reading.align)))
    invalid(`${path}.stage.reading.align is invalid`)
  if (reading.choiceStyle !== undefined && (typeof reading.choiceStyle !== 'string' || !readingChoiceStyles.has(reading.choiceStyle)))
    invalid(`${path}.stage.reading.choiceStyle is invalid`)
  if (reading.echoChoice !== undefined && typeof reading.echoChoice !== 'boolean')
    invalid(`${path}.stage.reading.echoChoice must be a boolean`)
  if (!Array.isArray(reading.entries) || reading.entries.length > MAX_READING_ENTRIES)
    invalid(`${path}.stage.reading.entries must be an array of at most ${MAX_READING_ENTRIES} items`)
  reading.entries.forEach((entry, index) => {
    const entryPath = `${path}.stage.reading.entries[${index}]`
    if (!isRecord(entry) || typeof entry.kind !== 'string')
      invalid(`${entryPath} is invalid`)
    if (entry.kind === 'divider') {
      if (Object.keys(entry).length !== 1)
        invalid(`${entryPath} divider must not contain extra fields`)
      return
    }
    if (entry.kind === 'node') {
      if (Object.keys(entry).some(key => key !== 'kind' && key !== 'address') || typeof entry.address !== 'string')
        invalid(`${entryPath} node entry is invalid`)
      const target = resolveOwnedNode(program, entry.address)
      if (!target || !readableNodeKinds.has(target.kind) || typeof target.data?.text !== 'string')
        invalid(`${entryPath} references non-readable or unknown node ${entry.address}`)
      return
    }
    if (entry.kind === 'choice') {
      if (Object.keys(entry).some(key => key !== 'kind' && key !== 'address' && key !== 'choiceId')
        || typeof entry.address !== 'string' || typeof entry.choiceId !== 'string') {
        invalid(`${entryPath} choice entry is invalid`)
      }
      const target = resolveOwnedNode(program, entry.address)
      const options = target?.kind === 'choices' && Array.isArray(target.data?.options)
        ? target.data.options
        : undefined
      if (!options || !options.some(option => isRecord(option) && option.id === entry.choiceId))
        invalid(`${entryPath} references unknown choice ${entry.choiceId} at ${entry.address}`)
      return
    }
    invalid(`${entryPath}.kind is invalid: ${entry.kind}`)
  })
}

function assertRuntimeState(value: unknown, program: RuntimeProgram, path: string, history?: RuntimeState, delta = false): void {
  if (!isRecord(value))
    invalid(`${path} must be an object`)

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
  if ((!delta || value.variables !== undefined) && !isRecord(value.variables))
    invalid(`${path}.variables must be an object`)
  if (!delta || value.stage !== undefined)
    assertStage(value.stage, program, path)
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

function assertStage(stage: unknown, program: RuntimeProgram, path: string): void {
  if (!isRecord(stage)
    || typeof stage.background !== 'string'
    || Object.hasOwn(stage, 'bgm')
    || !isRecord(stage.audio)
    || typeof stage.cg !== 'string'
    || !isRecord(stage.tachies)) {
    invalid(`${path}.stage is invalid`)
  }
  const audio = stage.audio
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
  if (stage.fx !== undefined) {
    if (!isRecord(stage.fx)
      || Object.keys(stage.fx).some(key => !['preset', 'intensity', 'vignette'].includes(key))
      || typeof stage.fx.preset !== 'string'
      || !stageFxPresets.has(stage.fx.preset)) {
      invalid(`${path}.stage.fx is invalid`)
    }
    if (stage.fx.intensity !== undefined && (typeof stage.fx.intensity !== 'number' || !Number.isFinite(stage.fx.intensity) || stage.fx.intensity < 0 || stage.fx.intensity > 1))
      invalid(`${path}.stage.fx.intensity must be between 0 and 1`)
    if (stage.fx.vignette !== undefined && (typeof stage.fx.vignette !== 'number' || !Number.isFinite(stage.fx.vignette) || stage.fx.vignette < 0 || stage.fx.vignette > 1))
      invalid(`${path}.stage.fx.vignette must be between 0 and 1`)
  }
  if (stage.camera !== undefined) {
    if (!isRecord(stage.camera)
      || Object.keys(stage.camera).some(key => !['zoom', 'panX', 'panY'].includes(key))
      || typeof stage.camera.zoom !== 'number'
      || !Number.isFinite(stage.camera.zoom)
      || stage.camera.zoom < 0.5
      || stage.camera.zoom > 3) {
      invalid(`${path}.stage.camera is invalid`)
    }
    if (stage.camera.panX !== undefined && (typeof stage.camera.panX !== 'number' || !Number.isFinite(stage.camera.panX) || stage.camera.panX < -50 || stage.camera.panX > 50))
      invalid(`${path}.stage.camera.panX must be between -50 and 50`)
    if (stage.camera.panY !== undefined && (typeof stage.camera.panY !== 'number' || !Number.isFinite(stage.camera.panY) || stage.camera.panY < -50 || stage.camera.panY > 50))
      invalid(`${path}.stage.camera.panY must be between -50 and 50`)
  }
  if (stage.reading !== undefined)
    assertReadingState(stage.reading, program, path)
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
  if (snapshot.schemaVersion !== 2 && snapshot.schemaVersion !== 3 && snapshot.schemaVersion !== RUNTIME_SNAPSHOT_SCHEMA_VERSION)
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
  const ids = new Set<string>()
  const delta = snapshot.schemaVersion === RUNTIME_SNAPSHOT_SCHEMA_VERSION
  if (delta && !isRouteList(snapshot.routes))
    invalid('snapshot.routes is invalid')
  let previousStage: unknown
  snapshot.checkpoints.forEach((checkpoint, index) => {
    if (!isRecord(checkpoint)
      || typeof checkpoint.id !== 'string'
      || !Number.isFinite(checkpoint.createdAt)) {
      invalid(`snapshot.checkpoints[${index}] is invalid`)
    }
    const state = checkpoint.state
    if (delta) {
      if (!checkpoint.id || ids.has(checkpoint.id) || !isRecord(state) || !isRouteList(checkpoint.routes))
        invalid(`snapshot.checkpoints[${index}] is invalid`)
      ids.add(checkpoint.id)
    }
    const isDeltaFrame = delta && index % TIMELINE_INTERVAL !== 0
    assertRuntimeState(state, program, `snapshot.checkpoints[${index}].state`, history, isDeltaFrame)
    if (isRecord(state)) {
      if (state.stage !== undefined)
        previousStage = state.stage
      else if (isDeltaFrame && previousStage === undefined)
        invalid(`snapshot.checkpoints[${index}].state.stage has no preceding frame to inherit from`)
      else if (isDeltaFrame)
        assertStage(previousStage, program, `snapshot.checkpoints[${index}].state`)
    }
  })

  return structuredClone(snapshot) as unknown as RuntimeSnapshot
}

export function snapshotFromFrames(
  program: RuntimeProgram,
  state: RuntimeState,
  frames: Frame[],
  createdAt: number,
  routes: string[] = [],
): RuntimeSnapshot {
  const snapshot: RuntimeSnapshot = {
    schemaVersion: RUNTIME_SNAPSHOT_SCHEMA_VERSION,
    program: { id: program.id, hash: program.hash },
    state,
    checkpoints: encodeFrames(frames),
    createdAt,
    ...(routes.length ? { routes } : {}),
  }
  return validateRuntimeSnapshot(snapshot, program)
}

export function createRuntimeSnapshot(
  program: RuntimeProgram,
  state: RuntimeState,
  checkpoints: RuntimeCheckpoint[],
  createdAt: number,
): RuntimeSnapshot {
  const frames: Frame[] = []
  for (const checkpoint of checkpoints)
    frames.push(frameFor(checkpoint, state, frames.at(-1)))
  return snapshotFromFrames(program, state, frames, createdAt)
}
