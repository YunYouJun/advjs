// @vitest-environment jsdom

import type { AdvConfig, AdvGameConfig } from '@advjs/types'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope } from 'vue'
import { defaultAdvConfig, defaultGameConfig } from '../../../packages/advjs/shared/config'
import { createFakeAudioBackend } from '../../../packages/audio/src/testing'
import { setupAdvContext } from '../../../packages/client/setup/context'
import { useSettingsStore } from '../../../packages/client/stores/settings'
import { useAdvStore } from '../../../packages/client/stores/useAdvStore'
import { useGameStore } from '../../../packages/client/stores/useGameStore'

const audioBackend = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('../../../packages/client/audio', async importOriginal => ({
  ...await importOriginal<typeof import('../../../packages/client/audio')>(),
  createBrowserAudioBackend: () => audioBackend.current,
}))

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup())
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup(fetcher?: Parameters<typeof setupAdvContext>[0]['fetcher'], options: Partial<AdvConfig> = {}) {
  const backend = createFakeAudioBackend()
  audioBackend.current = backend
  const pinia = createPinia()
  setActivePinia(pinia)
  const scope = effectScope()
  const gameConfig = computed<AdvGameConfig>(() => ({
    ...defaultGameConfig,
    title: 'New game regression',
    description: '',
    favicon: '',
    variables: { score: 0 },
    requiredPlugins: {},
    characters: [],
    scenes: [],
    audio: { assets: { 'sfx/old': { kind: 'sfx', src: '/old.wav' } } },
    chapters: [{ id: 'opening', title: 'Opening', nodes: [{ id: 'entry', type: 'fountain', src: '/opening.adv.md' }] }],
  }))
  const context = scope.run(() => setupAdvContext({
    config: computed<AdvConfig>(() => ({ ...defaultAdvConfig, gameConfig: gameConfig.value, ...options })),
    gameConfig,
    themeConfig: computed(() => ({})),
    pinia,
    progressionStorage: false,
    galleryStorage: false,
    fetcher: fetcher ?? (async () => ({ ok: true, status: 200, text: async () => '# Opening {#opening}\n\nFirst line.\n\nSecond line.\n\nThird line.\n' })),
  }))!
  cleanups.push(() => scope.stop())
  return { context, game: useGameStore(pinia), backend, scope }
}

