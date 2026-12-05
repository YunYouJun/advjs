<script setup lang="ts">
withDefaults(defineProps<{
  tag?: 'div' | 'section' | 'main'
}>(), {
  tag: 'div',
})
</script>

<template>
  <component :is="tag" class="s-page">
    <slot />
  </component>
</template>

<style scoped>
.s-page {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--adv-bg-page, var(--adv-surface-page, #f8fafc));
  color: var(--adv-text-primary);
}
</style>
