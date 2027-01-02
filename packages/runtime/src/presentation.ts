import type {
  AudioAmbienceSlot,
  AudioTrackState,
  JsonObject,
  JsonValue,
  ReadingAlign,
  ReadingChoiceStyle,
  ReadingSurfacePreset,
  RuntimeAddress,
  RuntimeChapterReadingConfig,
  RuntimeProgram,
  RuntimeReadingEntry,
  RuntimeReadingState,
  RuntimeStageState,
  StageFxPreset,
} from './types'
import { validateAudioOperation } from './audio-validation'
import { runtimeConditionMatches } from './expression'
import { resolveReadingAction, validateStageOperation } from './stage-validation'
import { MAX_READING_ENTRIES } from './types'

export interface RuntimePresentationDiagnostic {
  code:
    | 'ADV_RUNTIME_PREVIEW_SCENE_BASELINE_MISSING'
    | 'ADV_RUNTIME_PREVIEW_BACKGROUND_MISSING'
    | 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE'
  severity: 'warning'
  message: string
  address: RuntimeAddress
}

export interface RuntimePresentationDerivation {
  stage: RuntimeStageState
  anchor?: RuntimeAddress
  diagnostics: RuntimePresentationDiagnostic[]
}

interface CachedAnchor {
  index: number
  address: RuntimeAddress
  stage: RuntimeStageState
  readingUncertain: boolean
}

const anchorCache = new WeakMap<RuntimeProgram, Map<string, CachedAnchor[]>>()

function emptyStage(): RuntimeStageState {
  return { background: '', audio: { bgm: null, ambience: {} }, cg: '', tachies: {} }
}

function cacheKey(chapterId: string, variables: Readonly<JsonObject>): string {
  return `${chapterId}\u0000${JSON.stringify(variables)}`
}

function record(value: JsonValue | undefined): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : undefined
}

/** Append one reading entry under the unified MAX_READING_ENTRIES FIFO cap. */
export function appendReadingEntry(stage: RuntimeStageState, entry: RuntimeReadingEntry): void {
  const reading = stage.reading
  if (!reading || reading.mode !== 'nvl')
    return
  if (entry.kind === 'divider') {
    if (!reading.entries.length || reading.entries.at(-1)?.kind === 'divider')
      return
  }
  reading.entries.push(entry)
  while (reading.entries.length > MAX_READING_ENTRIES)
    reading.entries.shift()
  while (reading.entries[0]?.kind === 'divider')
    reading.entries.shift()
}

function buildReadingStateFromConfig(
  config: Extract<RuntimeChapterReadingConfig, { mode: 'nvl' }>,
): RuntimeReadingState {
  return {
    mode: 'nvl',
    ...(config.surface !== undefined ? { surface: config.surface } : {}),
    ...(config.title !== undefined && config.title !== '' ? { title: config.title } : {}),
    ...(config.align !== undefined ? { align: config.align } : {}),
    ...(config.choiceStyle !== undefined ? { choiceStyle: config.choiceStyle } : {}),
    ...(config.echoChoice !== undefined ? { echoChoice: config.echoChoice } : {}),
    entries: [],
  }
}

/** Apply chapter reading defaults when entering a chapter (including direct anchor jumps). */
export function applyChapterReadingTransition(
  stage: RuntimeStageState,
  config?: RuntimeChapterReadingConfig,
): void {
  if (!config) {
    if (stage.reading?.mode === 'nvl') {
      stage.reading.entries = []
      delete stage.reading.title
    }
    return
  }
  if (config.mode === 'adv') {
    delete stage.reading
    return
  }
  stage.reading = buildReadingStateFromConfig(config)
}

