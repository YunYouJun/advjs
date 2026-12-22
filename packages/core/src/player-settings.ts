import type { GameSettingDeclaration, GameSettingsConfig, GameSettingText, PlayerPreferences, PlayerSettingField, PlayerSettingsSection, PlayerSettingValue } from '@advjs/types'
import { gameSettingIcons } from '@advjs/types'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function check(valid: unknown, path: string): asserts valid {
  if (!valid)
    throw new Error(`Invalid game setting: ${path}`)
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function label(value: unknown, path: string): GameSettingText {
  if (nonempty(value))
    return value
  check(record(value) && Object.keys(value).length && Object.entries(value).every(([lang, text]) =>
    ['en', 'zh-CN', 'zh', 'ja'].includes(lang) && nonempty(text)), path)
  return value
}

function validStep(value: number, min: number, step: number) {
  const ticks = (value - min) / step
  return Number.isSafeInteger(Math.round(ticks)) && Math.abs(ticks - Math.round(ticks)) < 1e-7
}

export function acceptsPlayerSetting(field: PlayerSettingField | GameSettingDeclaration, value: unknown): value is PlayerSettingValue {
  switch (field.type) {
    case 'select': return field.options.some(option => option.value === value)
    case 'toggle': return typeof value === 'boolean'
    case 'slider': return typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max
      && (!('default' in field) || validStep(value, field.min, field.step))
  }
}

function parseField(item: unknown, keys: Map<string, GameSettingDeclaration>, path: string): GameSettingDeclaration {
  check(record(item) && nonempty(item.key) && /^[a-z][\w-]*$/iu.test(item.key)
    && !Object.hasOwn(Object.prototype, item.key) && !keys.has(item.key), `${path}.key (missing, reserved or duplicate)`)
  const { component, global, visibleWhen } = item
  const icon = gameSettingIcons.find(name => name === item.icon)
  check(item.icon === undefined || icon, `${path}.icon`)
  check(component === undefined || (nonempty(component) && /^[a-z][\w-]*$/iu.test(component)), `${path}.component`)
  check(global === undefined || typeof global === 'boolean', `${path}.global`)
  const base: Pick<GameSettingDeclaration, 'key' | 'label' | 'icon' | 'component' | 'global' | 'visibleWhen'> = {
    key: item.key,
    label: label(item.label, `${path}.label`),
    ...(icon && { icon }),
    ...(component && { component }),
    ...(global && { global }),
  }
  if (visibleWhen !== undefined) {
    check(record(visibleWhen) && nonempty(visibleWhen.key), `${path}.visibleWhen.key`)
    const dependency = keys.get(visibleWhen.key)
    check(dependency && acceptsPlayerSetting(dependency, visibleWhen.equals), `${path}.visibleWhen (expected earlier field and valid value)`)
    base.visibleWhen = { key: dependency.key, equals: visibleWhen.equals }
  }
  const { type, default: initial, min, max, step } = item
  if (type === 'toggle') {
    check(typeof initial === 'boolean', `${path}.default`)
    return { ...base, type, default: initial }
  }
  if (type === 'slider') {
    check(typeof min === 'number' && typeof max === 'number' && typeof step === 'number'
      && [min, max, step].every(Number.isFinite) && min < max && step > 0 && step <= max - min
      && validStep(max, min, step), `${path}.range`)
    check(typeof initial === 'number' && initial >= min && initial <= max && validStep(initial, min, step), `${path}.default`)
    return { ...base, type, min, max, step, default: initial }
  }
  check(type === 'select' && Array.isArray(item.options), `${path}.type/options`)
  const seen = new Set<string>()
  const options = item.options.map((option, i) => {
    check(record(option) && nonempty(option.value) && !seen.has(option.value), `${path}.options[${i}].value`)
    seen.add(option.value)
    return { value: option.value, label: label(option.label, `${path}.options[${i}].label`) }
  })
  check(typeof initial === 'string' && seen.has(initial), `${path}.default`)
  return { ...base, type, default: initial, options }
}

/** Rebuild a data-only allowlist, never forward arbitrary author properties. */
export function parseGameSettings(input: unknown): GameSettingsConfig | undefined {
  if (input === undefined)
    return
  check(record(input), 'settings')
  const { renderer, sections = [] } = input
  check(renderer === undefined || renderer === 'auto' || renderer === 'web' || renderer === 'custom', 'renderer')
  check(Array.isArray(sections), 'sections')
  const ids = new Set<string>()
  const keys = new Map<string, GameSettingDeclaration>()
  return {
    ...(renderer && { renderer }),
    sections: sections.map((section, index) => {
      const path = `sections[${index}]`
      check(record(section) && Array.isArray(section.items) && section.items.length, path)
      const id = section.id ?? String(index)
      check(nonempty(id) && !ids.has(id), `${path}.id`)
      ids.add(id)
      return {
        id,
        title: label(section.title, `${path}.title`),
        items: section.items.map((item, i) => {
          const field = parseField(item, keys, `${path}.items[${i}]`)
          keys.set(field.key, field)
          return field
        }),
      }
    }),
  }
}

export function localizeGameSettings(settings: GameSettingsConfig | undefined, locale: string, values?: PlayerPreferences): PlayerSettingsSection[] {
  const language = locale.toLowerCase().split(/[-_]/u)[0]
  function text(value: GameSettingText) {
    if (typeof value === 'string')
      return value
    const preferred = language === 'zh' ? value['zh-CN'] ?? value.zh : language === 'ja' ? value.ja : value.en
    return preferred ?? value.en ?? value['zh-CN'] ?? value.zh ?? value.ja ?? ''
  }
  const visible = new Set<string>()
  return (settings?.sections ?? []).map((section, index) => ({
    id: `game.${section.id ?? index}`,
    title: text(section.title),
    items: section.items.filter(({ key, visibleWhen }) => {
      if (values && visibleWhen && (!visible.has(visibleWhen.key) || values[visibleWhen.key] !== visibleWhen.equals))
        return false
      visible.add(key)
      return true
    }).map((item): PlayerSettingField => {
      const base = {
        key: `game.${item.key}`,
        label: text(item.label),
        ...(item.icon && { icon: item.icon }),
        ...(item.component && { component: item.component }),
      }
      switch (item.type) {
        case 'select': return { ...base, type: item.type, options: item.options.map(o => ({ value: o.value, label: text(o.label) })) }
        case 'slider': return { ...base, type: item.type, min: item.min, max: item.max, step: item.step }
        default: return { ...base, type: item.type }
      }
    }),
  })).filter(section => section.items.length)
}

export function supportsNativeSettings(version: unknown, settings?: GameSettingsConfig) {
  if (version !== 1 || (settings?.renderer ?? 'auto') !== 'auto')
    return false
  try {
    parseGameSettings(settings)
    return true
  }
  catch { return false }
}
