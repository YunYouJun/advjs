<script lang="ts" setup>
import { inject } from 'vue'
import { injectionAdvContext } from '../../constants'

defineProps<{
  title?: string
  disabled?: boolean
}>()

const $adv = inject(injectionAdvContext, undefined)
</script>

<template>
  <button
    type="button"
    class="adv-icon-button"
    :disabled="disabled"
    :title="title"
    :aria-label="title"
    @click="$adv?.$audio.playUi?.('confirm')"
  >
    <AdvIcon aria-hidden="true">
      <slot />
    </AdvIcon>
  </button>
</template>

<style lang="scss">
.adv-icon-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;

  border: 0;
  color: inherit;
  background: transparent;
  font-family: inherit;
  font-size: calc(22px / var(--adv-screen-scale, 1));
  width: calc(36px / var(--adv-screen-scale, 1));
  height: calc(36px / var(--adv-screen-scale, 1));
  flex: none;
  border-radius: calc(var(--adv-control-radius, 4px) / var(--adv-screen-scale, 1));
  padding: 0;
  cursor: pointer;

  transition:
    background-color var(--adv-motion-duration, 120ms) ease,
    opacity var(--adv-motion-duration, 120ms) ease;

  .adv-icon {
    font-size: inherit;
  }

  &:hover:not(:disabled) {
    background: var(
      --adv-icon-button-hover-bg,
      var(--adv-surface-hover, color-mix(in srgb, var(--adv-c-text, currentColor) 12%, transparent))
    );
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

@media (prefers-reduced-motion: reduce) {
  .adv-icon-button {
    transition: none;
  }
}
</style>
