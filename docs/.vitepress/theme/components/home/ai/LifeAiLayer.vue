<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAiMode } from '../../../composables/ai-mode'
import { usePlayer } from '../../../composables/player'
import AiFreeInput from './AiFreeInput.vue'
import { aiCopy } from './copy'

const ai = useAiMode()!
const t = aiCopy[ai.locale]
const { chapterId, choices, state, variables } = usePlayer()

const run = computed(() => ai.run.value)
const status = computed(() => run.value?.status.value)
const writing = computed(() => run.value?.writing.value)
const segments = computed(() => run.value?.segments.value ?? [])
const forkCandidate = ref<{ index: number, age: number }>()

const age = computed(() => typeof variables.value.age === 'number' ? variables.value.age : 0)
const health = computed(() => typeof variables.value.health === 'number' ? variables.value.health : undefined)
const wealth = computed(() => typeof variables.value.wealth === 'number' ? variables.value.wealth : undefined)
const mood = computed(() => typeof variables.value.mood === 'number' ? variables.value.mood : undefined)
const bonds = computed(() => Array.isArray(variables.value.bonds) ? variables.value.bonds.filter((x): x is string => typeof x === 'string') : [])
const traits = computed(() => Array.isArray(variables.value.traits) ? variables.value.traits.filter((x): x is string => typeof x === 'string') : [])

const isBirthPrompt = computed(() => status.value === 'playing' && segments.value.length === 0 && chapterId.value === 'birth')
const canFreeChoice = computed(() => status.value === 'playing' && !isBirthPrompt.value && choices.value.length > 0 && chapterId.value === run.value?.openChapter.value)
const canRewrite = computed(() => status.value === 'playing' && segments.value.length > 0)
const fallbackHere = computed(() => segments.value.find(seg => seg.chapterId === chapterId.value)?.fallback)
const sampleEnded = computed(() => status.value === 'sample' && state.value.status === 'ended')
const passedYears = computed(() => (run.value?.stations.value ?? []).slice(1))
const tokens = computed(() => {
  const usage = run.value?.usage.value
  return usage && { total: usage.promptTokens + usage.completionTokens, estimated: usage.estimated }
})

const DECADES = [0, 20, 40, 60, 80, 100]

function yearNumber(id: string): number {
  const parsed = Number(id.slice(1))
  return Number.isFinite(parsed) ? parsed : 0
}

function selectFork(segmentIndex: number, year: number) {
  if (status.value !== 'playing')
    return
  forkCandidate.value = { index: segmentIndex, age: year }
}

async function confirmFork() {
  if (!forkCandidate.value)
    return
  const idx = forkCandidate.value.index
  forkCandidate.value = undefined
  await run.value?.forkAt(idx)
}

function openSettings() {
  ai.settingsOpen.value = true
}
</script>

