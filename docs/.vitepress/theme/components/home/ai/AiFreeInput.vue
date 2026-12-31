<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{
  placeholder: string
  submitLabel: string
  inputLabel: string
  maxLength: number
  allowEmpty?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  submit: [text: string]
}>()

const text = ref('')

function onSubmit() {
  if (props.disabled)
    return
  const value = text.value.trim()
  if (!value && !props.allowEmpty)
    return
  emit('submit', value)
  text.value = ''
}
</script>

<template>
  <form class="ai-free-input" @submit.prevent="onSubmit" @keydown.stop>
    <input
      v-model="text"
      type="text"
      :maxlength="maxLength"
      :placeholder="placeholder"
      :aria-label="inputLabel"
      :disabled="disabled"
      autocomplete="off"
    >
    <button type="submit" :disabled="disabled || (!allowEmpty && !text.trim())">
      {{ submitLabel }}
    </button>
  </form>
</template>

<style scoped>
.ai-free-input {
  display: flex;
  gap: 6px;
  align-items: center;
  width: 100%;
  box-sizing: border-box;
  pointer-events: auto;
}

.ai-free-input input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 6px;
  font-size: 13px;
  color: inherit;
  background: rgba(10, 14, 14, 0.72);
}

.ai-free-input input::placeholder {
  color: rgba(235, 240, 238, 0.65);
}

.ai-free-input input:focus-visible {
  outline: 2px solid var(--vp-c-brand-1, #ffb13b);
  outline-offset: 1px;
}

.ai-free-input button {
  flex: none;
  height: 32px;
  padding: 0 12px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: inherit;
  cursor: pointer;
  background: rgba(30, 107, 80, 0.9);
}

.ai-free-input button:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (max-width: 639px) {
  .ai-free-input input {
    height: 38px;
    font-size: 16px;
  }

  .ai-free-input button {
    height: 38px;
  }
}
</style>
