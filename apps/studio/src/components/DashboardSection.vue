<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'
import SListHeader from './ui/SListHeader.vue'

defineProps<{
  title: string
  count: number
  icon: string
}>()

defineEmits<{
  viewAll: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="dashboard-section">
    <SListHeader>
      <span class="dashboard-section__label">
        <SIcon :icon="icon" class="dashboard-section__icon" />
        {{ title }}
        <span class="dashboard-section__count">({{ count }})</span>
      </span>
      <template #end>
        <SButton variant="ghost" size="sm" class="dashboard-section__view-all" @click="$emit('viewAll')">
          {{ t('common.viewAll') }}
          <SIcon :icon="studioIcons.chevronForward" />
        </SButton>
      </template>
    </SListHeader>
    <slot />
  </div>
</template>

<style scoped>
.dashboard-section {
  margin-bottom: var(--adv-space-sm);
}

.dashboard-section__label {
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
}

.dashboard-section__icon {
  font-size: var(--adv-font-subtitle);
  flex-shrink: 0;
}

.dashboard-section__count {
  font-weight: 400;
  color: var(--adv-text-tertiary);
  font-size: 0.85em;
}

.dashboard-section__view-all {
  text-transform: none;
  font-weight: 500;
  font-size: var(--adv-font-body-sm);
}
</style>
