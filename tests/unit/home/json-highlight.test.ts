// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import JsonCode from '../../../docs/.vitepress/theme/components/JsonCode.vue'
import { formatJsonTokens, tokenizeJson, topLevelJsonKey } from '../../../docs/.vitepress/theme/utils/json-tokens'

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

  it('extracts only top-level object property keys matching the indent', () => {
    const lines = formatJsonTokens({
      cursor: {
        cursor: 'nested',
      },
      count: 1,
    })
    expect(lines.map(line => topLevelJsonKey(line))).toEqual([
      undefined,
      'cursor',
      undefined,
      undefined,
      'count',
      undefined,
    ])
    expect(topLevelJsonKey(lines[1], '')).toBeUndefined()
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

  it('supports plain mode without changing rendered text', () => {
    const wrapper = mount(JsonCode, {
      props: { value: { ok: true }, plain: true },
    })
    expect(wrapper.classes()).toContain('is-plain')
    expect(wrapper.text()).toBe(JSON.stringify({ ok: true }, null, 2))
  })

  it('highlights only matching top-level keys for Set and array highlightKeys', async () => {
    const value = {
      status: 'updated',
      nested: {
        status: 'inner',
      },
      count: 2,
    }
    const wrapper = mount(JsonCode, {
      props: { value, highlightKeys: new Set(['status']) },
    })

    expect(wrapper.text()).toBe(JSON.stringify(value, null, 2))
    const changed = wrapper.findAll('.adv-json-line.is-changed')
    expect(changed).toHaveLength(1)
    expect(changed[0].element.textContent).toBe('  "status": "updated",\n')

    await wrapper.setProps({ highlightKeys: ['count'] })
    const changedArray = wrapper.findAll('.adv-json-line.is-changed')
    expect(changedArray).toHaveLength(1)
    expect(changedArray[0].element.textContent).toBe('  "count": 2\n')
  })
})
