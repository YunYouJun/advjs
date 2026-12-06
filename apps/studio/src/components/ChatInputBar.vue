<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'
import STextarea from './ui/STextarea.vue'

defineProps<{
  modelValue: string
  placeholder?: string
  disabled?: boolean
  isLoading?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'send': []
  'stop': []
  'focus': []
}>()

const { t } = useI18n()

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    emit('send')
  }
}
</script>

<template>
  <div class="chat-input-bar">
    <slot name="prepend" />
    <STextarea
      :model-value="modelValue"
      :placeholder="placeholder || t('world.chatPlaceholder')"
      :disabled="disabled"
      :auto-grow="true"
      :rows="1"
      class="chat-input"
      @update:model-value="emit('update:modelValue', $event)"
      @keydown="handleKeydown"
      @focus="emit('focus')"
    />
    <SButton
      v-if="isLoading"
      variant="danger"
      class="chat-send-btn"
      :aria-label="t('world.stopGeneration')"
      @click="emit('stop')"
    >
      <SIcon :icon="studioIcons.stop" />
    </SButton>
    <SButton
      v-else
      variant="primary"
      class="chat-send-btn"
      :disabled="!modelValue.trim() || disabled"
      :aria-label="t('world.send')"
      @click="emit('send')"
    >
      <SIcon :icon="studioIcons.send" />
    </SButton>
  </div>
</template>

<style scoped>
.chat-input-bar {
  display: flex;
  align-items: center;
  padding: var(--adv-space-sm) var(--adv-space-md);
  gap: var(--adv-space-sm);
}

.chat-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  max-height: 140px;
  padding: 10px var(--adv-space-md);
  background: var(--adv-surface-elevated);
  border-radius: var(--adv-radius-xl);
}

.chat-send-btn {
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: var(--adv-radius-full);
  flex-shrink: 0;
  font-size: var(--adv-font-icon-sm);
}
</style>
