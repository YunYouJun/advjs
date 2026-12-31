import type { AdvProjectCompileResult, JsonObject, RuntimeProgram } from '@advjs/types'
import type { ComputedRef, Ref, ShallowRef } from 'vue'
import type { AiApiErrorType, PlayerAction, SegmentRecord, SegmentResult, StoryLocale, StoryModeSpec, StorySession, StoryUsage } from '../../../../../../packages/ai/src'
import type { StoryPlayer } from '../../../composables/player'
import type { Story } from '../data/skins'
import type { SourceLines } from '../data/source-roles'
import { computed, ref, shallowRef, watch } from 'vue'
import { mapStoryNodes } from '../../../../../../demo/shared-stories/story-map'
import {
  AiApiError,
  buildStoryZip,
  createContinuationMode,
  createStorySession,
  prepareContinuationSeed,
  prepareExportableProject,
  sanitizeFreeInput,
} from '../../../../../../packages/ai/src'
import { compileProject } from '../../../../../../packages/core/src/project/compile'
import { parseAst } from '../../../../../../packages/parser/src'
import { highlight } from './highlight'
import { endlessTram } from './modes/endless-tram'
import { lifeSim } from './modes/life-sim'
import { endlessTramSample, endlessTramSeed, handWrittenStoryFiles, lifeSimSample, lifeSimSeed } from './seeds'
import { endpointOf, loadSettings } from './settings'
import { clearStoredRun, hasStoredRun, loadStoredRun, runStorageKey, saveStoredRun } from './storage'

export type AiRunMode = 'endless-tram' | 'life-sim' | 'continuation'

/**
 * - `starting`: compiling the seed
 * - `playing`: the story is on stage; a finished choice (or branchless beat) starts `writing`
 * - `writing`: the model is writing the next segment
 * - `error`: the last request failed; `retry()` asks again
 * - `sample`: replaying the pre-generated run, nothing is sent anywhere
 * - `finished`: the passenger got off / the life ended / user closed the scroll
 */
export type AiStatus = 'starting' | 'playing' | 'writing' | 'error' | 'sample' | 'finished'

export interface AiError {
  type: AiApiErrorType | 'internal'
  message: string
}

/** The file the model is writing right now, as it streams in. */
export interface AiWriting {
  path: string
  /** 1 for the first try, 2 while it fixes problems the engine found. */
  attempt: number
  /** The segment's title, once its `## ` line has arrived. */
  title?: string
  lines: SourceLines
  /** For life-sim: the age being written. */
  age?: number
}

export interface AiStation {
  id: string
  name?: string
}

export interface AiRun {
  mode: AiRunMode
  status: Ref<AiStatus>
  story: ShallowRef<Story | undefined>
  /** Highlighted files of the run, by project path. */
  tokens: ShallowRef<Record<string, SourceLines>>
  writing: ShallowRef<AiWriting | undefined>
  error: ShallowRef<AiError | undefined>
  segments: ShallowRef<readonly SegmentRecord[]>
  usage: ShallowRef<StoryUsage | undefined>
  /** The departure, then one stop per accepted segment. */
  stations: ComputedRef<AiStation[]>
  /** The stop each chapter belongs to. */
  stationOf: (chapterId: string) => string
  /** Chapter id waiting for the player's next choice or input. */
  openChapter: ComputedRef<string>
  /** Maximum characters accepted by free input. */
  freeInputLimit: number
  /** True every 20 segments until acknowledged. */
  quotaPrompt: Ref<boolean>
  /** True when the run exceeds the 200 KB localStorage save cap. */
  storageLimitReached: Ref<boolean>
  hasSample: boolean
  hasSavedRun: Ref<boolean>
  start: () => Promise<void>
  startSample: () => Promise<void>
  resume: () => Promise<void>
  retry: () => Promise<void>
  submitFreeInput: (text: string, allowEmpty?: boolean) => Promise<void>
  forkAt: (segmentIndex: number) => Promise<void>
  rewriteCurrent: () => Promise<void>
  exportProjectZip: () => { filename: string, bytes: Uint8Array } | undefined
  acknowledgeQuota: () => void
  finish: () => void
  dispose: () => void
}

