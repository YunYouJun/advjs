<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useAiMode } from '../../../../composables/ai-mode'
import { useHomeCopy } from '../../../../composables/home'
import { usePlayer } from '../../../../composables/player'
import { stationOf, stations } from '../../data/last-tram'
import HomeChoiceHint from '../../HomeChoiceHint.vue'
import HomeCity from '../../HomeCity.vue'
import HomeTypewriter from '../../HomeTypewriter.vue'

defineProps<{ still?: boolean }>()

const emit = defineEmits<{ souvenir: [] }>()

// AI mode draws its own route map and boards; it loads with the rest of the AI chunk.
const TramAiLayer = defineAsyncComponent(() => import('../../ai/TramAiLayer.vue'))

const t = useHomeCopy()
const { current, currentId, currentKey, stage, choices, choiceClass, ended, said, typed, instant, auto, trail, next, choose } = usePlayer()
const ai = useAiMode()
const aiOn = computed(() => !!ai?.on.value)

// The route map: anchors laid out as a tram line that forks after 钟楼.
const STOPS: Record<string, { x: number, y: number }> = {
  start: { x: 8, y: 26 },
  bookshop: { x: 30, y: 26 },
  clock: { x: 52, y: 26 },
  sea: { x: 78, y: 13 },
  observatory: { x: 78, y: 41 },
}

const route = computed(() => stations.map(st => ({
  ...st,
  ...STOPS[st.id],
  name: st.name ?? t.value.script.depart,
  here: stationOf[currentKey.value] === st.id,
  passed: trail.value.includes(st.id),
})))

const cast = computed(() => stage.value.tachies.小云)
</script>

<template>
  <div class="screen h-car" :class="{ 'is-still': still }">
    <div v-if="!aiOn" class="route-map" aria-hidden="true">
      <svg class="route-line" viewBox="0 0 100 56" preserveAspectRatio="none">
        <path d="M8 26 H54 C 62 26, 62 13, 70 13 H78 M54 26 C 62 26, 62 41, 70 41 H78" vector-effect="non-scaling-stroke" />
      </svg>
      <template v-for="stop in route" :key="stop.id">
        <i
          class="stop"
          :class="{ 'is-passed': stop.passed, 'is-here': stop.here }"
          :style="{ left: `${stop.x}%`, top: `${stop.y}px` }"
        />
        <span
          class="stop-name"
          :class="{ 'is-branch': stop.branch, 'is-here': stop.here }"
          :style="{ left: `${stop.x}%`, top: `${stop.y}px` }"
        >{{ stop.name }}</span>
      </template>
    </div>

    <div class="car-window" aria-hidden="true">
      <HomeCity :pace="30" />
      <i class="pillar" />
    </div>

    <div class="screen-tools">
      <button type="button" class="h-chip" :aria-pressed="auto" @click="auto = !auto">
        {{ t.ui.auto }}
      </button>
    </div>

    <TramAiLayer v-if="aiOn" />

    <Transition name="sprite">
      <img v-if="cast || (aiOn && said?.speaker)" class="sprite" :class="{ centered: cast?.position === 'center' }" :style="{ scale: cast?.scale }" src="https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/tram/xiaoyun-conductor.c261863bc688.webp" alt="" decoding="async">
    </Transition>

    <Transition name="scene">
      <div v-if="current?.kind === 'scene'" :key="currentId" class="scene-card h-led-board">
        <p class="scene-title h-led-dots">
          <span>{{ current.data!.place }}</span>
          <span>{{ current.data!.time }}</span>
          <span v-if="current.data!.inOrOut">{{ current.data!.inOrOut }}</span>
        </p>
      </div>
    </Transition>

    <div v-if="choices.length" class="options">
      <button
        v-for="(choice, i) in choices"
        :key="`${currentId}-${choice.id}`"
        type="button"
        class="h-sign"
        :style="{ '--n': i }"
        :class="choiceClass(choice)"
        :disabled="choice.locked"
        @click="choose(choice)"
      >
        <span class="h-sign-text">
          <span class="h-sign-label">{{ choice.label }}</span>
          <HomeChoiceHint :choice="choice" />
        </span>
        <span class="h-sign-arrow i-ri-arrow-right-line" aria-hidden="true" />
      </button>
    </div>

    <div v-if="said" class="h-led-board box" :class="{ 'is-narration': !said.speaker }" @click="next">
      <span v-if="said.speaker" class="h-plate">{{ said.speaker }}</span>
      <button v-if="!aiOn && current?.data?.lineId" class="voice h-chip" type="button" @click.stop="emit('souvenir')">
        {{ t.souvenir.tram }} ↗
      </button>
      <HomeTypewriter
        :key="said.key"
        cadence="default"
        as="p"
        class="said"
        :text="said.text"
        :speed="40"
        :instant="instant"
        @done="typed = true"
      />
      <button
        type="button"
        class="next"
        :aria-label="typed ? t.ui.next : t.ui.reveal"
        :disabled="ended || !!choices.length"
        @click.stop="next"
      >
        <span v-show="typed && !ended && !choices.length" class="h-next" />
      </button>
    </div>
  </div>
