<script setup lang="ts">
import { createRandom } from '../../composables/home'

withDefaults(defineProps<{
  /** seconds for the panorama to drift across the window */
  pace?: number
}>(), {
  pace: 48,
})

// Generated from a fixed seed so SSR and hydration agree.
const rand = createRandom(20201014)
const round = (n: number) => Math.round(n * 10) / 10
// Street lamps sweeping past, one copy per half of the track.
const lamps = Array.from({ length: 7 }, () => ({
  left: round(rand() * 50),
  top: `${round(54 + rand() * 18)}%`,
  size: `${Math.round(24 + rand() * 44)}px`,
  color: rand() < 0.6 ? 'rgba(255, 177, 59, 0.55)' : 'rgba(170, 205, 255, 0.45)',
})).flatMap(lamp => [lamp, { ...lamp, left: lamp.left + 50 }].map(l => ({ ...l, left: `${l.left}%` })))
</script>

<template>
  <div class="city" :style="{ '--pace': `${pace}s` }" aria-hidden="true">
    <img class="panorama" src="https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/tram/midnight-bay.751a3236bef3.webp" alt="">
    <div class="track lamps">
      <i v-for="(l, i) in lamps" :key="i" :style="{ left: l.left, top: l.top, width: l.size, height: l.size, background: `radial-gradient(circle, ${l.color} 0%, transparent 72%)` }" />
    </div>
  </div>
</template>

<style scoped>
.city {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--h-sky);
}

.panorama {
  position: absolute;
  top: 0;
  left: 0;
  width: 118%;
  max-width: none;
  height: 100%;
  object-fit: cover;
  object-position: left 45%;
  will-change: transform;
  animation: coast var(--pace) ease-in-out infinite alternate;
  animation-play-state: var(--drive, running);
}

@keyframes coast {
  from {
    transform: translate3d(0, 0, 0) scale(1);
  }
  to {
    transform: translate3d(-14%, 0, 0) scale(1.04);
  }
}

.track {
  position: absolute;
  left: 0;
  bottom: 0;
  display: flex;
  width: max(200%, 1600px);
  will-change: transform;
  animation: drive var(--pace) linear infinite;
  animation-play-state: var(--drive, running);
}

.track.lamps {
  top: 0;
  height: 100%;
  mix-blend-mode: screen;
  animation-duration: calc(var(--pace) / 5);
}

.track.lamps i {
  position: absolute;
  border-radius: 50%;
}

@keyframes drive {
  to {
    transform: translateX(-50%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .track,
  .panorama {
    animation: none;
  }
}
</style>
