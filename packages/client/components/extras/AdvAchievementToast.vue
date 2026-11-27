<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useAdvContext } from '../../composables/useAdvContext'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useExtrasI18n } from '../../composables/useExtrasI18n'

const { $adv } = useAdvContext()
const { t } = useExtrasI18n()
const motion = useAdvMotionPreference()
let timer: ReturnType<typeof setTimeout> | undefined

function dismiss() {
  $adv.extrasNotices.value = $adv.extrasNotices.value.slice(1)
}

// One toast at a time; each waits for the previous one to leave.
watch(() => $adv.extrasNotices.value[0], (notice) => {
  clearTimeout(timer)
  if (notice)
    timer = setTimeout(dismiss, 4200)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="adv-achievement-toast" :data-motion="motion" aria-live="polite">
    <Transition name="adv-achievement-toast">
      <div v-if="$adv.extrasNotices.value[0]" :key="$adv.extrasNotices.value[0].id" class="adv-achievement-toast__card">
        <span class="adv-achievement-toast__mark" aria-hidden="true">◆</span>
        <div>
          <p>{{ t('toast.achievement') }}</p>
          <b>{{ $adv.extrasNotices.value[0].title }}</b>
          <small v-if="$adv.extrasNotices.value[0].description">{{ $adv.extrasNotices.value[0].description }}</small>
        </div>
        <button type="button" :aria-label="t('toast.dismiss')" @click.stop="dismiss">
          ×
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.adv-achievement-toast {
  --toast-accent: var(--adv-theme-toast-accent, var(--adv-c-primary, #f6c96b));
  --toast-bg: var(--adv-c-bg-alt, #161618);
  --toast-ink: var(--adv-c-text, #f3eee4);
  --toast-muted: var(--adv-c-text-2, #aeb8ce);
  position: absolute;
  z-index: 160;
  top: calc(max(10px, env(safe-area-inset-top, 0px)) + 52px);
  right: max(12px, env(safe-area-inset-right, 0px));
  pointer-events: none;
}

.adv-achievement-toast__card {
  display: grid;
  gap: 0.75rem;
  align-items: center;
  max-width: min(22rem, calc(100vw - 2rem));
  border: 1px solid color-mix(in srgb, var(--toast-accent) 45%, var(--adv-border-color, transparent));
  border-radius: var(--adv-control-radius, 4px);
  background: linear-gradient(
    100deg,
    color-mix(in srgb, var(--toast-accent) 12%, var(--toast-bg)),
    var(--toast-bg) 55%
  );
  box-shadow: 0 6px 20px rgb(0 0 0 / 18%);
  padding: 0.7rem 0.8rem 0.7rem 1rem;
  color: var(--toast-ink);
  font-family: var(--adv-font-family, inherit);
  text-align: left;
  pointer-events: auto;
  grid-template-columns: auto minmax(0, 1fr) auto;
}

.adv-achievement-toast__mark {
  color: var(--toast-accent);
  font-size: 1.1rem;
}

.adv-achievement-toast__card p {
  margin: 0;
  color: var(--toast-muted);
  font: 600 0.65rem/1.4 monospace;
  letter-spacing: 0.14em;
}

.adv-achievement-toast__card b {
  display: block;
  color: var(--toast-ink);
  font-family: var(--adv-font-serif, serif);
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.4;
}

.adv-achievement-toast__card small {
  display: block;
  color: var(--toast-muted);
  font-size: 0.72rem;
}

.adv-achievement-toast__card button {
  display: inline-grid;
  place-items: center;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--adv-control-radius, 4px);
  background: transparent;
  color: var(--toast-muted);
  cursor: pointer;
  font-size: 1.1rem;
  transition:
    background-color var(--adv-motion-duration, 120ms) ease,
    color var(--adv-motion-duration, 120ms) ease;
}

.adv-achievement-toast__card button:hover {
  background: var(--adv-surface-hover, color-mix(in srgb, var(--toast-ink) 10%, transparent));
  color: var(--toast-ink);
}

.adv-achievement-toast__card button:focus-visible {
  outline: 2px solid var(--adv-c-focus, var(--toast-accent));
  outline-offset: 2px;
}

.adv-achievement-toast-enter-active,
.adv-achievement-toast-leave-active {
  transition:
    opacity 240ms ease,
    transform 240ms ease;
}

.adv-achievement-toast-enter-from,
.adv-achievement-toast-leave-to {
  opacity: 0;
  transform: translateX(1rem);
}

.adv-achievement-toast[data-motion='reduced'] .adv-achievement-toast-enter-active,
.adv-achievement-toast[data-motion='reduced'] .adv-achievement-toast-leave-active {
  transition: opacity 80ms ease;
}

.adv-achievement-toast[data-motion='reduced'] .adv-achievement-toast-enter-from,
.adv-achievement-toast[data-motion='reduced'] .adv-achievement-toast-leave-to {
  transform: none;
}

.adv-achievement-toast[data-motion='none'] .adv-achievement-toast-enter-active,
.adv-achievement-toast[data-motion='none'] .adv-achievement-toast-leave-active,
.adv-achievement-toast[data-motion='none'] .adv-achievement-toast__card button {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .adv-achievement-toast-enter-active,
  .adv-achievement-toast-leave-active,
  .adv-achievement-toast__card button {
    transition: none;
  }
}
</style>
