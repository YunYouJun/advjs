// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import JsonCode from '../../../docs/.vitepress/theme/components/JsonCode.vue'
import { formatJsonTokens, tokenizeJson } from '../../../docs/.vitepress/theme/utils/json-tokens'

const showcasePayload = {
  cursor: {
    chapterId: 'station',
    nodeId: 'node-12',
  },
  variables: {
    claimant: '',
    umbrellaStatus: 'waiting',
    waterRing: false,
  },
  shared: {
    umbrellaReturned: false,
    caseClosed: false,
  },
  trail: ['station', 'tag', 'wait'],
}

describe('json highlighting utility', () => {
  it('classifies keys, strings, numbers, booleans, null, and punctuation', () => {
    const sample = {
      key: 'value with "quote", 42, true, null: ok',
      empty: '',
      int: 7,
      neg: -3.5,
      sci: 1.5e-2,
      flag: true,
      off: false,
      nothing: null,
      list: ['a', 1],
    }
    const serialized = JSON.stringify(sample, null, 2)
    const lines = tokenizeJson(serialized)
    const allTokens = lines.flat()

    expect(lines.map(line => line.map(tok => tok.text).join('')).join('\n')).toBe(serialized)

    expect(allTokens).toContainEqual({ text: '"key"', kind: 'key' })
    expect(allTokens).toContainEqual({ text: ':', kind: 'muted' })
    expect(allTokens).toContainEqual({ text: '"value with \\"quote\\", 42, true, null: ok"', kind: 'str' })
    expect(allTokens).toContainEqual({ text: '""', kind: 'str' })
    expect(allTokens).toContainEqual({ text: '7', kind: 'num' })
    expect(allTokens).toContainEqual({ text: '-3.5', kind: 'num' })
    expect(allTokens).toContainEqual({ text: '0.015', kind: 'num' })
    expect(allTokens).toContainEqual({ text: 'true', kind: 'bool' })
    expect(allTokens).toContainEqual({ text: 'false', kind: 'bool' })
    expect(allTokens).toContainEqual({ text: 'null', kind: 'null' })
    expect(allTokens).toContainEqual({ text: '{', kind: 'muted' })
    expect(allTokens).toContainEqual({ text: '}', kind: 'muted' })
    expect(allTokens).toContainEqual({ text: '[', kind: 'muted' })
    expect(allTokens).toContainEqual({ text: ']', kind: 'muted' })
    expect(allTokens).toContainEqual({ text: ',', kind: 'muted' })
  })

  it('keeps scientific notation tokenized as a single num token', () => {
    const tokens = tokenizeJson('{"n": 1e+10}').flat()
    expect(tokens).toContainEqual({ text: '1e+10', kind: 'num' })
  })

  it('formats showcase payloads and handles undefined safely', () => {
    const lines = formatJsonTokens(showcasePayload)
    expect(lines.map(line => line.map(tok => tok.text).join('')).join('\n'))
      .toBe(JSON.stringify(showcasePayload, null, 2))
    expect(formatJsonTokens(undefined)).toEqual([])
  })
})

describe('json-code component', () => {
  it('renders highlighted token spans and preserves exact JSON text', () => {
    const payload = {
      ...showcasePayload,
      count: 3,
      note: null,
      done: true,
    }
    const wrapper = mount(JsonCode, {
      props: { value: payload },
    })

    expect(wrapper.text()).toBe(JSON.stringify(payload, null, 2))
    expect(wrapper.find('.t-key').text()).toBe('"cursor"')
    expect(wrapper.find('.t-str').text()).toBe('"station"')
    expect(wrapper.find('.t-bool').text()).toBe('false')
    expect(wrapper.find('.t-num').text()).toBe('3')
    expect(wrapper.find('.t-null').text()).toBe('null')
    expect(wrapper.find('.t-muted').text()).toBe('{')
  })

  it('updates reactively when value prop changes', async () => {
    const wrapper = mount(JsonCode, {
      props: { value: { waterRing: false } },
    })
    expect(wrapper.find('.t-bool').text()).toBe('false')

    await wrapper.setProps({ value: { waterRing: true, claimant: '1997-07' } })
    expect(wrapper.text()).toBe(JSON.stringify({ waterRing: true, claimant: '1997-07' }, null, 2))
    expect(wrapper.find('.t-bool').text()).toBe('true')
    expect(wrapper.find('.t-str').text()).toBe('"1997-07"')
  })
})
