<script setup lang="ts">
withDefaults(defineProps<{
  inset?: boolean
  lines?: 'full' | 'inset' | 'none'
}>(), {
  inset: false,
  lines: 'inset',
})
</script>

<template>
  <div
    class="s-list"
    :class="[
      inset && 's-list--inset',
      `s-list--lines-${lines}`,
    ]"
    role="list"
  >
    <slot />
  </div>
</template>

<style scoped>
.s-list {
  display: flex;
  flex-direction: column;
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
}

.s-list--inset {
  margin: var(--adv-space-sm) var(--adv-space-md);
  border-radius: var(--adv-radius-lg);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
  overflow: hidden;
}

.s-list--lines-full > :deep(* + *),
.s-list--lines-inset > :deep(* + *) {
  border-top: 1px solid var(--adv-border-subtle);
}
</style>