</template>

<style scoped>
/* One tram car */

.screen {
  --h-radius: 18px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  box-sizing: border-box;
  height: 100%;
  padding: 14px;
  container-type: inline-size;
}

@media (min-width: 640px) {
  .screen {
    padding: 18px;
  }
}

/* Route map: the script's anchors as stops */
.screen.is-still {
  --drive: paused;
}

.route-map {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  height: 64px;
  border-radius: 10px;
  color: #1c1f1e;
  background: #e6ebe7;
}

.route-line {
  position: absolute;
  inset: 0 0 8px;
  width: 100%;
  height: 56px;
}

.route-line path {
  fill: none;
  stroke: var(--h-enamel);
  stroke-width: 5;
  stroke-linecap: round;
}

.stop {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  box-sizing: border-box;
  border: 3px solid var(--h-enamel);
  border-radius: 50%;
  background: #e6ebe7;
  transition:
    background-color 0.3s,
    border-color 0.3s,
    box-shadow 0.3s;
}

.stop.is-passed {
  background: var(--h-enamel);
}

.stop.is-here {
  border-color: #7a4a08;
  background: var(--h-led);
  box-shadow:
    0 0 0 4px rgba(255, 177, 59, 0.3),
    0 0 12px var(--h-led);
}

.stop-name {
  position: absolute;
  margin-top: 9px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transform: translateX(-50%);
}

.stop-name.is-branch {
  margin: -9px 0 0 12px;
  transform: none;
}

.stop-name.is-here {
  font-weight: 700;
}

/* Window: the night sliding past */
.car-window {
  position: absolute;
  top: 88px;
  left: 12px;
  right: 12px;
  bottom: 108px;
  overflow: hidden;
  border-radius: 16px;
  background: var(--h-sky);
}

/* Frame drawn above the city */
.car-window::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow:
    inset 0 0 0 8px #1a211e,
    inset 0 -30px 40px -24px rgba(0, 0, 0, 0.5);
}

.pillar {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 58%;
  width: 12px;
  background: linear-gradient(90deg, #121815, #222b27 50%, #121815);
}

.screen-tools {
  position: absolute;
  top: 100px;
  right: 24px;
  z-index: 3;
  display: flex;
  gap: 8px;
}

.sprite {
  position: absolute;
  right: 2%;
  bottom: 108px;
  height: calc(100% - 252px);
  width: auto;
  object-fit: contain;
  object-position: bottom;
  transform-origin: bottom;
  transition:
    right 0.36s var(--h-ease),
    bottom 0.36s var(--h-ease),
    height 0.36s var(--h-ease),
    translate 0.36s var(--h-ease),
    scale 0.36s var(--h-ease);
  max-width: 55%;
  pointer-events: none;
  filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.35));
}

.sprite.centered {
  right: 50%;
  translate: 50% 0;
}

.sprite-enter-active,
.sprite-leave-active {
  transition:
    opacity 0.5s var(--h-ease),
    transform 0.6s var(--h-ease);
}

.sprite-enter-from,
.sprite-leave-to {
  opacity: 0;
  transform: translateX(24px);
}

