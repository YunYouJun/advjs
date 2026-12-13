<script setup lang="ts">
withDefaults(defineProps<{
  translucent?: boolean
  bordered?: boolean
}>(), {
  translucent: false,
  bordered: false,
})
</script>

<template>
  <header
    class="s-header"
    :class="{
      's-header--translucent': translucent,
      's-header--bordered': bordered,
    }"
  >
    <slot />
  </header>
</template>

<style scoped>
.s-header {
  position: relative;
  z-index: 10;
  flex-shrink: 0;
  padding-top: env(safe-area-inset-top, 0px);
  background: var(--adv-bg-page, var(--adv-surface-card));
}

.s-header--translucent {
  background: color-mix(in srgb, var(--adv-surface-card) 86%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

.s-header--bordered {
  border-bottom: 1px solid var(--adv-border-subtle);
}
</style>
