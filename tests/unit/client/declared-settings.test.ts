// @vitest-environment jsdom

import type { AdvGameConfig } from '@advjs/types'
import { localizeGameSettings, parseGameSettings, supportsNativeSettings } from '@advjs/core'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import DeclaredSettings from '../../../packages/client/components/menu/settings/DeclaredSettings.vue'
import { gameSettingComponents, useGameSettings } from '../../../packages/client/composables/useGameSettings'
import { injectionAdvContext } from '../../../packages/client/constants'
import { createGameSettings } from '../../../packages/client/stores/settings/game'
import { createPlayerSettings } from '../../../packages/client/stores/settings/player'
import { bindBrowserPreferences, bindPreferences } from '../../../packages/client/stores/settings/preferences'
import AdvCheckbox from '../../../themes/theme-default/components/ui/AdvCheckbox.vue'
import AdvSlider from '../../../themes/theme-default/components/ui/AdvSlider.vue'
import fixture from '../../fixtures/game-settings/adv.config'
import { mockResizeObserver } from '../../helpers/resize-observer'

beforeEach(mockResizeObserver)

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
})
afterEach(() => vi.unstubAllGlobals())

it('renders all controls on Web, shares the host snapshot, and switches labels without changing values', async () => {
  const gameSettings = createGameSettings(() => fixture.settings, () => 'first', localStorage)
  const locale = ref('en')
  const player = createPlayerSettings({ settings: fixture.settings } as AdvGameConfig, key => key, gameSettings, () => locale.value)
  expect(supportsNativeSettings(1, fixture.settings)).toBe(true)
  const wrapper = mount({
    components: { DeclaredSettings },
    setup: () => ({ gameSettings, locale, values: useGameSettings() }),
    template: '<DeclaredSettings :sections="gameSettings.sections(locale)" /><output>{{ values.hints }} {{ values.difficulty }} {{ values.shake }}</output>',
  }, {
    global: {
      provide: { [injectionAdvContext]: { gameSettings, $audio: { playUi() {} } } },
      components: { AdvCheckbox, AdvSlider },
      stubs: { AdvIcon: true },
    },
  })
  expect(wrapper.text()).toContain('Show hints')
  expect(wrapper.get('.i-ri-lightbulb-line').attributes('aria-hidden')).toBe('true')
  expect(wrapper.find('.i-ri-pulse-line').exists()).toBe(true)
  expect(player.preferences()).not.toHaveProperty(['game.hints'])
  await wrapper.get('[role="checkbox"]').trigger('click')
  expect(wrapper.find('legend .i-ri-bar-chart-fill').exists()).toBe(true)
  await wrapper.get('input[value="hard"]').setValue()
  await wrapper.get('input[type="number"]').setValue(8)
  expect(wrapper.get('output').text()).toBe('false hard 8')
  expect(player.preferences()).toMatchObject({ 'game.hints': false, 'game.difficulty': 'hard', 'game.shake': 8 })
  for (const [code, title, choice] of [['zh-CN', '剧情', '困难'], ['ja-JP', 'ストーリー', '難しい'], ['en-US', 'Story', 'Hard']] as const) {
    locale.value = code
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain(choice)
    expect(player.snapshot().sections.find(section => section.id === 'game.story')?.title).toBe(title)
    expect(player.snapshot().sections.find(section => section.id === 'game.story')?.items.map(field => field.icon)).toEqual(['hint', 'difficulty', 'shake'])
    expect(player.snapshot().values['game.difficulty']).toBe('hard')
  }
  player.apply({ 'game.shake': 7, 'game.hints': true, 'game.difficulty': 'missing' })
  expect(gameSettings.values).toEqual({ hints: true, difficulty: 'hard', shake: 7 })
  expect(createGameSettings(() => fixture.settings, () => 'first', localStorage).values.shake).toBe(7)
  expect(createGameSettings(() => fixture.settings, () => 'second', localStorage).values.shake).toBe(5)
  player.reset()
  expect(gameSettings.values).toEqual({ hints: true, difficulty: 'normal', shake: 5 })
  expect(localizeGameSettings(fixture.settings, 'de')[0]?.title).toBe('Story')
  wrapper.unmount()
})

it('rejects duplicate and unsafe keys, invalid defaults, ranges, options and translations', () => {
  const field = { type: 'toggle', key: 'test', label: 'Test', default: true }
  for (const items of [
    [field, field],
    [{ ...field, key: '__proto__' }],
    [{ ...field, key: 'music.gain' }],
    [{ ...field, label: { en: '' } }],
    [{ ...field, default: 1 }],
    [{ ...field, type: 'slider', min: 0, max: 1, step: 0, default: 0 }],
    [{ ...field, type: 'slider', min: 0, max: 1, step: 0.1, default: 0.15 }],
    [{ ...field, type: 'select', options: [{ value: 'a', label: 'A' }], default: 'b' }],
  ]) {
    expect(() => parseGameSettings({ sections: [{ title: 'Test', items }] })).toThrow('Invalid game setting')
  }
})

