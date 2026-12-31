<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { preloadAi, useAiMode } from '../../../../composables/ai-mode'
import { useHomeCopy } from '../../../../composables/home'
import { usePlayer } from '../../../../composables/player'
import HomeChoiceHint from '../../HomeChoiceHint.vue'
import HomeTypewriter from '../../HomeTypewriter.vue'
import { useAlbum } from './album'

defineProps<{ still?: boolean }>()

// AI mode draws its own 0–100 timeline, free-input prompt and Life Scroll; lazy-loaded only on click.
const LifeAiLayer = defineAsyncComponent(() => import('../../ai/LifeAiLayer.vue'))

const t = useHomeCopy()
const { current, currentId, chapterId, choices, choiceClass, ended, said, typed, instant, auto, variables, next, choose } = usePlayer()
const ai = useAiMode()
const aiOn = computed(() => !!ai?.on.value && ai.mode.value === 'life-sim')
const hasAiFreeInput = computed(() => {
  if (!aiOn.value)
    return false
  const run = ai?.run.value
  if (!run || run.status.value !== 'playing')
    return false
  if (run.segments.value.length === 0 && chapterId.value === 'birth')
    return true
  return choices.value.length > 0 && run.openChapter.value === chapterId.value
})

const age = computed(() => typeof variables.value.age === 'number' ? variables.value.age : 0)
const health = computed(() => typeof variables.value.health === 'number' ? variables.value.health : undefined)
const wealth = computed(() => typeof variables.value.wealth === 'number' ? variables.value.wealth : undefined)
const mood = computed(() => typeof variables.value.mood === 'number' ? variables.value.mood : undefined)
const bonds = computed(() => Array.isArray(variables.value.bonds) ? variables.value.bonds.filter((x): x is string => typeof x === 'string') : [])
const traits = computed(() => Array.isArray(variables.value.traits) ? variables.value.traits.filter((x): x is string => typeof x === 'string') : [])

const SKETCH_MARKS = [0, 6, 12, 18]
const DECADES = [0, 20, 40, 60, 80, 100]

function toggleAi() {
  if (aiOn.value)
    ai?.leave()
  else
    ai?.enter('life-sim')
}
const { style: albumStyle } = useAlbum()
</script>

