<template>
  <div class="s-list-header">
    <slot />
  </div>
</template>

<style scoped>
.s-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-sm);
  padding: var(--adv-space-sm) var(--adv-space-md) var(--adv-space-xs);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--adv-text-tertiary);
}
</style>