/** Apply only durable presentation state. One-shot motion and transitions are intentionally ignored. */
export function applyRuntimeStageOperation(
  stage: RuntimeStageState,
  operation: Readonly<JsonObject>,
): void {
  const diagnostics: Parameters<typeof validateAudioOperation>[1] = []
  validateAudioOperation(operation, diagnostics)
  validateStageOperation(operation, diagnostics)
  if (diagnostics.length)
    throw new Error(`${diagnostics[0].code}: ${diagnostics[0].message}`)
  if (operation.type === 'background') {
    stage.background = String(operation.url ?? operation.name ?? '')
    stage.cg = ''
    return
  }

  if (operation.type === 'bgm' || operation.type === 'ambience') {
    const fade = record(operation.fade)
    const track: AudioTrackState | null = operation.action === 'clear'
      ? null
      : {
          assetId: String(operation.asset),
          loop: operation.loop !== false,
          ...(typeof operation.gain === 'number' ? { gain: operation.gain } : {}),
          ...(typeof fade?.in === 'number' ? { fadeInMs: fade.in } : {}),
          ...(typeof fade?.out === 'number' ? { fadeOutMs: fade.out } : {}),
        }
    if (operation.type === 'bgm') {
      stage.audio.bgm = track
    }
    else {
      const slot = operation.slot as AudioAmbienceSlot
      if (track)
        stage.audio.ambience[slot] = track
      else
        delete stage.audio.ambience[slot]
    }
    return
  }

  if (operation.type === 'tachie') {
    const enters = Array.isArray(operation.enter) ? operation.enter : [operation.enter]
    for (const item of enters) {
      if (typeof item === 'string') {
        stage.tachies[item] = stage.tachies[item] ?? { status: '' }
        continue
      }
      const data = record(item)
      if (!data)
        continue
      const name = String(data.name ?? '')
      if (!name)
        continue
      const previous = stage.tachies[name]
      const position = typeof data.position === 'number'
        || data.position === 'left'
        || data.position === 'center'
        || data.position === 'right'
        ? data.position
        : previous?.position
      const scale = typeof data.scale === 'number' ? data.scale : previous?.scale
      const mirror = typeof data.mirror === 'boolean' ? data.mirror : previous?.mirror
      stage.tachies[name] = {
        status: typeof data.status === 'string' ? data.status : previous?.status ?? '',
        ...(position !== undefined ? { position } : {}),
        ...(scale !== undefined ? { scale } : {}),
        ...(mirror !== undefined ? { mirror } : {}),
      }
    }
    const exits = Array.isArray(operation.exit) ? operation.exit : []
    for (const item of exits) {
      const data = record(item)
      const name = typeof item === 'string' ? item : String(data?.name ?? '')
      if (name)
        delete stage.tachies[name]
    }
    return
  }

  if (operation.type === 'cg') {
    stage.cg = operation.action === 'hide' ? '' : String(operation.id ?? '')
    return
  }

  if (operation.type === 'fx') {
    if (operation.action === 'clear' || operation.preset === 'none') {
      delete stage.fx
      return
    }
    if (typeof operation.preset === 'string') {
      stage.fx = {
        preset: operation.preset as StageFxPreset,
        ...(typeof operation.intensity === 'number' && Number.isFinite(operation.intensity) ? { intensity: operation.intensity } : {}),
        ...(typeof operation.vignette === 'number' && Number.isFinite(operation.vignette) ? { vignette: operation.vignette } : {}),
      }
    }
    return
  }

  if (operation.type === 'reading') {
    const resolved = resolveReadingAction(operation)
    if (!resolved.ok)
      throw new Error(`ADV_RUNTIME_INVALID_READING: ${resolved.message}`)
    const { action } = resolved
    if (action === 'exit') {
      delete stage.reading
      return
    }
    if (action === 'enter') {
      const keep = operation.keep === true && stage.reading?.mode === 'nvl'
      const base: RuntimeReadingState = keep
        ? stage.reading!
        : { mode: 'nvl', entries: [] }
      if (operation.surface !== undefined)
        base.surface = operation.surface as ReadingSurfacePreset
      if (operation.title !== undefined) {
        if (operation.title === '')
          delete base.title
        else
          base.title = String(operation.title)
      }
      if (operation.align !== undefined)
        base.align = operation.align as ReadingAlign
      if (operation.choiceStyle !== undefined)
        base.choiceStyle = operation.choiceStyle as ReadingChoiceStyle
      if (operation.echoChoice !== undefined)
        base.echoChoice = operation.echoChoice as boolean
      stage.reading = base
      return
    }
    if (stage.reading?.mode !== 'nvl')
      return
    if (action === 'clear' || action === 'page-break') {
      stage.reading.entries = []
      if (action === 'clear' && operation.title !== undefined) {
        if (operation.title === '')
          delete stage.reading.title
        else
          stage.reading.title = String(operation.title)
      }
      return
    }
    if (action === 'divider')
      appendReadingEntry(stage, { kind: 'divider' })
    return
  }

  if (operation.type === 'camera') {
    const action = typeof operation.action === 'string' ? operation.action : 'set'
    if (action === 'shake' || action === 'flash')
      return
    if (action === 'reset' || action === 'clear') {
      delete stage.camera
      return
    }
    const has2dTransform = typeof operation.zoom === 'number'
      || typeof operation.panX === 'number'
      || typeof operation.panY === 'number'
    if (action === 'set' && has2dTransform) {
      const previous = stage.camera
      const zoom = typeof operation.zoom === 'number' && Number.isFinite(operation.zoom)
        ? operation.zoom
        : previous?.zoom ?? 1
      const panX = typeof operation.panX === 'number' && Number.isFinite(operation.panX)
        ? operation.panX
        : previous?.panX
      const panY = typeof operation.panY === 'number' && Number.isFinite(operation.panY)
        ? operation.panY
        : previous?.panY
      if (zoom === 1 && !panX && !panY) {
        delete stage.camera
      }
      else {
        stage.camera = {
          zoom,
          ...(panX ? { panX } : {}),
          ...(panY ? { panY } : {}),
        }
      }
    }
  }
}

function cacheAnchors(program: RuntimeProgram, key: string): CachedAnchor[] {
  let programCache = anchorCache.get(program)
  if (!programCache) {
    programCache = new Map()
    anchorCache.set(program, programCache)
  }
  let anchors = programCache.get(key)
  if (!anchors) {
    anchors = []
    programCache.set(key, anchors)
  }
  return anchors
}

