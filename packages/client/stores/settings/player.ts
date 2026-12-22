import type { AdvGameConfig, PlayerPreferences, PlayerSettingField, PlayerSettingsSection, PlayerSettingsSnapshot } from '@advjs/types'
import type { Pinia } from 'pinia'
import type { createGameSettings } from './game'
import { acceptsPlayerSetting } from '@advjs/core'
import { useAudioStore } from '../audio'
import { useSettingsStore } from './index'

const buses = ['master', 'music', 'ambience', 'voice', 'sfx', 'ui'] as const
const choices = {
  font: ['xl', '2xl', '3xl', '4xl'],
  speed: ['slow', 'normal', 'fast', 'very_fast'],
  display: ['type', 'soft'],
  skip: ['read', 'all'],
  bar: ['always', 'auto', 'collapsed'],
  motion: ['full', 'reduced', 'none'],
} as const

export function createPlayerSettings(game: AdvGameConfig, t: (key: string) => string, custom?: ReturnType<typeof createGameSettings>, locale = () => 'en', pinia?: Pinia) {
  const settings = useSettingsStore(pinia)
  const audio = useAudioStore(pinia)
  function select(key: keyof typeof choices, title: string, prefix: string, labels?: string[]) {
    return {
      type: 'select' as const,
      key,
      label: t(title),
      options: choices[key].map((value, i) => ({ value, label: t(prefix + (labels?.[i] ?? value)) })),
    }
  }

  const channels = buses.map(bus => ({
    bus,
    enabled: { type: 'toggle', key: `${bus}.enabled`, label: '' } satisfies PlayerSettingField,
    gain: { type: 'slider', key: `${bus}.gain`, label: '', min: 0, max: 1, step: 0.05 } satisfies PlayerSettingField,
  }))

  function sections(): PlayerSettingsSection[] {
    return [{
      id: 'reading',
      title: t('settings.tabs.dialogue'),
      items: [
        select('font', 'settings.font_size', 'font_size.', ['small', 'normal', 'big', 'extra_large']),
        select('speed', 'settings.play_speed', 'play_speed.'),
        select('display', 'settings.display_mode', 'display_mode.'),
        select('skip', 'skipSettings.title', 'skipSettings.'),
        select('bar', 'barSettings.title', 'barSettings.'),
        select('motion', 'settings.motion', 'settings.motion_'),
      ],
    }, ...(custom?.sections(locale()) ?? []), {
      id: 'audio',
      title: t('settings.tabs.audio'),
      items: channels.flatMap(({ bus, enabled, gain }) => {
        const label = t(`settings.audio_${bus}`)
        return [{ ...enabled, label }, { ...gain, label }]
      }),
    }]
  }

  function values(inherit: boolean): PlayerPreferences {
    const { text, animation, skip, dialogBar } = settings.storage
    const result: PlayerPreferences = {
      font: text.curFontSize,
      speed: text.curSpeed,
      display: text.curDisplayMode,
      skip: skip ?? 'read',
      bar: dialogBar ?? 'always',
      motion: animation.motion ?? 'full',
    }
    for (const bus of buses) {
      const override = audio.settings.buses?.[bus]
      const defaults = game.audio?.mixer?.buses?.[bus]
      if (inherit || override?.gain !== undefined)
        result[`${bus}.gain`] = override?.gain ?? defaults?.gain ?? 1
      if (inherit || override?.muted !== undefined)
        result[`${bus}.enabled`] = !(override?.muted ?? defaults?.muted ?? false)
    }
    return Object.assign(result, inherit ? custom?.snapshot() : custom?.preferences())
  }

  function apply(patch: Record<string, unknown>) {
    custom?.apply(patch)
    const storage = settings.storage
    function choice<K extends keyof typeof choices>(key: K, write: (value: typeof choices[K][number]) => void) {
      const value = choices[key].find(v => v === patch[key])
      if (value !== undefined)
        write(value)
    }
    choice('font', value => storage.text.curFontSize = value)
    choice('speed', value => storage.text.curSpeed = value)
    choice('display', value => storage.text.curDisplayMode = value)
    choice('skip', value => storage.skip = value)
    choice('bar', value => storage.dialogBar = value)
    choice('motion', value => storage.animation.motion = value)
    for (const { bus, gain, enabled } of channels) {
      const level = patch[gain.key]
      const active = patch[enabled.key]
      if (typeof level === 'number' && acceptsPlayerSetting(gain, level))
        audio.setBus(bus, { gain: level })
      if (typeof active === 'boolean')
        audio.setBus(bus, { muted: !active })
    }
  }

  return {
    snapshot: (): PlayerSettingsSnapshot => ({ sections: sections(), values: values(true) }),
    preferences: () => values(false),
    // Include explicit choices equal to the game default, but never implicit mixer gains.
    current: () => ({ ...values(false), ...custom?.snapshot() }),
    declaration: () => custom?.declaration(),
    sharedKeys: () => custom?.sharedKeys() ?? [],
    scopePreferences() {
      settings.scopePreferences()
      audio.scopePreferences()
    },
    apply,
    reset() {
      settings.resetSettings()
      audio.reset()
      custom?.reset()
    },
  }
}
