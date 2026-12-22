import type { SettingOptions } from './types'
import { ns } from '@advjs/core'
import { useFullscreen, useSpeechSynthesis, useStorage } from '@vueuse/core'

import { acceptHMRUpdate, defineStore } from 'pinia'
import { computed, ref } from 'vue'

export * from './types'

export const useSettingsStore = defineStore('@advjs/client/settings', () => {
  // userClientConfig
  const { toggle: toggleFullScreen } = useFullscreen()

  const getDefaultSettings = () => {
    const defaultSettings: SettingOptions = {
      dialogBar: 'always',
      skip: 'read',
      text: {
        curSpeed: 'fast',
        curFontSize: '2xl',
        curDisplayMode: 'soft',
      },
      play: {
        mdUrl: '/md/test.adv.md',
      },
      speech: false,
      speechOptions: {
        lang: 'zh-HK',
      },
      animation: {
        duration: 1000,
        motion: 'full',
      },
    }
    return defaultSettings
  }

  const legacy = useStorage(ns('settings'), getDefaultSettings())
  const scoped = ref<SettingOptions>()
  const userClientSettings = computed(() => scoped.value ?? legacy.value)

  function scopePreferences() {
    // Speech stays device-local. Reading preferences are persisted by the player.
    scoped.value = {
      ...getDefaultSettings(),
      get speech() { return legacy.value.speech },
      set speech(value) { legacy.value.speech = value },
      speechOptions: legacy.value.speechOptions,
    }
  }

  const resetSettings = () => {
    if (scoped.value)
      scopePreferences()
    else
      legacy.value = getDefaultSettings()
  }

  const speechContent = ref('大家好，我是渣渣辉！')

  return {
    storage: userClientSettings,

    scopePreferences,
    resetSettings,

    speechContent,
    speech: useSpeechSynthesis(speechContent, userClientSettings.value.speechOptions),
    toggleFullScreen,
  }
})

if (import.meta.hot)
  import.meta.hot.accept(acceptHMRUpdate(useSettingsStore, import.meta.hot))
