import type { PlayerPreferences } from '@advjs/types'
import type { createPlayerSettings } from './player'
import { shallowRef, watch } from 'vue'

type Player = ReturnType<typeof createPlayerSettings>
const globalKey = 'advjs:settings:global:v1'

/** Both hosts persist sparse game overrides, never the resolved form. */
export function bindPreferences(player: Player, global: PlayerPreferences, local: PlayerPreferences, save: (overrides: PlayerPreferences, shared?: PlayerPreferences) => void) {
  const shared = shallowRef(global)
  const baseline = shallowRef<PlayerPreferences>({})

  function shareable(values: PlayerPreferences) {
    const keys = player.sharedKeys()
    return Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith('game.') || keys.includes(key)))
  }

  function reset() {
    player.reset()
    player.apply(shareable(shared.value))
    baseline.value = player.current()
  }

  function overrides() {
    return Object.fromEntries(Object.entries(player.current()).filter(([key, value]) => value !== baseline.value[key]))
  }

  reset()
  player.apply(local)
  const stop = watch(overrides, values => save(values))
  return {
    stop,
    reset,
    hasGlobal: () => Object.keys(shareable(shared.value)).length > 0,
    saveGlobal() {
      const current = player.current()
      shared.value = { ...shared.value, ...shareable(current) }
      baseline.value = { ...baseline.value, ...shareable(current) }
      save(overrides(), shared.value)
    },
  }
}

export function bindBrowserPreferences(player: Player, storage: Storage, identity: () => string) {
  function read(key: string): PlayerPreferences | undefined {
    try {
      const data = JSON.parse(storage.getItem(key) ?? 'null')
      if (data && typeof data === 'object' && !Array.isArray(data))
        return data
    }
    catch { /* A bad record must not prevent launch. */ }
  }
  function write(key: string, value: PlayerPreferences) {
    try {
      storage.setItem(key, JSON.stringify(value))
    }
    catch { /* Storage can be disabled by the browser. */ }
  }
  const previous = player.preferences()
  player.scopePreferences()
  const defaults = player.preferences()
  const legacy = Object.fromEntries(Object.entries(previous).filter(([key, value]) => defaults[key] !== value))
  const active = shallowRef<ReturnType<typeof bindPreferences>>()
  watch([identity, player.declaration], ([id], _, cleanup) => {
    const key = `advjs:settings:game:v1:${id}`
    active.value = bindPreferences(player, read(globalKey) ?? legacy, read(key) ?? {}, (local, shared) => {
      if (shared)
        write(globalKey, shared)
      write(key, local)
    })
    cleanup(active.value.stop)
  }, { immediate: true, flush: 'sync' })
  return {
    reset: () => active.value?.reset(),
    saveGlobal: () => active.value?.saveGlobal(),
    hasGlobal: () => active.value?.hasGlobal() ?? false,
  }
}
