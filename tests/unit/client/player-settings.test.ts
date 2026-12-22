// @vitest-environment jsdom

import type { AdvGameConfig } from '@advjs/types'
import { supportsNativeSettings } from '@advjs/core'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it } from 'vitest'
import { useAudioStore } from '../../../packages/client/stores/audio'
import { useSettingsStore } from '../../../packages/client/stores/settings'
import { createPlayerSettings } from '../../../packages/client/stores/settings/player'

const game = {
  audio: { assets: {}, mixer: { schemaVersion: 1, buses: { music: { gain: 0.33, muted: true } } } },
} as AdvGameConfig

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

it('only replaces the default panel when both ends support it', () => {
  expect(supportsNativeSettings(1)).toBe(true)
  expect(supportsNativeSettings(undefined)).toBe(false)
  expect(supportsNativeSettings(2)).toBe(false)
  expect(supportsNativeSettings(1, { renderer: 'web' })).toBe(false)
  expect(supportsNativeSettings(1, { renderer: 'custom' })).toBe(false)
  expect(supportsNativeSettings(1, { sections: [{ id: 'extra', title: 'Extra', items: [] }] })).toBe(false)
})

it('shares the client stores, restores overrides and inherits untouched mix settings', () => {
  const player = createPlayerSettings(game, key => key)
  const initial = player.snapshot()
  expect(initial.values).toMatchObject({ 'music.gain': 0.33, 'music.enabled': false, 'font': '2xl' })
  expect(player.preferences()).not.toHaveProperty(['music.gain'])
  expect(initial.sections.flatMap(group => group.items.map(item => item.key)).sort()).toEqual(Object.keys(initial.values).sort())
  player.apply({ 'font': '3xl', 'motion': 'none', 'music.enabled': true, 'voice.gain': 0.45 })
  expect(useSettingsStore().storage.text.curFontSize).toBe('3xl')
  expect(useAudioStore().settings.buses?.music).toEqual({ muted: false })
  const saved = player.preferences()
  player.reset()
  expect(player.snapshot()).toEqual(initial)
  player.apply(saved)
  expect(player.preferences()).toEqual(saved)
  expect(player.snapshot().values['music.gain']).toBe(0.33)
})

it('ignores foreign keys, stale enum choices, wrong types and invalid gain', () => {
  const player = createPlayerSettings(game, key => key)
  const initial = player.preferences()
  player.apply({ 'font': 'huge', 'skip': true, 'music.gain': -1, 'voice.gain': 2, 'ui.gain': Number.NaN, 'sfx.enabled': 1, 'play.mdUrl': 'foreign' })
  expect(player.preferences()).toEqual(initial)
  expect(useSettingsStore().storage.play.mdUrl).not.toBe('foreign')
})