it('mounts only registered components and keeps hidden values after changing their dependency', async () => {
  const gameSettings = createGameSettings(() => fixture.settings, () => 'custom')
  const wrapper = mount({
    components: { DeclaredSettings },
    setup: () => ({ gameSettings }),
    template: '<DeclaredSettings :sections="gameSettings.sections(\'ja\')" />',
  }, {
    global: {
      provide: {
        [injectionAdvContext]: { gameSettings, $audio: { playUi() {} } },
        [gameSettingComponents]: {
          DifficultyPicker: {
            props: ['field', 'modelValue'],
            emits: ['update:modelValue'],
            template: '<button id="custom" @click="$emit(\'update:modelValue\', \'hard\')">{{ field.label }} {{ modelValue }}</button>',
          },
        },
      },
      components: { AdvCheckbox, AdvSlider },
      stubs: { AdvIcon: true },
    },
  })
  const toggle = () => wrapper.get('[role="checkbox"]').trigger('click')
  expect(wrapper.find('#custom').exists()).toBe(false)
  await toggle()
  expect(wrapper.get('#custom').text()).toBe('難易度 normal')
  await wrapper.get('#custom').trigger('click')
  await toggle()
  expect(wrapper.find('#custom').exists()).toBe(false)
  await toggle()
  expect(wrapper.get('#custom').text()).toBe('難易度 hard')
  wrapper.unmount()
})

it('checks dependencies and component names before exporting a form', () => {
  const parent = { type: 'toggle', key: 'first', label: 'Test', default: true }
  for (const extra of [
    { component: '../untrusted.vue' },
    { icon: 'unknown-icon' },
    { global: 'true' },
    { visibleWhen: { key: 'second', equals: false } },
    { visibleWhen: { key: 'first', equals: 'false' } },
    { visibleWhen: { key: 'missing', equals: true } },
  ]) {
    expect(() => parseGameSettings({ sections: [{ title: 'A', items: [parent, { ...parent, key: 'second', ...extra }] }] })).toThrow('Invalid game setting')
  }
})

it('shares opted-in values, keeps private fields local and overrides globals even with a game default', async () => {
  function open(id: string) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const custom = createGameSettings(() => fixture.settings, () => id)
    const player = createPlayerSettings({ settings: fixture.settings } as AdvGameConfig, key => key, custom)
    const actions = bindBrowserPreferences(player, localStorage, () => id)
    return { ...player, ...actions }
  }
  const first = open('first')
  first.apply({ 'game.hints': false, 'game.difficulty': 'hard', 'font': '3xl', 'music.gain': 0.35 })
  first.saveGlobal()
  await nextTick()
  expect(JSON.parse(localStorage.getItem('advjs:settings:game:v1:first')!)).toEqual({ 'game.difficulty': 'hard' })
  const second = open('second')
  expect(second.current()).toMatchObject({ 'game.hints': false, 'game.difficulty': 'normal', 'font': '3xl', 'music.gain': 0.35 })
  second.apply({ 'game.hints': true, 'font': '2xl', 'music.gain': 1 })
  await nextTick()
  expect(open('first').current()).toMatchObject({ 'game.hints': false, 'game.difficulty': 'hard', 'font': '3xl', 'music.gain': 0.35 })
  const reopened = open('second')
  expect(reopened.current()).toMatchObject({ 'game.hints': true, 'font': '2xl', 'music.gain': 1 })
  reopened.reset()
  await nextTick()
  expect(open('second').current()).toMatchObject({ 'game.hints': false, 'font': '3xl', 'music.gain': 0.35 })
  expect(JSON.parse(localStorage.getItem('advjs:settings:game:v1:second')!)).toEqual({})
})

it('validates host globals against the current game and does not publish unrelated private values', async () => {
  const custom = createGameSettings(() => fixture.settings, () => 'offline')
  const player = createPlayerSettings({ settings: fixture.settings } as AdvGameConfig, key => key, custom)
  const save = vi.fn()
  const actions = bindPreferences(player, {
    'game.hints': 'wrong type',
    'game.difficulty': 'hard',
    'game.anotherTitle': true,
    'speed': 'slow',
  }, { 'game.hints': false }, save)
  expect(player.current()).toMatchObject({ 'game.difficulty': 'normal', 'game.hints': false, 'speed': 'slow' })
  actions.reset()
  await nextTick()
  expect(player.current()['game.hints']).toBe(true)
  expect(save).toHaveBeenLastCalledWith({})
  actions.saveGlobal()
  expect(save).toHaveBeenLastCalledWith({}, expect.objectContaining({ 'game.hints': true, 'game.anotherTitle': true, 'game.difficulty': 'hard' }))
  actions.stop()
})

it('reapplies saved values when the browser reloads declarations under the same game ID', async () => {
  const source = ref(fixture.settings)
  const custom = createGameSettings(() => source.value, () => 'same')
  const player = createPlayerSettings({} as AdvGameConfig, key => key, custom)
  bindBrowserPreferences(player, localStorage, () => 'same')
  player.apply({ 'game.hints': false, 'game.shake': 2 })
  await nextTick()
  source.value = { ...fixture.settings }
  await nextTick()
  expect(custom.values).toMatchObject({ hints: false, shake: 2 })
})