<template>
  <div class="life-ai-layer">
    <div class="age-ruler" :aria-label="t.life.title">
      <div class="track" />
      <div class="progress" :style="{ width: `${Math.min(100, Math.max(0, age))}%` }" />
      <span v-for="mark in DECADES" :key="mark" class="decade" :style="{ left: `${mark}%` }">{{ mark }}</span>
      <i
        v-for="year in passedYears"
        :key="year.id"
        class="year-dot"
        :class="{ 'is-here': year.id === chapterId }"
        :style="{ left: `${Math.min(100, Math.max(0, yearNumber(year.id)))}%` }"
        aria-hidden="true"
      />
    </div>

    <div class="stats">
      <span class="age-badge">{{ t.life.age(age) }}</span>
      <span v-if="health !== undefined" class="stat">{{ t.life.health }} <b>{{ health }}</b></span>
      <span v-if="wealth !== undefined" class="stat">{{ t.life.wealth }} <b>{{ wealth }}</b></span>
      <span v-if="mood !== undefined" class="stat">{{ t.life.mood }} <b>{{ mood }}</b></span>
    </div>

    <div v-if="status === 'playing' || status === 'writing' || status === 'error'" class="left-tools">
      <button type="button" class="lf-chip" @click="run?.finish()">
        {{ t.life.finish }}
      </button>
      <button v-if="canRewrite" type="button" class="lf-chip" @click="run?.rewriteCurrent()">
        {{ t.life.rewrite }}
      </button>
    </div>
    <span v-else-if="status === 'sample'" class="lf-chip sample-note">{{ t.life.sample.note }}</span>

    <nav v-if="status === 'playing' && passedYears.length" class="year-strip" :aria-label="t.life.title">
      <button
        v-for="(year, i) in passedYears"
        :key="year.id"
        type="button"
        class="year-chip"
        :class="{ 'is-here': year.id === chapterId }"
        :aria-label="`${t.life.age(yearNumber(year.id))} ${year.name ?? ''}`"
        @click="selectFork(i + 1, yearNumber(year.id))"
      >
        <b>{{ yearNumber(year.id) }}</b> {{ year.name ?? '' }}
      </button>
    </nav>

    <div v-if="forkCandidate || run?.quotaPrompt.value || run?.storageLimitReached.value" class="banner-stack">
      <div v-if="forkCandidate" class="banner" role="dialog" :aria-label="t.life.forkAction(forkCandidate.age)">
        <span>{{ t.life.forkPrompt(forkCandidate.age) }}</span>
        <button type="button" class="lf-chip is-primary" @click="confirmFork">
          {{ t.life.forkAction(forkCandidate.age) }}
        </button>
        <button type="button" class="lf-chip" @click="forkCandidate = undefined">
          {{ t.life.forkCancel }}
        </button>
      </div>

      <div v-if="run?.quotaPrompt.value" class="banner" role="alert">
        <span>{{ t.quota.prompt(segments.length, tokens?.total ?? 0) }}</span>
        <button type="button" class="lf-chip is-primary" @click="run?.acknowledgeQuota()">
          {{ t.quota.continue }}
        </button>
        <button type="button" class="lf-chip" @click="run?.finish()">
          {{ t.quota.stop }}
        </button>
      </div>

      <div v-if="run?.storageLimitReached.value" class="banner" role="status">
        <span>{{ t.storage.tooLarge }}</span>
        <button type="button" class="lf-chip" @click="run?.exportProjectZip()">
          {{ t.exportZip }}
        </button>
      </div>
    </div>

    <div class="window-slot" aria-live="polite">
      <div v-if="writing" class="board">
        <span class="board-label">{{ t.life.writing(writing.age ?? age) }}</span>
        <span class="board-title">{{ writing.title ?? '…' }}</span>
        <span class="board-status">{{ writing.attempt > 1 ? t.life.repairing : '' }}</span>
      </div>
      <div v-else-if="status === 'starting' || (ai.settingsOpen.value && !run?.story.value)" class="board">
        <span class="board-status">{{ ai.settingsOpen.value ? t.life.waiting : t.life.starting }}</span>
      </div>
      <div v-else-if="status === 'error'" class="board is-error" role="alert">
        <span class="board-status">{{ t.errors[run!.error.value?.type ?? 'internal'] }}</span>
        <div class="board-actions">
          <button type="button" class="lf-chip" @click="run?.retry()">
            {{ t.retry }}
          </button>
          <button type="button" class="lf-chip" @click="openSettings">
            {{ t.settings }}
          </button>
          <button type="button" class="lf-chip" @click="ai.leave()">
            {{ t.exit }}
          </button>
        </div>
      </div>
      <div v-else-if="sampleEnded" class="board">
        <span class="board-status">{{ t.life.sample.end }}</span>
        <div class="board-actions">
          <button type="button" class="lf-chip is-primary" @click="openSettings">
            {{ t.life.sample.key }}
          </button>
          <button type="button" class="lf-chip" @click="ai.leave()">
            {{ t.exit }}
          </button>
        </div>
      </div>
      <p v-else-if="fallbackHere" class="fallback">
        {{ t.life.fallback }}
      </p>
    </div>

    <div v-if="isBirthPrompt" class="free-input-slot">
      <AiFreeInput
        :placeholder="t.life.birthPlaceholder"
        :submit-label="t.life.birthSubmit"
        :input-label="t.life.birthLabel"
        :max-length="run!.freeInputLimit"
        allow-empty
        @submit="text => run?.submitFreeInput(text, true)"
      />
    </div>
    <div v-else-if="canFreeChoice" class="free-input-slot">
      <AiFreeInput
        :placeholder="t.freeInput.placeholder"
        :submit-label="t.freeInput.submit"
        :input-label="t.freeInput.label"
        :max-length="run!.freeInputLimit"
        @submit="text => run?.submitFreeInput(text)"
      />
    </div>

    <div v-if="status === 'finished'" class="scroll-slot">
      <article class="life-scroll" aria-labelledby="ai-life-scroll-title">
        <header class="scroll-head">
          <h3 id="ai-life-scroll-title" class="scroll-title">
            {{ t.life.scroll.title }}
          </h3>
          <span class="scroll-sub">{{ t.life.scroll.sub }}</span>
        </header>
        <p class="scroll-years">
          {{ t.life.scroll.years(passedYears.length) }}
        </p>
        <ol v-if="passedYears.length" class="scroll-list">
          <li v-for="year in passedYears" :key="year.id">
            <b>{{ t.life.age(yearNumber(year.id)) }}</b> {{ year.name }}
          </li>
        </ol>
        <template v-if="bonds.length">
          <p class="scroll-label">
            {{ t.life.scroll.bonds }}
          </p>
          <ul class="scroll-chips">
            <li v-for="bond in bonds" :key="bond">
              {{ bond }}
            </li>
          </ul>
        </template>
        <template v-if="traits.length">
          <p class="scroll-label">
            {{ t.life.scroll.traits }}
          </p>
          <ul class="scroll-chips">
            <li v-for="trait in traits" :key="trait">
              {{ trait }}
            </li>
          </ul>
        </template>
        <p v-if="tokens" class="scroll-usage">
          {{ t.life.scroll.usage(tokens.total, tokens.estimated) }}
        </p>
        <footer class="scroll-actions">
          <button type="button" class="lf-chip is-primary" @click="ai.begin()">
            {{ t.life.scroll.again }}
          </button>
          <button type="button" class="lf-chip" @click="run?.exportProjectZip()">
            {{ t.exportZip }}
          </button>
          <button type="button" class="lf-chip" @click="ai.leave()">
            {{ t.life.scroll.back }}
          </button>
        </footer>
      </article>
    </div>
  </div>
