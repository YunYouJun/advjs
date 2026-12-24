// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { stories } from '../../../docs/.vitepress/theme/components/home/data/skins'
import { useStoryPlayer } from '../../../docs/.vitepress/theme/composables/player'

let unmount: () => void

async function observatory(reduced = false) {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const story = shallowRef(stories.scifi)
  const active = ref(false)
  let player!: ReturnType<typeof useStoryPlayer>
  const app = createApp({
    setup() {
      player = useStoryPlayer(story, active)
      player.auto.value = false
      return () => h('div')
    },
  })
  app.mount(document.createElement('div'))
  unmount = () => app.unmount()
  await player.jump({ chapterId: 'watch', nodeId: 'observe' })
  return { player, story, active }
}

afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('script demo feedback', () => {
  it('locks input during confirmation and expires both feedback timers', async () => {
    const { player } = await observatory()
    const [first, second, locked] = player.choices.value
    await player.choose(locked)
    expect(player.selectingId.value).toBeNull()
    const result = player.choose(second)
    await player.choose(first)
    expect(player.choiceClass(first)['is-fading']).toBe(true)
    expect(player.choiceClass(second)['is-selected']).toBe(true)
    await vi.advanceTimersByTimeAsync(219)
    expect(player.variables.value.civilizationLevel).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await result
    expect(player.variables.value.civilizationLevel).toBe(2)
    expect(player.pulseRole.value).toBe('narration')
    expect(player.recentChanges.value).toEqual(['civilizationLevel +1'])
    await vi.advanceTimersByTimeAsync(360)
    expect(player.pulseRole.value).toBeNull()
    await vi.advanceTimersByTimeAsync(1440)
    expect(player.recentChanges.value).toEqual([])
  })

  it('cancels a pending choice when switching stories', async () => {
    const { player, story } = await observatory()
    const result = player.choose(player.choices.value[0])
    story.value = stories.book
    await nextTick()
    await result
    expect(player.selectingId.value).toBeNull()
    expect(player.lastChoice.value).toBeUndefined()
    expect(player.pulseRole.value).toBeNull()
  })

  it('skips confirmation and pulses for reduced motion', async () => {
    const { player } = await observatory(true)
    await player.choose(player.choices.value[0])
    expect(player.variables.value.observationCount).toBe(1)
    expect(player.pulseRole.value).toBeNull()
  })

  it('distinguishes a scoped Alt preview from pinned X-Ray and releases on blur', async () => {
    const { player, active } = await observatory()
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt' }))
    press()
    expect(player.xrayActive.value).toBe(false)
    active.value = true
    press()
    expect(player.xrayActive.value).toBe(true)
    window.dispatchEvent(new Event('blur'))
    expect(player.xrayActive.value).toBe(false)
    player.toggleXray()
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }))
    expect(player.xrayActive.value).toBe(true)
  })
})