describe('new game session boundary', () => {
  it('validates spritesheet declarations without probing future images on chapter startup', async () => {
    const { context } = setup(undefined, { preload: { type: 'chapter' } })
    const image = vi.fn()
    vi.stubGlobal('Image', image)
    const sprite = { frameWidth: 64, frameHeight: 128, fps: 12, frames: 3 }
    context.gameConfig.value.characters.push({
      id: 'lin',
      name: 'Lin',
      tachies: { default: { src: '/last-chapter.webp', sprite } },
    })
    await context.init()
    expect(context.compileDiagnostics.value.filter(item => item.severity === 'error')).toEqual([])
    sprite.frames = 0
    await expect(context.init()).rejects.toThrow(/spritesheet/i)
    expect(context.compileDiagnostics.value).toContainEqual(expect.objectContaining({ code: 'ADV_RUNTIME_INVALID_SPRITESHEET' }))
    expect(image).not.toHaveBeenCalled()
  })

  it('drops pending media and an obsolete install when the owner scope is disposed', async () => {
    const fetching = Promise.withResolvers<void>()
    const response = Promise.withResolvers<void>()
    const { context, scope } = setup(async () => {
      fetching.resolve()
      await response.promise
      return { ok: true, status: 200, text: async () => '# Opening {#opening}\n\nNever installed.' }
    }, { preload: { type: 'chapter' } })
    const images: { src: string }[] = []
    vi.stubGlobal('Image', class {
      src = ''
      constructor() {
        images.push(this)
      }
    })
    const initializing = context.init()
    await fetching.promise
    const pending = context.chapterMedia!.background('/pending.webp')
    expect(context.chapterMedia!.stats().pending).toBe(1)
    expect(images.map(image => image.src)).toEqual(['/pending.webp'])
    scope.stop()
    context.dispose()
    response.resolve()
    await Promise.all([initializing, pending])
    expect(images.map(image => image.src)).toEqual([''])
    expect(context.chapterMedia!.stats()).toMatchObject({ pending: 0, entries: 0, bytes: 0 })
    expect(() => context.runtime.snapshot()).toThrow('ADV_RUNTIME_NOT_INSTALLED')
    expect(context.runtime.program.value?.id).toBe('advjs:bootstrap')
    expect((window as Window & { $adv?: unknown }).$adv).not.toBe(context)
  })

  it('publishes the immutable program to Pinia once per install', async () => {
    const { context } = setup()
    const store = useAdvStore()
    await context.init()
    const first = store.program
    expect(first).toBeDefined()
    expect(Object.isFrozen(first?.chapters)).toBe(true)
    await context.runtime.start()
    await context.runtime.next()
    expect(store.program).toBe(first)
    expect(store.program).toBe(context.runtime.program.value)
    const input = structuredClone(first!)
    store.$syncRuntime(context.runtime.snapshot().state, undefined, Object.freeze(input))
    expect(store.program).not.toBe(input)
    expect(store.program?.chapters).not.toBe(input.chapters)
  })

  it('uses the configured rollback and media budgets on a new session', async () => {
    const { context } = setup(undefined, { maxCheckpoints: 1, preload: { type: 'chapter', budgetBytes: 0 } })
    expect(context.chapterMedia).toBeDefined()
    await context.init()
    await context.runtime.start()
    await context.runtime.next()
    const second = context.runtime.snapshot()
    await context.runtime.next()
    expect(context.runtime.snapshot().checkpoints).toHaveLength(1)
    await context.runtime.back()
    expect(context.runtime.snapshot().state).toEqual(second.state)
  })

  it('does not install a completed authoring compilation after its host request is cancelled', async () => {
    let resolveSource!: (value: any) => void
    const { context } = setup(() => new Promise((resolve) => {
      resolveSource = resolve
    }))
    const before = context.runtime.snapshot()
    let current = true
    const loading = context.init({ isCurrent: () => current })
    await vi.waitFor(() => expect(resolveSource).toBeTypeOf('function'))
    current = false
    resolveSource({ ok: true, status: 200, text: async () => '# Old draft\n\nMust not replace the current project.\n' })
    await loading
    expect(context.runtime.snapshot().state).toEqual(before.state)
    expect(context.store.program?.id).toBe('advjs:bootstrap')
  })

  it('reinitializes position, variables and history repeatedly without deleting saves or audio preferences', async () => {
    const { context, game } = setup()
    await context.init()
    await context.runtime.start()
    const opening = context.runtime.snapshot()
    context.$audio.setUserSettings({ buses: { music: { gain: 0.25 } } })
    for (let iteration = 0; iteration < 2; iteration++) {
      await context.runtime.next()
      const advanced = context.runtime.snapshot()
      advanced.state.variables.score = 42
      context.runtime.restore(advanced)
      await game.save({ kind: 'manual', index: 1 }, context.runtime.snapshot())
      expect(context.store.state.cursor).not.toEqual(opening.state.cursor)
      expect(context.runtime.snapshot().checkpoints.length).toBeGreaterThan(0)
      // The standalone page calls init() before start() for every new game.
      await context.init()
      await context.runtime.start()
      expect(context.store.state).toEqual(opening.state)
      expect(context.runtime.snapshot().checkpoints).toEqual([])
      expect(() => context.runtime.back()).toThrow('ADV_RUNTIME_NO_CHECKPOINT')
      expect(() => context.runtime.forward()).toThrow('ADV_RUNTIME_NO_FUTURE')
      expect(context.$audio.inspect().buses.music.gain).toBe(0.25)
      const saved = await game.read({ kind: 'manual', index: 1 })
      expect(saved?.snapshot.state.variables.score).toBe(42)
      expect(saved?.snapshot.state.cursor).toEqual(advanced.state.cursor)
      context.runtime.restore(saved!.snapshot)
      expect(context.store.state.variables.score).toBe(42)
      await context.init()
      await context.runtime.start()
      expect(context.store.state).toEqual(opening.state)
    }
  })

  it('does not carry story sound effects from the previous session into a fresh opening', async () => {
    const { context } = setup()
    await context.init()
    await context.runtime.start()
    await context.$audio.applyEffects([{ type: 'audio.sfx', payload: { assetId: 'sfx/old' } }], context.runtime.snapshot().state)
    expect(context.$audio.inspect().tracks.some(track => track.bus === 'sfx')).toBe(true)
    await context.init()
    await context.runtime.start()
    expect(context.$audio.inspect().tracks.filter(track => track.bus === 'sfx')).toEqual([])
  })

  it('ignores an earlier slow initialization after a newer game has already advanced', async () => {
    const first = Promise.withResolvers<{ ok: boolean, status: number, text: () => Promise<string> }>()
    const response = { ok: true, status: 200, text: async () => '# Opening {#opening}\n\nFirst line.\n\nSecond line.\n' }
    const fetcher = vi.fn().mockImplementationOnce(() => first.promise).mockResolvedValue(response)
    const { context } = setup(fetcher)
    const abandoned = context.init()
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
    await context.init()
    await context.runtime.start()
    await context.runtime.next()
    const current = context.runtime.snapshot()
    first.resolve(response)
    await abandoned
    expect(context.runtime.snapshot().state).toEqual(current.state)
    expect(context.runtime.snapshot().checkpoints).toEqual(current.checkpoints)
  })

  it.each(['auto', 'skip'])('clears %s and its pending timer without changing the saved delay preference', async (mode) => {
    const { context } = setup()
    if (mode === 'skip')
      useSettingsStore().storage.skip = 'all'
    await context.init()
    await context.runtime.start()
    vi.useFakeTimers()
    try {
      context.$auto.delay.value = 50
      context.$auto.skipInterval.value = 25
      if (mode === 'auto') {
        context.$auto.toggle()
        context.$auto.notifyPrintDone()
      }
      else {
        context.$auto.toggleSkip()
      }
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      await context.init()
      await context.runtime.start()
      const opening = context.runtime.snapshot().state
      await vi.advanceTimersByTimeAsync(500)
      expect(context.store.state).toEqual(opening)
      expect(context.$auto.enabled.value).toBe(false)
      expect(context.$auto.skipEnabled.value).toBe(false)
      expect(context.$auto.delay.value).toBe(50)
      expect(context.$auto.skipInterval.value).toBe(25)
    }
    finally {
      vi.useRealTimers()
    }
  })
})