</template>

<style scoped>
.life-ai-layer {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
}

.life-ai-layer :is(button, .scroll-slot, .banner, .free-input-slot, .board) {
  pointer-events: auto;
}

.age-ruler {
  position: absolute;
  top: 14px;
  left: 16px;
  right: 16px;
  height: 44px;
  border-radius: 8px;
  background: #fbf9f4;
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
  background: #2f5e4e;
  transition: width 0.35s ease;
}

.decade {
  position: absolute;
  bottom: 5px;
  font-family: var(--h-mono);
  font-size: 10px;
  color: #65726c;
  transform: translateX(-50%);
}

.year-dot {
  position: absolute;
  top: 19px;
  width: 9px;
  height: 9px;
  margin: -4.5px 0 0 -4.5px;
  box-sizing: border-box;
  border: 2px solid #2f5e4e;
  border-radius: 50%;
  background: #fbf9f4;
  pointer-events: none;
}

.year-dot.is-here {
  border-color: #7c5116;
  background: #b57c2c;
}

.year-strip {
  position: absolute;
  top: 136px;
  left: 16px;
  right: 16px;
  z-index: 5;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  pointer-events: auto;
}

.year-chip {
  flex: none;
  height: 24px;
  padding: 0 8px;
  border: 1px solid rgba(47, 94, 78, 0.25);
  border-radius: 999px;
  font-size: 11px;
  color: #2f5e4e;
  background: rgba(251, 249, 244, 0.94);
  cursor: pointer;
  white-space: nowrap;
}

