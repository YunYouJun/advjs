<script setup lang="ts">
import { useHomeSkin } from '../../composables/skin'
import { skinComponents } from './data/skin-components'
import HomeSkinSwitcher from './HomeSkinSwitcher.vue'

const { skin, incoming } = useHomeSkin()
</script>

<template>
  <section class="hero" aria-label="ADV.JS">
    <HomeSkinSwitcher class="switcher" />
    <div class="slot" :class="{ waiting: incoming }">
      <component :is="skinComponents[skin].hero" class="h-skinned h-stage" />
    </div>
  </section>
</template>

<style scoped>
.hero {
  box-sizing: border-box;
  max-width: calc(1400px + var(--h-gutter) * 2);
  margin: 0 auto;
  padding: 8px var(--h-gutter) 0;
}

.switcher {
  margin-bottom: 12px;
}

.slot {
  position: relative;
}

/* Keep the page in place while a bookmarked skin downloads. A warm switch never flashes a loader. */
.slot:empty {
  min-height: clamp(460px, 75svh, 740px);
}

.slot:empty::after,
.slot.waiting::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 24px;
  height: 24px;
  margin: -12px;
  border: 2px solid var(--vp-c-brand-1);
  border-right-color: transparent;
  border-radius: 50%;
  animation:
    loading 0.8s linear infinite,
    appear 0.15s 180ms backwards;
}

.slot.waiting::after {
  animation-delay: 0s, calc(var(--skin-phase) + 120ms);
}

@keyframes loading {
  to {
    transform: rotate(1turn);
  }
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .slot:empty::after,
  .slot.waiting::after {
    animation: none;
  }
}
</style>
