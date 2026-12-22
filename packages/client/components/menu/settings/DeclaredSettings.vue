<script setup lang="ts">
import type { GameSettingIcon, PlayerSettingField, PlayerSettingsSection } from '@advjs/types'
import { computed, inject, useId } from 'vue'
import { useAdvContext } from '../../../composables/useAdvContext'
import { gameSettingComponents } from '../../../composables/useGameSettings'
import SettingsRadioGroup from './SettingsRadioGroup.vue'

defineProps<{ sections: PlayerSettingsSection[] }>()
const { $adv } = useAdvContext()
const settings = $adv.gameSettings
const values = computed(settings.snapshot)
const prefix = useId()
const icons = {
  hint: 'i-ri-lightbulb-line',
  difficulty: 'i-ri-bar-chart-fill',
  shake: 'i-ri-pulse-line',
  controller: 'i-ri-gamepad-line',
  music: 'i-ri-music-2-line',
  audio: 'i-ri-volume-up-line',
  text: 'i-ri-text',
  motion: 'i-ri-walk-line',
  toggle: 'i-ri-switch-line',
  select: 'i-ri-list-check',
  slider: 'i-ri-equalizer-line',
} satisfies Record<GameSettingIcon | PlayerSettingField['type'], string>

const components = inject(gameSettingComponents, {})
function renderer(name?: string) {
  return name && Object.hasOwn(components, name) ? components[name] : undefined
}
</script>

<template>
  <section v-for="section in sections" :key="section.id" class="adv-settings-fields" :aria-label="section.title">
    <h3>{{ section.title }}</h3>
    <template v-for="field in section.items" :key="field.key">
      <component
        :is="renderer(field.component)" v-if="renderer(field.component)"
        :field="field" :model-value="values[field.key]"
        @update:model-value="settings.apply({ [field.key]: $event })"
      />
      <SettingsRadioGroup
        v-else-if="field.type === 'select'" :legend="field.label" :name="prefix + field.key"
        :options="field.options" :model-value="String(values[field.key])"
        @update:model-value="settings.apply({ [field.key]: $event })"
      >
        <template #icon>
          <span :class="icons[field.icon ?? field.type]" class="setting-icon" aria-hidden="true" />
        </template>
      </SettingsRadioGroup>
      <template v-else>
        <label :for="prefix + field.key" class="adv-menu-item--label">
          <span :class="icons[field.icon ?? field.type]" class="setting-icon" aria-hidden="true" />
          {{ field.label }}
        </label>
        <div class="adv-menu-item--container">
          <AdvCheckbox
            v-if="field.type === 'toggle'" :id="prefix + field.key" :aria-label="field.label"
            :props="{ checked: values[field.key] === true, onClick: () => settings.apply({ [field.key]: !values[field.key] }) }"
          />
          <AdvSlider
            v-else :id="prefix + field.key" :label="field.label" :show-label="false"
            :min="field.min" :max="field.max" :step="field.step" :model-value="Number(values[field.key])"
            @update:model-value="settings.apply({ [field.key]: $event })"
          />
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.setting-icon {
  display: inline-block;
  flex: none;
  margin-inline-end: 0.5em;
  vertical-align: -0.125em;
}

h3 {
  grid-column: 1 / -1;
  margin: 0.75em 0 0.25em;
  font-size: 1.1em;
  overflow-wrap: anywhere;
}
</style>