/**
 * Derive a deterministic Studio preview stage without executing actions,
 * choices, plugin nodes, activities, persistence, or one-shot animation cues.
 */
export function derivePresentationState(
  program: RuntimeProgram,
  target: RuntimeAddress,
  variables: Readonly<JsonObject> = {},
): RuntimePresentationDerivation {
  const chapter = program.chapters[target.chapterId]
  const targetIndex = chapter?.order.indexOf(target.nodeId) ?? -1
  if (!chapter || targetIndex < 0 || !chapter.nodes[target.nodeId]) {
    throw new Error(
      `ADV_RUNTIME_UNKNOWN_TARGET: Unknown runtime target: ${target.chapterId}#${target.nodeId}`,
    )
  }

  const anchors = cacheAnchors(program, cacheKey(chapter.id, variables))
  const cached = anchors
    .filter(anchor => anchor.index <= targetIndex)
    .sort((left, right) => right.index - left.index)[0]
  const stage = cached ? structuredClone(cached.stage) : emptyStage()
  let anchor = cached ? structuredClone(cached.address) : undefined
  const startIndex = cached ? cached.index + 1 : 0
  if (!cached && chapter.reading)
    applyChapterReadingTransition(stage, chapter.reading)

  let readingUncertain = cached?.readingUncertain ?? false
  const readableKinds = new Set(['dialog', 'text', 'narration'])

  for (let index = startIndex; index <= targetIndex; index++) {
    const nodeId = chapter.order[index]
    const node = chapter.nodes[nodeId]
    if (!node)
      continue
    if (node.when && !runtimeConditionMatches(node.when, variables)) {
      if (stage.reading?.mode === 'nvl')
        readingUncertain = true
      continue
    }

    if (node.kind === 'effects') {
      const data = record(node.data)
      const operations = Array.isArray(data?.operations) ? data.operations : []
      for (const value of operations) {
        const operation = record(value)
        if (!operation)
          continue
        applyRuntimeStageOperation(stage, operation)
        if (operation.type === 'reading') {
          const resolved = resolveReadingAction(operation)
          if (resolved.ok && (resolved.action === 'enter' || resolved.action === 'clear' || resolved.action === 'page-break' || resolved.action === 'exit')) {
            if (!(resolved.action === 'enter' && operation.keep === true))
              readingUncertain = false
          }
        }
      }
    }

    if (stage.reading?.mode === 'nvl') {
      if (index < targetIndex && (node.actions?.length || node.kind === 'choices' || node.kind === 'end' || !node.next)) {
        readingUncertain = true
      }
      else if (readableKinds.has(node.kind) && typeof node.data?.text === 'string' && !readingUncertain) {
        appendReadingEntry(stage, { kind: 'node', address: `${chapter.id}#${nodeId}` })
      }
      const nextNodeId = chapter.order[index + 1]
      if (index < targetIndex && node.next && (node.next.chapterId !== chapter.id || node.next.nodeId !== nextNodeId))
        readingUncertain = true
    }

    if (node.kind === 'scene') {
      anchor = { chapterId: chapter.id, nodeId }
      const existing = anchors.find(item => item.index === index)
      if (existing) {
        existing.stage = structuredClone(stage)
        existing.address = structuredClone(anchor)
        existing.readingUncertain = readingUncertain
      }
      else {
        anchors.push({ index, address: structuredClone(anchor), stage: structuredClone(stage), readingUncertain })
      }
    }
  }

  const diagnostics: RuntimePresentationDiagnostic[] = []
  if (stage.reading?.mode === 'nvl' && readingUncertain) {
    stage.reading.entries = []
    const targetNode = chapter.nodes[target.nodeId]
    if (targetNode && readableKinds.has(targetNode.kind) && typeof targetNode.data?.text === 'string')
      appendReadingEntry(stage, { kind: 'node', address: `${chapter.id}#${target.nodeId}` })
    diagnostics.push({
      code: 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE',
      severity: 'warning',
      message: `Reading page history before ${target.chapterId}#${target.nodeId} depends on branches, loops, or actions; preview shows only the target entry`,
      address: structuredClone(target),
    })
  }
  if (!anchor) {
    diagnostics.push({
      code: 'ADV_RUNTIME_PREVIEW_SCENE_BASELINE_MISSING',
      severity: 'warning',
      message: `No scene anchor precedes ${target.chapterId}#${target.nodeId}; preview starts from an empty stage`,
      address: structuredClone(target),
    })
  }
  if (!stage.background) {
    diagnostics.push({
      code: 'ADV_RUNTIME_PREVIEW_BACKGROUND_MISSING',
      severity: 'warning',
      message: `No background is defined before ${target.chapterId}#${target.nodeId}`,
      address: structuredClone(target),
    })
  }

  return {
    stage: structuredClone(stage),
    ...(anchor ? { anchor: structuredClone(anchor) } : {}),
    diagnostics,
  }
}