const DEPARTURE = 'start'
const STOP = /^s\d+$/
const YEAR = /^y\d+$/
const QUOTA_STEP = 20

function defaultEntryChapter(mode: AiRunMode, files: Record<string, string>): string {
  if (mode === 'life-sim')
    return 'birth'
  if (mode === 'endless-tram')
    return 'tram'
  try {
    const parsed = JSON.parse(files['adv/settings/game.json'] ?? '{}')
    if (typeof parsed?.entryChapterId === 'string')
      return parsed.entryChapterId
  }
  catch {}
  return 'start'
}

async function toStory(storyId: string, result: AdvProjectCompileResult, program: RuntimeProgram, files: Record<string, string>): Promise<Story> {
  const { project } = result
  return {
    id: storyId,
    title: String(project.game.title ?? ''),
    program,
    variables: (project.game.variables ?? {}) as Story['variables'],
    chapters: project.chapters.map(({ id, sources }) => ({ id, sources })),
    files: Object.keys(files).sort(),
    nodes: await mapStoryNodes({ chapters: project.chapters, files, program, parseAst }),
  }
}

/** The segment title from a reply in progress: its `## ` line, without an anchor. */
function titleOf(text: string): string | undefined {
  const line = text.match(/^##[ \t](.*)$/m)?.[1]
  return line?.trim().replace(/\{#[^}]*\}$/, '').trim() || undefined
}

/**
 * Lines of a reply as it streams: highlighted up to the last line that finished highlighting,
 * plain text after it, so nothing waits on the highlighter.
 */
function streamingView(path: string, onLines: (lines: SourceLines) => void) {
  let text = ''
  let done: SourceLines = []
  let covered = -1
  let requested = -1
  const compose = () => {
    const pending = text.slice(covered + 1).split('\n')
    if (pending.at(-1) === '')
      pending.pop()
    onLines([...done, ...pending.map(line => [{ text: line }])])
  }
  return (next: string) => {
    text = next
    compose()
    const cut = text.lastIndexOf('\n')
    if (cut <= requested)
      return
    requested = cut
    highlight(path, text.slice(0, cut)).then((lines) => {
      if (cut <= covered)
        return
      done = lines
      covered = cut
      compose()
    })
  }
}

function triggerZipDownload(filename: string, bytes: Uint8Array) {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function')
    return
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function chapterHasChoices(program: RuntimeProgram, chapterId: string): boolean {
  const chapter = program.chapters[chapterId]
  if (!chapter)
    return false
  return chapter.order.some(id => chapter.nodes[id]?.kind === 'choices')
}

export function createAiRun(options: {
  player: StoryPlayer
  locale: StoryLocale
  mode?: AiRunMode
  continuationStoryId?: string
}): AiRun {
  const { player, locale } = options
  const modeId: AiRunMode = options.mode ?? 'endless-tram'
  const storyId = modeId === 'continuation' ? (options.continuationStoryId ?? 'story') : modeId
  const storageKey = runStorageKey(modeId === 'continuation' ? `continuation:${storyId}` : modeId, locale)

  const status = ref<AiStatus>('starting')
  const story = shallowRef<Story>()
  const tokens = shallowRef<Record<string, SourceLines>>({})
  const writing = shallowRef<AiWriting>()
  const error = shallowRef<AiError>()
  const segments = shallowRef<readonly SegmentRecord[]>([])
  const usage = shallowRef<StoryUsage>()
  const quotaPrompt = ref(false)
  const storageLimitReached = ref(false)
  const hasSavedRun = ref(hasStoredRun(storageKey))

  const highlighted = new Map<string, string>()
  let activeMode: StoryModeSpec = modeId === 'life-sim' ? lifeSim : endlessTram
  let entryChapterId = modeId === 'life-sim' ? 'birth' : 'tram'
  let session: StorySession | undefined
  let controller: AbortController | undefined
  let prefetchController: AbortController | undefined
  let prefetchedFor: string | undefined
  let prefetchedVarsJson: string | undefined
  let prefetchedPromise: Promise<SegmentResult> | undefined
  let pendingOperation: { kind: 'advance', action: PlayerAction } | { kind: 'rewrite' } | undefined
  let nextQuotaAt = QUOTA_STEP
  let generation = 0

  const freeInputLimit = computed(() => activeMode.limits[locale].freeInput ?? (locale === 'zh' ? 60 : 120))
  const openChapter = computed(() => segments.value.at(-1)?.chapterId ?? entryChapterId)

  const stops = computed(() => {
    const program = story.value?.program
    if (!program)
      return []
    const pattern = modeId === 'life-sim' ? YEAR : STOP
    return Object.keys(program.chapters)
      .filter(id => pattern.test(id))
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
      .map(id => ({ id, name: program.chapters[id].nodes[id]?.data?.text as string | undefined }))
  })

  const stations = computed<AiStation[]>(() => [{ id: DEPARTURE }, ...stops.value])

  function stationOf(chapterId: string) {
    const pattern = modeId === 'life-sim' ? YEAR : STOP
    return pattern.test(chapterId) ? chapterId : DEPARTURE
  }

  function resolveSeed(): { mode: StoryModeSpec, files: Record<string, string>, fallback: string, fallbackLast?: string } {
    if (modeId === 'life-sim') {
      const seed = lifeSimSeed(locale)
      return { mode: lifeSim, files: seed.files, fallback: seed.fallback, fallbackLast: seed.fallbackLast }
    }
    if (modeId === 'continuation') {
      const raw = handWrittenStoryFiles(storyId)
      const prepared = prepareContinuationSeed(raw, locale)
      return {
        mode: createContinuationMode({ id: storyId, files: prepared.files }),
        files: prepared.files,
        fallback: prepared.fallback,
      }
    }
    const seed = endlessTramSeed(locale)
    return { mode: endlessTram, files: seed.files, fallback: seed.fallback }
  }

  function resolveSample(): Record<string, string> | undefined {
    if (modeId === 'life-sim')
      return lifeSimSample(locale)
    if (modeId === 'endless-tram')
      return endlessTramSample(locale)
    return undefined
  }

  async function refreshTokens(files: Record<string, string>) {
    const next: Record<string, SourceLines> = {}
    await Promise.all(Object.entries(files).map(async ([path, source]) => {
      if (highlighted.get(path) === source && tokens.value[path]) {
        next[path] = tokens.value[path]
        return
      }
      next[path] = await highlight(path, source)
      highlighted.set(path, source)
    }))
    tokens.value = next
  }

  async function show(result: AdvProjectCompileResult, program: RuntimeProgram, files: Record<string, string>) {
    const [built] = await Promise.all([toStory(storyId, result, program, files), refreshTokens(files)])
    story.value = built
  }

  function persistCurrent() {
    if (!session || status.value === 'sample')
      return
    const saved = saveStoredRun(storageKey, {
      run: session.exportRun(),
      snapshot: player.save(),
      savedAt: Date.now(),
    })
    storageLimitReached.value = saved.tooLarge
    hasSavedRun.value = saved.saved || hasStoredRun(storageKey)
  }

  function abortPrefetch() {
    prefetchController?.abort()
    prefetchController = undefined
    prefetchedFor = undefined
    prefetchedVarsJson = undefined
    prefetchedPromise = undefined
  }

  function stableVarsKey(variables: JsonObject): string {
    return JSON.stringify(variables)
  }

  function maybePrefetchBranchless(chapterId: string, variables: JsonObject, isLast?: boolean) {
    if (modeId !== 'life-sim' || isLast || quotaPrompt.value || !session || !story.value?.program)
      return
    if (chapterHasChoices(story.value.program, chapterId))
      return
    abortPrefetch()
    const currentChapter = chapterId
    const varsKey = stableVarsKey(variables)
    const localController = new AbortController()
    prefetchController = localController
    prefetchedFor = currentChapter
    prefetchedVarsJson = varsKey
    const action: PlayerAction = { kind: 'continue', chapterId: currentChapter }
    const promise = session.generate(action, variables, { signal: localController.signal })
    // Prevent unhandled rejection if aborted or consumed later.
    promise.catch(() => {})
    prefetchedPromise = promise
  }

  function fail(cause: unknown) {
    if (cause instanceof AiApiError && cause.type === 'aborted')
      return
    console.warn('[home] AI mode', cause)
    error.value = cause instanceof AiApiError
      ? { type: cause.type, message: cause.message }
      : { type: 'internal', message: cause instanceof Error ? cause.message : String(cause) }
    writing.value = undefined
    status.value = 'error'
  }

  function checkQuota() {
    if (segments.value.length >= nextQuotaAt) {
      quotaPrompt.value = true
      abortPrefetch()
    }
  }

  async function advance(action: PlayerAction) {
    if (!session)
      return
    if (quotaPrompt.value) {
      pendingOperation = { kind: 'advance', action }
      abortPrefetch()
      writing.value = undefined
      status.value = 'playing'
      return
    }
    const run = ++generation
    pendingOperation = { kind: 'advance', action }
    controller?.abort()
    controller = new AbortController()
    error.value = undefined
    status.value = 'writing'

    const nextIndex = segments.value.length + 1
    const nextChapterId = activeMode.chapterId(nextIndex, player.state.value.variables)
    const path = `adv/chapters/${nextChapterId}/01.adv.md`
    writing.value = { path, attempt: 1, lines: [], age: modeId === 'life-sim' ? nextIndex : undefined }

    let attempt = 1
    const view = () => streamingView(path, (lines) => {
      if (run === generation && writing.value)
        writing.value = { ...writing.value, lines }
    })
    let update = view()

    try {
      let segment: SegmentResult
      const currentVarsKey = stableVarsKey(player.state.value.variables)
      if (action.kind === 'continue'
        && prefetchedFor === action.chapterId
        && prefetchedVarsJson === currentVarsKey
        && prefetchedPromise) {
        const reused = prefetchedPromise
        const activePrefetchController = prefetchController
        prefetchedFor = undefined
        prefetchedVarsJson = undefined
        prefetchedPromise = undefined
        prefetchController = undefined
        if (activePrefetchController) {
          controller.signal.addEventListener('abort', () => activePrefetchController.abort(), { once: true })
        }
        segment = await reused
      }
      else {
        abortPrefetch()
        segment = await session.generate(action, player.state.value.variables, {
          signal: controller.signal,
          onText: (text, at) => {
            if (at !== attempt) {
              attempt = at
              update = view()
            }
            if (run === generation && writing.value)
              writing.value = { ...writing.value, attempt, title: titleOf(text) }
            update(text)
          },
        })
      }
      if (run !== generation)
        return
      const accepted = await session.accept(segment, action)
      if (run !== generation)
        return
      segments.value = [...session.segments]
      usage.value = { ...session.usage }
      await show(accepted.result, accepted.program, { ...session.files })
      pendingOperation = undefined
      writing.value = undefined
      status.value = 'playing'
      await player.continueAt(accepted.entry, accepted.variables)
      persistCurrent()
      checkQuota()
      if (!quotaPrompt.value)
        maybePrefetchBranchless(accepted.entry.chapterId, player.state.value.variables, segment.last)
    }
    catch (cause) {
      if (run === generation)
        fail(cause)
    }
  }

  // Trigger next segment when a choice finishes, or when a branchless life-sim year ends.
  const stopWatching = watch(() => player.state.value, (state) => {
    if (status.value !== 'playing' || state.status !== 'ended')
      return
    const open = openChapter.value
    if (state.cursor.chapterId !== open)
      return

    const lastSeg = segments.value.at(-1)
    if (lastSeg?.last && lastSeg.chapterId === open) {
      abortPrefetch()
      status.value = 'finished'
      persistCurrent()
      return
    }

    const choice = player.lastChoice.value
    if (choice && choice.chapterId === open) {
      advance({ kind: 'choice', chapterId: choice.chapterId, nodeId: choice.nodeId, choiceId: choice.id, label: choice.label })
      return
    }

    if (modeId === 'life-sim' && lastSeg && lastSeg.chapterId === open && story.value?.program && !chapterHasChoices(story.value.program, open)) {
      advance({ kind: 'continue', chapterId: open })
    }
  })

  function reset() {
    generation++
    controller?.abort()
    abortPrefetch()
    pendingOperation = undefined
    error.value = undefined
    writing.value = undefined
    segments.value = []
    usage.value = undefined
    quotaPrompt.value = false
    storageLimitReached.value = false
    nextQuotaAt = QUOTA_STEP
  }

  return {
    mode: modeId,
    status,
    story,
    tokens,
    writing,
    error,
    segments,
    usage,
    stations,
    stationOf,
    openChapter,
    freeInputLimit: freeInputLimit.value,
    quotaPrompt,
    storageLimitReached,
    hasSample: !!resolveSample(),
    hasSavedRun,

    async start() {
      reset()
      const settings = loadSettings()
      if (!settings) {
        fail(new AiApiError('Add a provider and key first.', 'auth'))
        return
      }
      status.value = 'starting'
      const seed = resolveSeed()
      activeMode = seed.mode
      entryChapterId = defaultEntryChapter(modeId, seed.files)
      session = createStorySession({
        mode: activeMode,
        locale,
        projectId: `${storyId}-${Date.now().toString(36)}`,
        seedFiles: seed.files,
        fallback: seed.fallback,
        fallbackLast: seed.fallbackLast,
        chat: endpointOf(settings),
        compile: compileProject,
      })
      try {
        const compiled = await session.start()
        await show(compiled.result, compiled.program, { ...session.files })
        status.value = 'playing'
      }
      catch (cause) {
        fail(cause)
      }
    },

    async startSample() {
      reset()
      session = undefined
      const files = resolveSample()
      if (!files)
        return
      status.value = 'starting'
      try {
        const result = await compileProject({ id: `${storyId}-sample-${locale}`, files })
        if (!result.project.program)
          throw new Error('The sample run does not compile')
        await show(result, result.project.program, files)
        status.value = 'sample'
      }
      catch (cause) {
        fail(cause)
      }
    },

    async resume() {
      const saved = loadStoredRun(storageKey)
      if (!saved) {
        hasSavedRun.value = false
        return
      }
      const settings = loadSettings()
      if (!settings) {
        fail(new AiApiError('Add and save a provider and key before resuming.', 'auth'))
        return
      }
      reset()
      const seed = resolveSeed()
      activeMode = seed.mode
      entryChapterId = defaultEntryChapter(modeId, saved.run.files)
      session = createStorySession({
        mode: activeMode,
        locale,
        projectId: saved.run.projectId,
        seedFiles: seed.files,
        seed: saved.run.seed,
        fallback: seed.fallback,
        fallbackLast: seed.fallbackLast,
        chat: endpointOf(settings),
        compile: compileProject,
      })
      status.value = 'starting'
      try {
        const compiled = await session.restoreRun(saved.run)
        segments.value = [...session.segments]
        usage.value = { ...session.usage }
        nextQuotaAt = Math.ceil((segments.value.length + 1) / QUOTA_STEP) * QUOTA_STEP
        await show(compiled.result, compiled.program, { ...session.files })
        status.value = 'playing'
        player.load(saved.snapshot)
      }
      catch (cause) {
        clearStoredRun(storageKey)
        hasSavedRun.value = false
        fail(cause)
      }
    },

    async retry() {
      if (pendingOperation?.kind === 'rewrite')
        await this.rewriteCurrent()
      else if (pendingOperation?.kind === 'advance')
        await advance(pendingOperation.action)
      else
        await this.start()
    },

    async submitFreeInput(text: string, allowEmpty = false) {
      if (status.value !== 'playing' || !session)
        return
      const nodeId = player.current.value?.kind === 'choices' ? player.currentId.value : undefined
      const cleaned = sanitizeFreeInput(text, freeInputLimit.value)
      if (!cleaned) {
        if (!allowEmpty)
          return
        const fallbackText = locale === 'zh' ? '由时间决定' : 'Let time decide'
        await advance({ kind: 'free', chapterId: openChapter.value, nodeId, text: fallbackText })
        return
      }
      await advance({ kind: 'free', chapterId: openChapter.value, nodeId, text: cleaned })
    },

    async forkAt(keepCount: number) {
      if (!session || keepCount < 0 || keepCount > segments.value.length)
        return
      const run = ++generation
      controller?.abort()
      abortPrefetch()
      pendingOperation = undefined
      quotaPrompt.value = false
      writing.value = undefined
      error.value = undefined
      try {
        const compiled = await session.forkAt(keepCount)
        if (run !== generation)
          return
        segments.value = [...session.segments]
        await show(compiled.result, compiled.program, { ...session.files })
        status.value = 'playing'
        const retained = segments.value.at(-1)
        const targetChapter = retained?.chapterId ?? entryChapterId
        const targetNode = compiled.program.chapters[targetChapter]?.order[0] ?? targetChapter
        const restoreVars = (retained?.variables ?? compiled.result.project.game.variables ?? {}) as JsonObject
        await player.continueAt({ chapterId: targetChapter, nodeId: targetNode }, restoreVars)
        persistCurrent()
      }
      catch (cause) {
        if (run === generation)
          fail(cause)
      }
    },

    async rewriteCurrent() {
      if (!session || !segments.value.length)
        return
      const lastSegment = segments.value.at(-1)!
      const run = ++generation
      pendingOperation = { kind: 'rewrite' }
      controller?.abort()
      abortPrefetch()
      controller = new AbortController()
      error.value = undefined
      status.value = 'writing'
      writing.value = { path: lastSegment.path, attempt: 1, lines: [], age: modeId === 'life-sim' ? lastSegment.index : undefined }

      let attempt = 1
      const view = () => streamingView(lastSegment.path, (lines) => {
        if (run === generation && writing.value)
          writing.value = { ...writing.value, lines }
      })
      let update = view()

      try {
        const replacement = await session.rewriteLast({
          signal: controller.signal,
          onText: (text, at) => {
            if (at !== attempt) {
              attempt = at
              update = view()
            }
            if (run === generation && writing.value)
              writing.value = { ...writing.value, attempt, title: titleOf(text) }
            update(text)
          },
        })
        if (run !== generation)
          return
        const accepted = await session.replaceLast(replacement)
        if (run !== generation)
          return
        segments.value = [...session.segments]
        usage.value = { ...session.usage }
        await show(accepted.result, accepted.program, { ...session.files })
        pendingOperation = undefined
        writing.value = undefined
        status.value = 'playing'
        await player.continueAt(accepted.entry, accepted.variables)
        persistCurrent()
        if (!quotaPrompt.value)
          maybePrefetchBranchless(accepted.entry.chapterId, player.state.value.variables, replacement.last)
      }
      catch (cause) {
        if (run === generation)
          fail(cause)
      }
    },

    exportProjectZip() {
      const files = session ? session.files : resolveSample()
      if (!files)
        return undefined
      const hostVariableKeys = Object.entries(activeMode.variables)
        .filter(([, rule]) => rule.actions.length === 0)
        .map(([key]) => key)
      const prepared = prepareExportableProject(files, {
        title: story.value?.title || storyId,
        locale,
        ...(session ? { segments: session.segments, hostVariableKeys } : {}),
      })
      const filename = `${storyId}-${locale}.zip`
      const bytes = buildStoryZip(prepared, storyId)
      triggerZipDownload(filename, bytes)
      return { filename, bytes }
    },

    acknowledgeQuota() {
      quotaPrompt.value = false
      nextQuotaAt = segments.value.length + QUOTA_STEP
      if (pendingOperation?.kind === 'advance') {
        const nextAction = pendingOperation.action
        void advance(nextAction)
      }
    },

    finish() {
      generation++
      controller?.abort()
      abortPrefetch()
      writing.value = undefined
      status.value = 'finished'
    },

    dispose() {
      reset()
      stopWatching()
      session = undefined
    },
  }
}
