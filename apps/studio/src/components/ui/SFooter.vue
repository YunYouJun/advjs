<template>
  <footer class="s-footer">
    <slot />
  </footer>
</template>

<style scoped>
.s-footer {
  position: relative;
  z-index: 10;
  flex-shrink: 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: var(--adv-surface-card);
  border-top: 1px solid var(--adv-border-subtle);
  box-shadow:
    0 -1px 6px rgba(0, 0, 0, 0.06),
    0 -1px 2px rgba(0, 0, 0, 0.04);
}

:global(:root.dark) .s-footer {
  box-shadow:
    0 -1px 8px rgba(0, 0, 0, 0.3),
    0 -1px 2px rgba(0, 0, 0, 0.2);
}
</style>
