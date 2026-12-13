<script setup lang="ts">
withDefaults(defineProps<{
  vertical?: 'top' | 'bottom'
  horizontal?: 'start' | 'end' | 'center'
  size?: 'sm' | 'md'
  ariaLabel?: string
  disabled?: boolean
}>(), {
  vertical: 'bottom',
  horizontal: 'end',
  size: 'md',
  ariaLabel: undefined,
  disabled: false,
})

defineEmits<{
  click: [event: MouseEvent]
}>()
</script>

<template>
  <div
    class="s-fab-anchor"
    :class="[
      `s-fab-anchor--v-${vertical}`,
      `s-fab-anchor--h-${horizontal}`,
    ]"
  >
    <button
      type="button"
      class="s-fab"
      :class="`s-fab--${size}`"
      :aria-label="ariaLabel"
      :disabled="disabled"
      @click="$emit('click', $event)"
    >
      <slot />
    </button>
  </div>
</template>

<style scoped>
.s-fab-anchor {
  position: fixed;
  z-index: 30;
  pointer-events: none;
}

.s-fab-anchor--v-bottom {
  bottom: calc(env(safe-area-inset-bottom, 0px) + 72px);
}

.s-fab-anchor--v-top {
  top: calc(env(safe-area-inset-top, 0px) + 64px);
}

.s-fab-anchor--h-end {
  right: 16px;
}

.s-fab-anchor--h-start {
  left: 16px;
}

.s-fab-anchor--h-center {
  left: 50%;
  transform: translateX(-50%);
}

.s-fab {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: var(--adv-gradient-primary, var(--adv-primary));
  color: var(--adv-on-primary, #ffffff);
  box-shadow: var(--adv-shadow-medium), var(--adv-shadow-glow);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform var(--adv-duration-fast) var(--adv-ease-default),
    filter var(--adv-duration-fast) var(--adv-ease-default);
}

.s-fab--md {
  width: 56px;
  height: 56px;
  font-size: 24px;
}

.s-fab--sm {
  width: 44px;
  height: 44px;
  font-size: 20px;
}

.s-fab:hover:not(:disabled) {
  filter: brightness(1.06);
}

.s-fab:active:not(:disabled) {
  transform: scale(0.94);
}

.s-fab:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
