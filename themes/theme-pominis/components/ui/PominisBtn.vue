<script setup lang="ts">
import { useAdvMotionPreference } from '@advjs/client/composables/useAdvMotionPreference'

const motion = useAdvMotionPreference()
</script>

<template>
  <button
    type="button"
    :data-motion="motion"
    class="pominis-btn text-white px-8 py-4 rounded-xl flex bg-image-$pominis-c-mix items-center justify-center"
  >
    <slot />
  </button>
</template>

<style lang="scss">
.pominis-btn {
  border: 0;
  cursor: pointer;
  box-shadow: inset 0 -4px 0 rgb(0 0 0 / 22%);
  transition:
    transform var(--adv-motion-duration, 120ms) ease,
    box-shadow var(--adv-motion-duration, 120ms) ease;

  &:active:not(:disabled) {
    transform: translateY(1px);
    box-shadow: inset 0 -1px 0 rgb(0 0 0 / 22%);
  }

  &:focus-visible {
    outline: 2px solid var(--adv-c-focus, var(--adv-c-primary, #fff));
    outline-offset: 2px;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  &[data-motion='reduced'] {
    transition-duration: 80ms;
  }

  &[data-motion='none'] {
    transition: none;

    &:active:not(:disabled) {
      transform: none;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .pominis-btn {
    transition: none;

    &:active:not(:disabled) {
      transform: none;
    }
  }
}
</style>
