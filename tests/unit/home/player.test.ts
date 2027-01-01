// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { loadStory, nextStory } from '../../../docs/.vitepress/theme/components/home/data/skins'
import { useStoryPlayer } from '../../../docs/.vitepress/theme/composables/player'

let unmount: () => void

async function observatory(reduced = false) {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const story = shallowRef(await loadStory('scifi'))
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
  it('holds the ending, offers a related story and resets state on replay', async () => {
    const { player, active, story } = await observatory(true)
    story.value = await loadStory('tram')
    await nextTick()
    active.value = true
    await vi.advanceTimersByTimeAsync(1800)
    expect(player.current.value.kind).toBe('narration')
    await player.jump({ chapterId: 'clock', nodeId: 'observatory' })
    player.typed.value = true
    player.auto.value = true
    await vi.advanceTimersByTimeAsync(10000)
    expect(player.ended.value).toBe(true)
    expect(nextStory('tram', player.trail.value.at(-1))).toBe('scifi')
    expect(player.said.value?.text).toContain('望远镜')
    await player.next()
    expect(player.ended.value).toBe(true)
    await player.replay()
    expect(player.ended.value).toBe(false)
    expect(player.history.value).toEqual([])
    expect(player.currentId.value).toBe('start')
  })

  it('restores the choice, dialogue and visited anchors without keeping later actions', async () => {
    const { player } = await observatory(true)
    await player.choose(player.choices.value[0])
    const line = player.said.value!.text
    player.typed.value = true
    await player.next()
    const snapshot = player.save()
    await player.choose(player.choices.value[0])
    await player.replay()
    expect(player.load(snapshot)).toBe(true)
    expect(player.variables.value.observationCount).toBe(1)
    expect(player.said.value?.text).toBe(line)
    expect(player.trail.value.at(-1)).toBe('record')
    expect(player.choices.value).toHaveLength(1)
    expect(player.trace().at(-1)?.command).toBe('restore')
  })

  it('stops fast-forward at the next choice without selecting it', async () => {
    const { player, active } = await observatory(true)
    active.value = true
    await player.choose(player.choices.value[0])
    player.skipping.value = true
    player.typed.value = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(player.skipping.value).toBe(false)
    expect(player.choices.value).toHaveLength(1)
    expect(player.variables.value.observationCount).toBe(1)
  })

  it('restores a pending dial and branches on the channel submitted to the plugin', async () => {
    const { player } = await observatory(true)
    await player.choose(player.choices.value[1])
    player.typed.value = true
    await player.next()
    await player.choose(player.choices.value[0])
    await player.choose(player.choices.value[1])
    expect(player.activity.value?.type).toBe('observatory/calibrate')
    const snapshot = player.save()
    await player.next()
    expect(player.activity.value).toBeTruthy()
    await player.calibrate(3)
    expect(player.variables.value.aligned).toBe(false)
    expect(player.said.value?.text).toContain('天文台')
    player.load(snapshot)
    expect(player.activity.value?.type).toBe('observatory/calibrate')
    await player.calibrate(7)
    expect(player.variables.value.aligned).toBe(true)
    expect(player.said.value?.text).toContain('小云的报站声')
  })

  it('clears acquired attributes when replaying a story', async () => {
    const { player } = await observatory(true)
    await player.choose(player.choices.value[0])
    expect(player.variables.value.observationCount).toBe(1)
    await player.replay()
    expect(player.variables.value.observationCount).toBe(0)
    expect(player.lastChoice.value).toBeUndefined()
  })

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
    story.value = await loadStory('book')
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

  it('advances past unfinished text via step() and pauses skipping when autoPaused', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const story = shallowRef(await loadStory('tram'))
    const active = ref(true)
    const autoPaused = ref(false)
    let player!: ReturnType<typeof useStoryPlayer>
    const app = createApp({
      setup() {
        player = useStoryPlayer(story, active, undefined, { autoPaused })
        player.auto.value = false
        return () => h('div')
      },
    })
    app.mount(document.createElement('div'))
    unmount = () => app.unmount()
    await player.jump({ chapterId: 'tram', nodeId: 'node-1' })
    expect(player.typed.value).toBe(false)
    await player.step()
    expect(player.currentId.value).not.toBe('node-1')
    player.typed.value = true
    autoPaused.value = true
    const pausedAt = player.currentId.value
    player.skipping.value = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(player.currentId.value).toBe(pausedAt)
    autoPaused.value = false
    await vi.advanceTimersByTimeAsync(300)
    expect(player.currentId.value).not.toBe(pausedAt)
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

  it('clears ended status when jumping back into a finished story', async () => {
    const { player, story, active } = await observatory(true)
    story.value = await loadStory('tram')
    await nextTick()
    active.value = true
    await player.jump({ chapterId: 'clock', nodeId: 'observatory' })
    player.typed.value = true
    player.auto.value = true
    await vi.advanceTimersByTimeAsync(10000)
    expect(player.ended.value).toBe(true)

    await player.jump({ chapterId: 'clock', nodeId: 'clock' })
    expect(player.ended.value).toBe(false)
    expect(player.currentId.value).not.toBe('observatory')
    const landed = player.currentId.value
    await player.step()
    expect(player.currentId.value).not.toBe(landed)
  })

  it('clears pending activity when jumping away from an active plugin prompt', async () => {
    const { player } = await observatory(true)
    await player.choose(player.choices.value[1])
    player.typed.value = true
    await player.next()
    await player.choose(player.choices.value[0])
    await player.choose(player.choices.value[1])
    expect(player.activity.value?.type).toBe('observatory/calibrate')

    await player.jump({ chapterId: 'watch', nodeId: 'observe' })
    expect(player.activity.value).toBeUndefined()
    expect(player.choices.value.length).toBeGreaterThan(0)
  })
})
