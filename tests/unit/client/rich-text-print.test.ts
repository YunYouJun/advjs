// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrintWords from '../../../packages/client/components/animation/PrintWords.vue'
import { buildRichTextNodes, validateInlineCues, validateInlineMarks } from '../../../packages/client/utils/rich-text'

const wrappers: ReturnType<typeof mount>[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
})

describe('rich-text utilities and PrintWords scheduler', () => {
  it('validates untrusted marks and cues defensively without splitting surrogate pairs', () => {
    const emoji = 'A🌙B'
    expect(validateInlineMarks([
      { type: 'strong', start: 1, end: 2 }, // splits surrogate pair
      { type: 'strong', start: 1, end: 3 }, // valid emoji range
      { type: 'ruby', start: 0, end: 1, annotation: 'a' },
      { type: 'ruby', start: 0, end: 1, annotation: 'overlap' },
      { type: 'tone', role: 'unknown', start: 0, end: 1 },
    ], emoji)).toEqual([
      { type: 'strong', start: 1, end: 3 },
      { type: 'ruby', start: 0, end: 1, annotation: 'a' },
    ])

    expect(validateInlineCues([
      { type: 'wait', at: 2, durationMs: 500 }, // splits surrogate pair
      { type: 'wait', at: 3, durationMs: 500 },
      { type: 'wait', at: 3, durationMs: 10 }, // below min
      { type: 'speed', at: 0, rate: 'fast' },
    ], emoji)).toEqual([
      { type: 'speed', at: 0, rate: 'fast' },
      { type: 'wait', at: 3, durationMs: 500 },
    ])
  })

  it('keeps ruby and glossary elements as single stable semantic containers', () => {
    const text = '看星海[Sky]'
    const nodes = buildRichTextNodes(text, {
      marks: [
        { type: 'strong', start: 1, end: 3 },
        { type: 'ruby', start: 1, end: 3, annotation: 'せいかい' },
      ],
      glossary: [{
        identifier: 'sky',
        label: '[Sky]',
        definition: '蓝天',
        start: 3,
        end: 8,
      }],
    })
    expect(nodes.filter(n => n.kind === 'ruby')).toHaveLength(1)
    expect(nodes.filter(n => n.kind === 'glossary')).toHaveLength(1)
  })

  it('honors wait cues, speed changes, reduced/none motion and voiceHighlight skipping', async () => {
    const wrapper = mount(PrintWords, {
      props: {
        words: '甲乙丙',
        typeInterval: 50,
        cues: [{ type: 'wait', at: 1, durationMs: 400 }],
      },
    })
    wrappers.push(wrapper)

    await vi.advanceTimersByTimeAsync(50)
    expect(wrapper.emitted('end')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(200)
    expect(wrapper.emitted('end')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.emitted('end')).toHaveLength(1)

    const reduced = mount(PrintWords, {
      props: {
        words: '甲乙',
        typeInterval: 20,
        motion: 'reduced',
        cues: [{ type: 'wait', at: 1, durationMs: 2000 }],
      },
    })
    wrappers.push(reduced)
    await vi.advanceTimersByTimeAsync(200)
    expect(reduced.emitted('end')).toHaveLength(1)

    const instant = mount(PrintWords, {
      props: {
        words: '甲乙',
        motion: 'none',
        cues: [{ type: 'wait', at: 1, durationMs: 2000 }],
      },
    })
    wrappers.push(instant)
    expect(instant.emitted('end')).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('emits zero end events on unmount during a wait cue and renders native ruby', async () => {
    const wrapper = mount(PrintWords, {
      props: {
        words: '星海',
        typeInterval: 20,
        marks: [{ type: 'ruby', start: 0, end: 2, annotation: 'せいかい' }],
        cues: [{ type: 'wait', at: 1, durationMs: 1000 }],
      },
    })
    expect(wrapper.findAll('ruby')).toHaveLength(1)
    expect(wrapper.find('rt').text()).toBe('せいかい')
    await vi.advanceTimersByTimeAsync(30)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(2000)
    expect(wrapper.emitted('end')).toBeUndefined()
  })

  it('skips past wait cues when voiceHighlight advances ahead', async () => {
    const wrapper = mount(PrintWords, {
      props: {
        words: '一二三',
        typeInterval: 50,
        cues: [{ type: 'wait', at: 1, durationMs: 3000 }],
      },
    })
    wrappers.push(wrapper)
    await vi.advanceTimersByTimeAsync(50)
    expect(wrapper.emitted('end')).toBeUndefined()
    await wrapper.setProps({ highlight: { text: '一二三', unit: { start: 2, end: 3 } } })
    expect(wrapper.emitted('end')).toHaveLength(1)
  })

  it('builds 150k-character plain text without stack overflow and keeps waits on lagging voice highlights', async () => {
    const huge = 'a'.repeat(150_000)
    const nodes = buildRichTextNodes(huge)
    expect(nodes).toHaveLength(150_000)

    const wrapper = mount(PrintWords, {
      props: {
        words: '一二三',
        typeInterval: 50,
        cues: [{ type: 'wait', at: 1, durationMs: 3000 }],
      },
    })
    wrappers.push(wrapper)
    await vi.advanceTimersByTimeAsync(50)
    await wrapper.setProps({ highlight: { text: '一二三', unit: { start: 0, end: 1 } } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('end')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(2200)
    expect(wrapper.emitted('end')).toHaveLength(1)
  })
})