.year-chip.is-here {
  border-color: #b57c2c;
  color: #7c5116;
  background: #f5e6cb;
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
  background: #2f5e4e;
}

.stat {
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 12px;
  color: #65726c;
  background: #fbf9f4;
  border: 1px solid rgba(47, 94, 78, 0.16);
}

.stat b {
  color: #1e2421;
  font-family: var(--h-mono);
}

.left-tools,
.sample-note {
  position: absolute;
  top: 102px;
  left: 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lf-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid rgba(47, 94, 78, 0.35);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #2f5e4e;
  cursor: pointer;
  background: #fbf9f4;
}

.lf-chip.is-primary {
  color: #fff;
  background: #2f5e4e;
  border-color: #2f5e4e;
}

.banner-stack {
  position: absolute;
  top: 136px;
  left: 16px;
  right: 16px;
  z-index: 8;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.banner {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  color: #1e2421;
  background: #fbf9f4;
  border: 1px solid rgba(47, 94, 78, 0.35);
  box-shadow: 0 10px 24px -16px rgba(0, 0, 0, 0.35);
}

.window-slot {
  position: absolute;
  top: 120px;
  left: 16px;
  right: 16px;
  bottom: 36%;
  display: grid;
  place-items: center;
  pointer-events: none;
}

.board {
  display: grid;
  gap: 6px;
  justify-items: center;
  max-width: min(100%, 380px);
  padding: 12px 18px;
  border-radius: 10px;
  text-align: center;
  color: #1e2421;
  background: rgba(251, 249, 244, 0.96);
  border: 1px solid rgba(47, 94, 78, 0.28);
  box-shadow: 0 16px 36px -22px rgba(0, 0, 0, 0.35);
}

.board.is-error {
  border-color: #b43c2f;
}

.board-label {
  font-size: 12px;
  color: #2f5e4e;
  font-weight: 600;
}

.board-title {
  font-family: var(--h-story);
  font-size: 20px;
  font-weight: 800;
}

.board-status {
  font-size: 13px;
  color: #4f5c56;
}

.board-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
}

.fallback {
  align-self: end;
  margin: 0;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: #2f5e4e;
  background: rgba(251, 249, 244, 0.92);
}

.free-input-slot {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 8px;
  z-index: 6;
  color: #1e2421;
}

.free-input-slot :deep(input) {
  color: #1e2421;
  background: #fbf9f4;
  border-color: rgba(47, 94, 78, 0.38);
}

.free-input-slot :deep(input::placeholder) {
  color: #65726c;
}

.free-input-slot :deep(button) {
  color: #fff;
  background: #2f5e4e;
  border-color: #2f5e4e;
}

.scroll-slot {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(22, 28, 25, 0.68);
  backdrop-filter: blur(4px);
}

.life-scroll {
  display: grid;
  gap: 10px;
  box-sizing: border-box;
  width: min(100%, 380px);
  max-height: 100%;
  overflow: auto;
  padding: 18px 20px;
  border-radius: 10px;
  color: #1e2421;
  background: #f8f4ea;
  border: 1px solid rgba(47, 94, 78, 0.25);
  box-shadow: 0 24px 48px -22px rgba(0, 0, 0, 0.6);
}

.scroll-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-bottom: 8px;
  border-bottom: 1px dashed rgba(47, 94, 78, 0.35);
}

.scroll-title {
  margin: 0;
  font-family: var(--h-story);
  font-size: 20px;
  font-weight: 800;
}

.scroll-sub,
.scroll-label,
.scroll-usage {
  margin: 0;
  font-size: 12px;
  color: #65726c;
}

.scroll-years {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.scroll-list {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 13px;
}

.scroll-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
}

.scroll-chips li {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(47, 94, 78, 0.12);
}

.scroll-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 4px;
}
</style>
