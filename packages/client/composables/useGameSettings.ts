import type { Component, InjectionKey } from 'vue'
import { useAdvContext } from './useAdvContext'

/** Reactive, read-only player preferences keyed by the author's unprefixed field names. */
export function useGameSettings() {
  return useAdvContext().$adv.gameSettings.values
}

/** Provide a project-local allowlist from setups/main.ts. */
export const gameSettingComponents: InjectionKey<Record<string, Component>> = Symbol('gameSettingComponents')
