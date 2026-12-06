<script setup lang="ts">
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'

withDefaults(defineProps<{
  open?: boolean
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
}>(), {
  open: undefined,
  side: 'bottom',
  align: 'end',
  sideOffset: 6,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()
</script>

<template>
  <PopoverRoot :open="open" @update:open="(v: boolean) => emit('update:open', v)">
    <PopoverTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        class="s-popover-content"
        :side="side"
        :align="align"
        :side-offset="sideOffset"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.s-popover-content {
  z-index: 2100;
  min-width: 180px;
  max-width: min(calc(100vw - 24px), 340px);
  padding: 6px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-md, 12px);
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
  outline: none;
}
</style>
