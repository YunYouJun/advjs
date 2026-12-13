<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

withDefaults(defineProps<{
  modelValue?: boolean
  disabled?: boolean
  ariaLabel?: string
}>(), {
  modelValue: false,
  disabled: false,
  ariaLabel: undefined,
})

const emit = defineEmits<{
  'update:modelValue': [checked: boolean]
  'change': [checked: boolean]
}>()

function onUpdate(checked: boolean) {
  emit('update:modelValue', checked)
  emit('change', checked)
}
</script>

<template>
  <SwitchRoot
    class="s-toggle"
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    @update:model-value="onUpdate"
  >
    <SwitchThumb class="s-toggle__thumb" />
  </SwitchRoot>
</template>

<style scoped>
.s-toggle {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  width: 46px;
  height: 28px;
  padding: 2px;
  border: none;
  border-radius: var(--adv-radius-full);
  background: var(--adv-border-default, #cbd5e1);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
}

.s-toggle[data-state='checked'] {
  background: var(--adv-primary);
}

.s-toggle[data-disabled] {
  opacity: 0.45;
  cursor: not-allowed;
}

.s-toggle:focus-visible {
  outline: 2px solid var(--adv-primary);
  outline-offset: 2px;
}

.s-toggle__thumb {
  display: block;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  transform: translateX(0);
  transition: transform var(--adv-duration-fast) var(--adv-ease-default);
}

.s-toggle__thumb[data-state='checked'] {
  transform: translateX(18px);
}
</style>
