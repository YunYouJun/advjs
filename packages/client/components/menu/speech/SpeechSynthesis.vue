<script setup lang="ts">
import type { AdvMenuItemProps } from '@advjs/theme-default'
import { computed, shallowRef, toValue, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSettingsStore } from '../../../stores'

const settings = useSettingsStore()
const { t, locale } = useI18n()
const speechItem = computed<AdvMenuItemProps>(() => ({
  label: t('settings.speech_synthesis'),
  type: 'Checkbox',
  props: {
    checked: settings.storage.speech,
    onClick: () => {
      settings.storage.speech = !settings.storage.speech
    },
  },
}))

const languages = shallowRef(new Map<string, Map<string, string>>())
const selected = computed(() => toValue(settings.storage.speechOptions.lang) || 'zh-HK')
const available = computed(() => languages.value.get(selected.value))

watch(() => settings.storage.speech, (enabled, _, cleanup) => {
  if (!enabled || typeof window === 'undefined' || !window.speechSynthesis)
    return
  const synthesis = window.speechSynthesis
  function refresh() {
    const groups = new Map<string, Map<string, string>>()
    for (const voice of synthesis.getVoices()) {
      if (!voice.lang)
        continue
      const voices = groups.get(voice.lang) ?? new Map<string, string>()
      if (voice.voiceURI)
        voices.set(voice.voiceURI, voice.name)
      groups.set(voice.lang, voices)
    }
    languages.value = groups
  }
  synthesis.addEventListener('voiceschanged', refresh)
  refresh()
  cleanup(() => synthesis.removeEventListener('voiceschanged', refresh))
}, { immediate: true })

const options = computed(() => {
  const codes = languages.value.size ? [...languages.value.keys()] : ['zh-CN', 'zh-HK', 'zh-TW']
  if (!codes.includes(selected.value))
    codes.unshift(selected.value)
  const names = new Intl.DisplayNames([locale.value], { type: 'language' })
  return codes.map((value) => {
    try {
      return { value, label: names.of(value.replaceAll('_', '-')) || value }
    }
    catch {
      return { value, label: value }
    }
  })
})

const speechLanguageItem = computed<AdvMenuItemProps>(() => ({
  type: 'Select',
  label: t('settings.speech_language'),
  props: {
    selected: selected.value,
    options: options.value,
    change: ({ value }) => {
      settings.storage.speechOptions.lang = value
      delete settings.storage.speechOptions.voiceURI
    },
  },
}))

const speechVoiceItem = computed<AdvMenuItemProps>(() => {
  const voices = available.value
  const id = settings.storage.speechOptions.voiceURI
  return {
    type: 'Select',
    label: t('settings.speech_voice'),
    props: {
      selected: id && voices?.has(id) ? id : '',
      options: [
        { value: '', label: t('settings.speech_default') },
        ...Array.from(voices ?? [], ([value, label]) => ({ value, label })),
      ],
      change: ({ value }) => {
        settings.storage.speechOptions.voiceURI = value
      },
    },
  }
})
</script>

<template>
  <MenuItem :item="speechItem" />

  <template v-if="settings.storage.speech">
    <MenuItem :item="speechLanguageItem" />
    <MenuItem v-if="available && available.size > 1" :item="speechVoiceItem" />
  </template>
</template>
