import type { InjectionKey, Ref, ShallowRef } from 'vue'
import type { StoryLocale } from '../../../../packages/ai/src'
import type { AiRun, AiRunMode } from '../components/home/ai/run'
import type { StoryPlayer } from './player'
import { inject, ref, shallowRef } from 'vue'

export type { AiRunMode }

/**
 * The only piece of AI mode in the page's first load: an on/off state and a loader. The run
 * controller, compiler, parser, highlighter and settings dialog arrive on first use.
 */
export interface AiMode {
  /** The stage plays the generated run instead of the hand-written story. */
  on: Ref<boolean>
  mode: Ref<AiRunMode>
  loading: Ref<boolean>
  settingsOpen: Ref<boolean>
  run: ShallowRef<AiRun | undefined>
  locale: StoryLocale
  /** Gives AI mode the player it drives; call once the player exists. */
  attach: (player: StoryPlayer) => void
  /** Turns AI mode on: starts a run, or asks for settings first. */
  enter: (nextMode?: AiRunMode, continuationStoryId?: string) => Promise<void>
  /** Starts a fresh run with the saved settings. */
  begin: () => Promise<void>
  /** Resumes the saved run from localStorage for the active mode. */
  resume: () => Promise<void>
  /** Replays the pre-generated sample run, if there is one. */
  sample: () => Promise<void>
  leave: () => void
}

const loadRun = () => import('../components/home/ai/run')
const loadSettings = () => import('../components/home/ai/settings')
let pending: Promise<[Awaited<ReturnType<typeof loadRun>>, Awaited<ReturnType<typeof loadSettings>>]> | undefined

/** Loads the AI chunk once; a failed load (offline, a new deploy) is tried again next time. */
function loadAi() {
  return pending ??= Promise.all([loadRun(), loadSettings()]).catch((error) => {
    pending = undefined
    throw error
  })
}

/** Fetches the AI chunk ahead of a click (hover or focus on the toggle). */
export function preloadAi(): void {
  loadAi().catch(() => {})
}

export function createAiMode(locale: StoryLocale): AiMode {
  const on = ref(false)
  const mode = ref<AiRunMode>('endless-tram')
  const loading = ref(false)
  const settingsOpen = ref(false)
  const run = shallowRef<AiRun>()
  let player: StoryPlayer | undefined
  let activeContinuationId: string | undefined

  async function ensure(targetMode: AiRunMode = mode.value, continuationStoryId?: string) {
    loading.value = true
    try {
      const [{ createAiRun }, settings] = await loadAi()
      if (!player)
        throw new Error('AI mode needs a player; call attach() first')
      const resolvedStoryId = continuationStoryId ?? activeContinuationId
      const shouldRecreate = !run.value || run.value.mode !== targetMode || (targetMode === 'continuation' && resolvedStoryId !== activeContinuationId)
      if (shouldRecreate) {
        run.value?.dispose()
        mode.value = targetMode
        activeContinuationId = targetMode === 'continuation' ? resolvedStoryId : undefined
        run.value = createAiRun({
          player,
          locale,
          mode: targetMode,
          continuationStoryId: activeContinuationId,
        })
      }
      return { run: run.value!, settings }
    }
    finally {
      loading.value = false
    }
  }

  return {
    on,
    mode,
    loading,
    settingsOpen,
    run,
    locale,

    attach(next) {
      player = next
    },

    async enter(nextMode = 'endless-tram', continuationStoryId) {
      let loaded: Awaited<ReturnType<typeof ensure>>
      try {
        loaded = await ensure(nextMode, continuationStoryId)
      }
      catch (error) {
        console.warn('[home] AI mode failed to load', error)
        return
      }
      const { run, settings } = loaded
      on.value = true
      if (settings.loadSettings() && !run.hasSavedRun.value)
        await run.start()
      else
        settingsOpen.value = true
    },

    async begin() {
      const { run } = await ensure()
      on.value = true
      settingsOpen.value = false
      await run.start()
    },

    async resume() {
      const { run } = await ensure()
      on.value = true
      settingsOpen.value = false
      await run.resume()
    },

    async sample() {
      const { run } = await ensure()
      on.value = true
      settingsOpen.value = false
      await run.startSample()
    },

    leave() {
      run.value?.dispose()
      run.value = undefined
      activeContinuationId = undefined
      settingsOpen.value = false
      on.value = false
    },
  }
}

export const aiModeKey: InjectionKey<AiMode> = Symbol('ai-mode')

export function useAiMode(): AiMode | undefined {
  return inject(aiModeKey, undefined)
}
