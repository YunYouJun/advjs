<script setup lang="ts">
import { RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from 'reka-ui'

export interface RadioOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

withDefaults(defineProps<{
  modelValue?: string
  options: RadioOption[]
  disabled?: boolean
  ariaLabel?: string
}>(), {
  modelValue: '',
  disabled: false,
  ariaLabel: undefined,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'change': [value: string]
}>()

function onUpdate(value: unknown) {
  if (value === null || value === undefined)
    return
  const next = String(value)
  emit('update:modelValue', next)
  emit('change', next)
}
</script>

<template>
  <RadioGroupRoot
    class="s-radio-group"
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    @update:model-value="onUpdate"
  >
    <label
      v-for="opt in options"
      :key="opt.value"
      class="s-radio-option"
      :class="{
        's-radio-option--checked': opt.value === modelValue,
        's-radio-option--disabled': disabled || opt.disabled,
      }"
    >
      <RadioGroupItem
        class="s-radio-item"
        :value="opt.value"
        :disabled="opt.disabled"
      >
        <RadioGroupIndicator class="s-radio-indicator" />
      </RadioGroupItem>
      <span class="s-radio-copy">
        <span class="s-radio-label">{{ opt.label }}</span>
        <span v-if="opt.description" class="s-radio-desc">{{ opt.description }}</span>
      </span>
    </label>
  </RadioGroupRoot>
</template>

<style scoped>
.s-radio-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.s-radio-option {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  min-height: 44px;
  padding: 10px 14px;
  border-radius: var(--adv-radius-sm);
  cursor: pointer;
  color: var(--adv-text-primary);
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
}

.s-radio-option:hover:not(.s-radio-option--disabled) {
  background: var(--adv-surface-elevated);
}

.s-radio-option--disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.s-radio-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 2px solid var(--adv-border-default, #94a3b8);
  border-radius: 50%;
  background: transparent;
  cursor: inherit;
}

.s-radio-item[data-state='checked'] {
  border-color: var(--adv-primary);
}

.s-radio-item:focus-visible {
  outline: 2px solid var(--adv-primary);
  outline-offset: 2px;
}

.s-radio-indicator {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--adv-primary);
}

.s-radio-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.s-radio-label {
  font-size: var(--adv-font-body);
  font-weight: 500;
}

.s-radio-desc {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
}
</style>
