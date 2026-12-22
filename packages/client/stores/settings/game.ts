import type { GameSettingDeclaration, GameSettingsConfig, PlayerPreferences } from '@advjs/types'
import { acceptsPlayerSetting, localizeGameSettings, parseGameSettings } from '@advjs/core'
import { computed, reactive, readonly, watch } from 'vue'

/** One instance per player. Only explicitly changed values are persisted. */
export function createGameSettings(source: () => GameSettingsConfig | undefined, identity: () => string, storage?: Storage) {
  const values = reactive<PlayerPreferences>({})
  const config = computed(() => parseGameSettings(source()))
  let storageKey = ''
  let fields = new Map<string, GameSettingDeclaration>()

  function preferences() {
    const result: PlayerPreferences = {}
    for (const [key, field] of fields) {
      if (values[key] !== field.default)
        result[`game.${key}`] = values[key]!
    }
    return result
  }

  function save() {
    if (!storage || !fields.size)
      return
    try {
      storage.setItem(storageKey, JSON.stringify(preferences()))
    }
    catch { /* The player remains usable with storage disabled. */ }
  }

  function apply(patch: Record<string, unknown>, persist = true) {
    for (const [key, field] of fields) {
      const value = patch[`game.${key}`]
      if (acceptsPlayerSetting(field, value))
        values[key] = value
    }
    if (persist)
      save()
  }

  watch([config, identity], ([declaration, id]) => {
    fields = new Map(declaration?.sections?.flatMap(section => section.items.map(item => [item.key, item] as const)))
    storageKey = `advjs:settings:game:v1:${id}`
    for (const key of Object.keys(values))
      delete values[key]
    for (const [key, field] of fields)
      values[key] = field.default
    if (storage && fields.size) {
      try {
        const raw = storage.getItem(storageKey)
        if (raw)
          apply(JSON.parse(raw), false)
      }
      catch { /* Invalid records never replace declared defaults. */ }
    }
  }, { immediate: true, flush: 'sync' })

  return {
    declaration: () => config.value,
    values: readonly(values),
    sections(locale: string) {
      return localizeGameSettings(config.value, locale, values)
    },
    snapshot: () => Object.fromEntries(Object.entries(values).map(([key, value]) => [`game.${key}`, value])),
    sharedKeys: () => [...fields.values()].filter(field => field.global).map(field => `game.${field.key}`),
    preferences,
    apply,
    reset() {
      for (const [key, field] of fields)
        values[key] = field.default
      save()
    },
  }
}
