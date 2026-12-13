<script setup lang="ts">
import type { ViewMode } from '../stores/useViewModeStore'
import type { StudioIconClass } from './ui/icons'
import { useI18n } from 'vue-i18n'
import { useViewModeStore } from '../stores/useViewModeStore'
import { studioIcons } from './ui/icons'
import SIcon from './ui/SIcon.vue'

const { t } = useI18n()
const viewModeStore = useViewModeStore()

const modes: { key: ViewMode, icon: StudioIconClass, labelKey: string }[] = [
  { key: 'character', icon: studioIcons.gameController, labelKey: 'world.viewModeCharacter' },
  { key: 'god', icon: studioIcons.eye, labelKey: 'world.viewModeGod' },
  { key: 'visitor', icon: studioIcons.chatbubbles, labelKey: 'world.viewModeVisitor' },
]
</script>

<template>
  <div class="view-mode-switcher">
    <div class="view-mode-label">
      {{ t('world.viewMode') }}
    </div>
    <div class="view-mode-segment">
      <button
        v-for="m in modes"
        :key="m.key"
        type="button"
        class="view-mode-segment__btn"
        :class="{ 'view-mode-segment__btn--active': viewModeStore.mode === m.key }"
        @click="viewModeStore.setMode(m.key)"
      >
        <SIcon :icon="m.icon" class="view-mode-segment__icon" />
        <span class="view-mode-segment__text">{{ t(m.labelKey) }}</span>
      </button>
    </div>
  </div>
</template>