<template>
  <div class="screen lf" :style="albumStyle" :class="{ 'is-still': still }">
    <div v-if="!aiOn" class="age-ruler" aria-hidden="true">
      <div class="track" />
      <div class="progress" :style="{ width: `${Math.min(100, Math.max(0, age))}%` }" />
      <span v-for="mark in DECADES" :key="mark" class="decade" :style="{ left: `${mark}%` }">{{ mark }}</span>
      <i
        v-for="year in SKETCH_MARKS"
        :key="year"
        class="dot"
        :class="{ 'is-here': age === year, 'is-passed': age > year }"
        :style="{ left: `${year}%` }"
      />
    </div>

    <div class="screen-tools">
      <button
        v-if="ai"
        type="button"
        class="lf-chip"
        :aria-pressed="aiOn"
        :aria-busy="ai.loading.value"
        :aria-label="t.ui.ai"
        :title="t.ui.ai"
        @pointerenter="preloadAi"
        @focus="preloadAi"
        @click="toggleAi"
      >
        AI
      </button>
      <button type="button" class="lf-chip" :aria-pressed="auto" @click="auto = !auto">
        {{ t.ui.auto }}
      </button>
    </div>

    <LifeAiLayer v-if="aiOn" />

    <div v-if="!aiOn" class="stats" aria-live="polite">
      <span class="age-badge">{{ t.hero.life.age(age) }}</span>
      <span v-if="health !== undefined" class="stat">{{ t.hero.life.health }} <b>{{ health }}</b></span>
      <span v-if="wealth !== undefined" class="stat">{{ t.hero.life.wealth }} <b>{{ wealth }}</b></span>
      <span v-if="mood !== undefined" class="stat">{{ t.hero.life.mood }} <b>{{ mood }}</b></span>
    </div>

    <div v-if="!aiOn && (bonds.length || traits.length)" class="tags">
      <span v-for="bond in bonds" :key="`b-${bond}`" class="tag is-bond">{{ bond }}</span>
      <span v-for="trait in traits" :key="`t-${trait}`" class="tag is-trait">{{ trait }}</span>
    </div>

    <div class="body" :class="{ 'has-ai-input': hasAiFreeInput }">
      <Transition name="fade" mode="out-in">
        <div v-if="current?.kind === 'scene'" :key="currentId" class="scene-card" @click="next">
          <p class="place">
            {{ current.data!.place }}
          </p>
          <p class="time">
            {{ current.data!.time }}
            <template v-if="current.data!.inOrOut">
              · {{ current.data!.inOrOut }}
            </template>
          </p>
        </div>

        <div v-else-if="said" :key="said.key" class="box" @click="next">
          <span v-if="said.speaker" class="speaker">{{ said.speaker }}</span>
          <HomeTypewriter
            cadence="default"
            as="p"
            class="said"
            :text="said.text"
            :speed="36"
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
      </Transition>

      <div v-if="choices.length" class="options">
        <button
          v-for="choice in choices"
          :key="`${currentId}-${choice.id}`"
          type="button"
          class="option"
          :class="choiceClass(choice)"
          :disabled="choice.locked"
          @click="choose(choice)"
        >
          <span class="option-text">
            <span class="option-label">{{ choice.label }}</span>
            <HomeChoiceHint :choice="choice" />
          </span>
          <span class="i-ri-arrow-right-line" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lf {
  --lf-paper: var(--adv-c-bg, #f3efe6);
  --lf-card: var(--adv-c-bg-alt, #fbf9f4);
  --lf-ink: var(--adv-c-text, #1e2421);
  --lf-mute: #65726c;
  --lf-sage: var(--adv-c-primary, #2f5e4e);
  --lf-ochre: #b57c2c;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  box-sizing: border-box;
  height: 100%;
  padding: 14px;
  overflow: hidden;
  border-radius: 14px;
  color: var(--lf-ink);
  background:
    linear-gradient(var(--lf-paper) 6%, transparent 32%, transparent 64%, var(--lf-paper) 80%),
    var(--lf-paper)
      url('https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/life/courtyard.845403013fd7.webp')
      center top / auto 76% no-repeat;
  border: 1px solid rgba(47, 94, 78, 0.22);
}

.age-ruler {
  position: absolute;
  top: 14px;
  left: 16px;
  right: 16px;
  height: 44px;
  border-radius: 8px;
  background: var(--lf-card);
  border: 1px solid rgba(47, 94, 78, 0.16);
}

.track {
  position: absolute;
  top: 18px;
  left: 16px;
  right: 16px;
  height: 2px;
  background: rgba(47, 94, 78, 0.2);
}

.progress {
  position: absolute;
  top: 18px;
  left: 16px;
  max-width: calc(100% - 32px);
  height: 2px;
  background: var(--lf-sage);
  transition: width 0.35s ease;
}

.decade {
  position: absolute;
  bottom: 5px;
  font-family: var(--h-mono);
  font-size: 10px;
  color: var(--lf-mute);
  transform: translateX(-50%);
}

.dot {
  position: absolute;
  top: 19px;
  width: 9px;
  height: 9px;
  margin: -4.5px 0 0 -4.5px;
  box-sizing: border-box;
  border: 2px solid var(--lf-sage);
  border-radius: 50%;
  background: var(--lf-card);
}

.dot.is-passed {
  background: var(--lf-sage);
}

.dot.is-here {
  border-color: #7c5116;
  background: var(--lf-ochre);
  box-shadow: 0 0 0 3px rgba(181, 124, 44, 0.25);
}

.screen-tools {
  position: absolute;
  top: 68px;
  right: 16px;
  z-index: 6;
  display: flex;
  gap: 6px;
}

.lf-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid rgba(47, 94, 78, 0.35);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--lf-sage);
  cursor: pointer;
  background: var(--lf-card);
}

.lf-chip[aria-pressed='true'] {
  color: #fff;
  background: var(--lf-sage);
  border-color: var(--lf-sage);
}

.stats {
  position: absolute;
  top: 68px;
  left: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  max-width: calc(100% - 140px);
}

.age-badge {
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: var(--lf-sage);
}

.stat {
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--lf-mute);
  background: var(--lf-card);
  border: 1px solid rgba(47, 94, 78, 0.16);
}

.stat b {
  color: var(--lf-ink);
  font-family: var(--h-mono);
}

.tags {
  position: absolute;
  top: 102px;
  left: 16px;
  right: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tag {
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
}

.tag.is-bond {
  color: #6b4714;
  background: #f3e4cb;
}

.tag.is-trait {
  color: var(--lf-sage);
  background: #dde7e2;
}

.body {
  position: relative;
  z-index: 2;
  display: grid;
  gap: 10px;
}

.body.has-ai-input {
  padding-bottom: 58px;
}

.scene-card,
.box {
  position: relative;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--lf-card);
  border: 1px solid rgba(47, 94, 78, 0.2);
  cursor: pointer;
}

.scene-card {
  text-align: center;
}

.place {
  margin: 0;
  font-family: var(--h-story);
  font-size: 18px;
  font-weight: 700;
}

.time {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--lf-mute);
}

.speaker {
  display: inline-block;
  margin-bottom: 4px;
  padding: 1px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: var(--lf-sage);
}

.said {
  margin: 0;
  padding-right: 22px;
  font-size: 15px;
  line-height: 1.75;
}

.next {
  position: absolute;
  right: 10px;
  bottom: 10px;
  width: 38px;
  height: 44px;
  display: grid;
  place-items: center;
  border: 0;
  color: var(--lf-sage);
  background: none;
  cursor: pointer;
}

.options {
  display: grid;
  gap: 8px;
}

.option {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid rgba(47, 94, 78, 0.28);
  border-radius: 8px;
  text-align: left;
  font-size: 14px;
  color: var(--lf-ink);
  background: var(--lf-card);
  cursor: pointer;
  transition:
    border-color 0.2s,
    background-color 0.2s;
}

.option:hover:not(:disabled),
.option:focus-visible:not(:disabled) {
  border-color: var(--lf-sage);
  background: #e9eee8;
}

.option-text {
  display: grid;
  gap: 2px;
}

.option-label {
  font-weight: 600;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (orientation: landscape) and (max-height: 500px) {
  .options {
    grid-template-columns: 1fr 1fr;
  }
}

@media (orientation: portrait) {
  .lf:has(.options) {
    background-size:
      100% 100%,
      auto 56%;
  }
}
</style>
