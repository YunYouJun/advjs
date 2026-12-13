<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'
import SPopover from './ui/SPopover.vue'

const emit = defineEmits<{ action: [value: 'save' | 'load' | 'gallery' | 'stats' | 'branches' | 'share' | 'fullscreen' | 'restart' | 'settings'] }>()
const { t } = useI18n()
const open = shallowRef(false)
const actions = [
  { id: 'save', label: 'preview.save', icon: studioIcons.save },
  { id: 'load', label: 'preview.load', icon: studioIcons.folderOpen },
  { id: 'gallery', label: 'preview.cgGallery', icon: studioIcons.image },
  { id: 'stats', label: 'preview.stats', icon: studioIcons.statsChart },
  { id: 'branches', label: 'preview.branchGraph', icon: studioIcons.gitNetwork },
  { id: 'share', label: 'preview.share', icon: studioIcons.share },
  { id: 'fullscreen', label: 'preview.fullscreen', icon: studioIcons.expand },
] as const
function choose(action: typeof actions[number]['id'] | 'restart' | 'settings') {
  open.value = false
  emit('action', action)
}
</script>

<template>
  <div class="play-toolbar-actions" data-testid="play-toolbar-actions">
    <SButton
      v-for="action in actions"
      :key="action.id"
      variant="icon"
      size="sm"
      class="play-toolbar-actions__secondary"
      :aria-label="t(action.label)"
      @click="choose(action.id)"
    >
      <SIcon :icon="action.icon" />
    </SButton>

    <SPopover :open="open" side="bottom" align="end" @update:open="open = $event">
      <template #trigger>
        <SButton variant="icon" size="sm" :aria-label="t('preview.settings')">
          <SIcon :icon="studioIcons.settings" />
        </SButton>
      </template>

      <div class="play-popover-menu" role="menu">
        <button
          v-for="action in actions"
          :key="action.id"
          type="button"
          role="menuitem"
          class="play-popover-menu__item play-toolbar-actions__mobile"
          @click="choose(action.id)"
        >
          <SIcon :icon="action.icon" class="play-popover-menu__icon" />
          <span>{{ t(action.label) }}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          class="play-popover-menu__item"
          @click="choose('restart')"
        >
          <SIcon :icon="studioIcons.refresh" class="play-popover-menu__icon" />
          <span>{{ t('preview.restart') }}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          class="play-popover-menu__item"
          @click="choose('settings')"
        >
          <SIcon :icon="studioIcons.settings" class="play-popover-menu__icon" />
          <span>{{ t('preview.goSettings') }}</span>
        </button>
      </div>
    </SPopover>
  </div>
</template>

<style scoped>
.play-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.play-popover-menu {
  display: flex;
  flex-direction: column;
  min-width: 180px;
}

.play-popover-menu__item {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
  border: none;
  border-radius: var(--adv-radius-sm);
  background: transparent;
  color: var(--adv-text-primary);
  font-family: inherit;
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.play-popover-menu__item:hover {
  background: var(--adv-surface-elevated);
}

.play-popover-menu__icon {
  font-size: var(--adv-font-subtitle);
  color: var(--adv-text-secondary);
}

.play-toolbar-actions__mobile {
  display: none;
}

@media (max-width: 767px) {
  .play-toolbar-actions__secondary {
    display: none;
  }

  .play-toolbar-actions__mobile {
    display: flex;
  }
}
</style>
