<script setup lang="ts">
import { computed } from 'vue'
import { resolveStudioIcon } from './icons'

const props = withDefaults(defineProps<{
  icon?: string
  size?: string | number
  label?: string
}>(), {
  icon: '',
  size: undefined,
  label: undefined,
})

const iconClass = computed(() => resolveStudioIcon(props.icon))
const iconStyle = computed(() => {
  if (props.size === undefined)
    return undefined
  const value = typeof props.size === 'number' ? `${props.size}px` : props.size
  return { fontSize: value }
})
</script>

<template>
  <span
    class="s-icon"
    :class="iconClass"
    :style="iconStyle"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
  />
</template>

<style scoped>
.s-icon {
  display: inline-block;
  flex-shrink: 0;
  width: 1em;
  height: 1em;
  vertical-align: middle;
  line-height: 1;
}
</style>
