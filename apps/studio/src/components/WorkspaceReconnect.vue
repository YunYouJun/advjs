<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { SButton, SIcon } from './ui'

defineEmits<{
  reconnect: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="workspace-reconnect">
    <div class="workspace-reconnect__icon">
      <SIcon icon="folderOpen" />
    </div>
    <p class="workspace-reconnect__text">
      {{ t('workspace.reSelectDir') }}
    </p>
    <SButton @click="$emit('reconnect')">
      <SIcon icon="folderOpen" />
      {{ t('workspace.reconnect') }}
    </SButton>
  </div>
</template>

<style scoped>
.workspace-reconnect {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: var(--adv-space-md);
  padding: var(--adv-space-lg);
  text-align: center;
}

.workspace-reconnect__icon {
  font-size: var(--adv-font-display-xl);
  color: var(--adv-text-tertiary);
  opacity: 0.5;
}

.workspace-reconnect__text {
  font-size: var(--adv-font-body);
  color: var(--adv-text-secondary);
  max-width: 280px;
  margin: 0;
  line-height: 1.5;
}
</style>