/* Scene heading: shown on the destination board */
.scene-card {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  padding: 16px 26px 12px;
  transform: translate(-50%, -60%);
}

.scene-title {
  display: flex;
  gap: 0.6em;
  margin: 0;
  font-family: var(--h-story);
  font-size: clamp(24px, 3.4vw, 34px);
  font-weight: 900;
  line-height: 1.3;
  letter-spacing: 0.08em;
  white-space: nowrap;
}

.scene-enter-active,
.scene-leave-active {
  transition:
    opacity 0.5s var(--h-ease),
    transform 0.6s var(--h-ease);
}

.scene-enter-from,
.scene-leave-to {
  opacity: 0;
  transform: translate(-50%, -50%);
}

.options {
  position: absolute;
  z-index: 1;
  top: 88px;
  left: 0;
  right: 46%;
  bottom: 130px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;
  padding: 0 6px 0 20px;
}

.options .h-sign {
  width: min(100%, 290px);
  gap: 4px;
  padding-inline: 12px;
  animation: option-in 280ms var(--h-ease) backwards;
  animation-delay: calc(var(--n) * 55ms);
}

.options .h-sign:hover,
.options .h-sign:focus-visible {
  transform: translateX(4px);
}

/* Dialogue: the LED board */
.box {
  z-index: 1;
  min-height: 112px;
  padding: 26px 20px 16px;
  cursor: pointer;
}

.voice {
  position: absolute;
  right: 16px;
  top: 0;
  transform: translateY(-50%);
}

.box > .h-plate {
  position: absolute;
  top: 0;
  left: 16px;
  transform: translateY(-50%);
}

.box.is-narration .said {
  color: #d9c39c;
}

.said {
  margin: 0;
  padding-right: 24px;
  font-family: var(--h-story);
  font-size: 17px;
  line-height: 1.85;
  letter-spacing: 0.02em;
  color: #f3dcb4;
}

@media (min-width: 640px) {
  .said {
    font-size: 18px;
  }
}

.next {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  cursor: pointer;
}

.next:disabled {
  cursor: default;
}

.next .h-next {
  border-color: var(--h-led);
  filter: drop-shadow(0 0 6px var(--h-led-glow));
}

@keyframes option-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-enter-active,
  .scene-leave-active,
  .sprite,
  .sprite-enter-active,
  .sprite-leave-active {
    transition: none;
  }

  .options .h-sign {
    animation: none;
  }

  .stop {
    transition: none;
  }
}

@container (width < 460px) {
  .screen {
    padding: 12px;
  }

  .route-map {
    top: 10px;
    height: 58px;
    overflow: hidden;
  }

  .stop-name {
    font-size: 11px;
  }

  .stop-name.is-branch {
    margin: -8px 0 0 9px;
  }

  .car-window {
    top: 74px;
    bottom: 96px;
  }

  .screen-tools {
    top: 84px;
    right: 20px;
  }

  .sprite {
    right: 50%;
    bottom: 98px;
    height: calc(100% - 186px);
    max-width: 78%;
    translate: 50% 0;
  }

  .screen:has(.options) .sprite {
    bottom: 140px;
    height: clamp(200px, calc(100% - 220px), 270px);
    max-width: 72%;
  }

  .options {
    position: relative;
    inset: auto;
    align-items: stretch;
    gap: 8px;
    margin-bottom: 16px;
    padding: 0;
  }

  .options .h-sign {
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
  }

  .box {
    min-height: 88px;
    padding: 20px 14px 12px;
  }

  .said {
    font-size: 15.5px;
    line-height: 1.65;
  }
}

@media (orientation: landscape) and (max-height: 500px) {
  .car-window {
    top: 78px;
    bottom: 92px;
  }

  .screen-tools {
    top: 86px;
  }

  .sprite {
    height: calc(100% - 174px);
    bottom: 86px;
    right: 18%;
  }

  .box {
    min-height: 80px;
    padding-block: 18px 10px;
  }

  .options {
    top: 78px;
    bottom: 104px;
  }

  .options .h-sign {
    min-height: 44px;
    padding: 8px 12px;
  }
}
</style>
