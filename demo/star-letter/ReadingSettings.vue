<script setup lang="ts">
import type { useReadingSettings } from './settings'
import { computed } from 'vue'
import { useLocale } from './locale'
import TravelDialog from './TravelDialog.vue'

const props = defineProps<{ settings: ReturnType<typeof useReadingSettings>['settings'] }>()
const emit = defineEmits<{ close: [] }>()
const { t, locale } = useLocale()
const section = computed(() => props.settings.sections(locale.value)[0])
const values = computed(() => props.settings.snapshot())

function update(key: string, event: Event) {
  const element = event.target
  if (element instanceof HTMLSelectElement || element instanceof HTMLInputElement)
    props.settings.apply({ [key]: element instanceof HTMLInputElement ? element.checked : element.value })
}
</script>

<template>
  <TravelDialog :title="section.title" @close="emit('close')">
    <label v-for="item in section.items" :key="item.key">
      <span>{{ item.label }}</span>
      <select v-if="item.type === 'select'" tabindex="0" :value="values[item.key]" @change="update(item.key, $event)">
        <option v-for="option in item.options" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
      <input v-else-if="item.type === 'toggle'" tabindex="0" type="checkbox" :checked="!!values[item.key]" @change="update(item.key, $event)">
    </label>
    <button type="button" tabindex="0" @click="settings.reset()">
      {{ t('恢复默认设置') }}
    </button>
  </TravelDialog>
</template>

<style scoped>
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 50px;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid #ffe1a340;
}
input {
  width: 24px;
  height: 24px;
  accent-color: var(--adv-theme-gold);
}
button {
  margin-top: 12px;
}
</style>
