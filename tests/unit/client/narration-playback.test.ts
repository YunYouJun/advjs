// @vitest-environment jsdom

import type { RuntimeNode } from '@advjs/types'
import type { AdvContext } from '../../../packages/client/types'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import AdvBlack from '../../../packages/client/components/adv/AdvBlack.vue'
import PrintWords from '../../../packages/client/components/animation/PrintWords.vue'
import { useAdvAuto } from '../../../packages/client/composables/useAdvAuto'

const { next, notifyPrintDone } = vi.hoisted(() => ({ next: vi.fn(), notifyPrintDone: vi.fn() }))
const voiceHighlight = shallowRef<{ lineId: string, text: string, unit?: { start: number, end: number } }>()
const app = { showGlossary: false, glossaryTerm: undefined as unknown }
vi.mock('@advjs/client', () => ({
  useAdvContext: () => ({ $adv: { runtime: { next }, $auto: { notifyPrintDone }, $audio: { voiceHighlight } } }),
  useAppStore: () => app,
  useSettingsStore: () => ({ storage: { text: { curFontSize: 'normal' } } }),
}))

let wrapper: ReturnType<typeof mount>
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  voiceHighlight.value = undefined
})
afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
})

function node(text: string): RuntimeNode {
  return { id: 'narration', kind: 'narration', data: { text, lineId: 'narration-line' } }
}

function render(text: string) {
  wrapper = mount(AdvBlack, { props: { node: node(text) }, global: { components: { PrintWords } } })
  return wrapper
}

it('maps real voice offsets across narration lines and reveals the spoken sentence', async () => {
  render('你好\n世界')
  voiceHighlight.value = { lineId: 'narration-line', text: '你好\n世界', unit: { start: 3, end: 4 } }
  await nextTick()
  expect(wrapper.find('[data-voice-active]').text()).toBe('世')
  voiceHighlight.value = undefined
  await nextTick()
  expect(wrapper.findAll('[data-voice-active]')).toHaveLength(0)
})

it('waits for the whole narration node, including empty lines, before notifying once', async () => {
  render('AB\n\nCDE')
  await nextTick()
  expect(wrapper.findAllComponents(PrintWords)).toHaveLength(1)
  expect(notifyPrintDone).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(100)
  expect(notifyPrintDone).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(249)
  expect(notifyPrintDone).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5000)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('manually reveals the full narration and only advances on the next click', async () => {
  render('ABCD\n\nEFGH')
  await vi.advanceTimersByTimeAsync(50)
  await wrapper.trigger('click')
  expect(wrapper.findAllComponents(PrintWords)).toHaveLength(1)
  expect(wrapper.findAll('.invisible')).toHaveLength(0)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  expect(next).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  await vi.advanceTimersByTimeAsync(5000)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  await wrapper.trigger('click')
  expect(next).toHaveBeenCalledOnce()
})

it('can reveal everything immediately on first click', async () => {
  render('first\nsecond')
  await wrapper.trigger('click')
  expect(wrapper.findAllComponents(PrintWords)).toHaveLength(1)
  expect(wrapper.findAll('.invisible')).toHaveLength(0)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('blocks subsequent narration lines during an inline wait cue on an earlier line', async () => {
  const withCue: RuntimeNode = {
    id: 'narration-wait',
    kind: 'narration',
    data: { text: '一\n二', cues: [{ type: 'wait', at: 1, durationMs: 500 }] },
  }
  wrapper = mount(AdvBlack, { props: { node: withCue }, global: { components: { PrintWords } } })
  await vi.advanceTimersByTimeAsync(400)
  expect(notifyPrintDone).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(250)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
})

it.each(['', '\n\n'])('completes an empty narration %j exactly once', async (text) => {
  render(text)
  await vi.advanceTimersByTimeAsync(100)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels both active typing and pending sentence starts on unmount', async () => {
  render('first\nsecond')
  await vi.advanceTimersByTimeAsync(50)
  expect(vi.getTimerCount()).toBeGreaterThan(0)
  wrapper.unmount()
  expect(vi.getTimerCount()).toBe(0)
  await vi.advanceTimersByTimeAsync(5000)
  expect(notifyPrintDone).not.toHaveBeenCalled()
})

it('restarts a restored same-node narration and ignores the old sentence timers', async () => {
  render('AB\nCDEFG')
  await vi.advanceTimersByTimeAsync(175)
  await wrapper.setProps({ node: node('AB\nCDEFG') })
  await vi.advanceTimersByTimeAsync(399)
  expect(notifyPrintDone).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(notifyPrintDone).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('starts the auto delay only after the whole narration has finished', async () => {
  const scope = effectScope()
  const auto = scope.run(() => useAdvAuto({
    store: { current: node('AB\n\nCDE'), state: { status: 'playing' } },
    runtime: { next },
    $audio: { voicePlaying: shallowRef(false), stopVoice: vi.fn() },
  } as unknown as AdvContext))!
  next.mockResolvedValue(undefined)
  auto.delay.value = 2000
  notifyPrintDone.mockImplementation(auto.notifyPrintDone)
  try {
    auto.toggle()
    render('AB\n\nCDE')
    await vi.advanceTimersByTimeAsync(2349)
    expect(notifyPrintDone).toHaveBeenCalledOnce()
    expect(next).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(next).toHaveBeenCalledOnce()
  }
  finally {
    scope.stop()
    notifyPrintDone.mockReset()
  }
})
