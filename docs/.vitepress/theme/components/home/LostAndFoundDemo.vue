<script setup lang="ts">
import type { Exhibit } from '../../composables/exhibit'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useExhibit } from '../../composables/exhibit'
import { useExhibitMemory } from '../../composables/exhibit-memory'
import { prefersReducedMotion, useHomeCopy } from '../../composables/home'
import JsonCode from '../JsonCode.vue'
import script from './data/stories/compiled/lost-and-found.json'
import TramSeat from './TramSeat.vue'

const props = withDefaults(defineProps<{
  mode?: 'compact' | 'expanded'
  locale?: 'zh' | 'en'
}>(), { mode: 'compact' })

const emit = defineEmits<{ step: [] }>()

const t = useHomeCopy()
const en = computed(() => (props.locale ?? t.value.locale) === 'en')
const { memory, hasAnyMemory, markUmbrellaReturned, clearExhibitMemory } = useExhibitMemory()
const { state, lineKey, trail, line, choices, choose, reset, busy } = useExhibit(script as Exhibit)
defineExpose({ state, lineKey, trail, script })

const englishLines: Record<string, string> = {
  'station#node-1': 'This clear umbrella has ridden the last tram three times. Tonight, someone’s finally here for it.',
  'station#node-4': 'LN-07. The handle is engraved “1997-07”. That’s the number the old man outside gave us.',
  'station#node-8': 'That July, he said, his daughter met him at the station for the first time. Look, a ring of rain on the seat.',
  'station#node-11': 'Let’s wait one more stop. Some people walk slowly. Give him a little more time.',
}
const englishActions: Record<string, string> = {
  tag: 'Inspect tag',
  wait: 'Leave it here',
}

const container = ref<HTMLElement>()
const wide = ref(false)
const compare = ref(props.mode === 'expanded')
const both = computed(() => wide.value && compare.value)
const ledger = ref(false)
const returned = computed(() => state.value.variables.umbrellaStatus === 'returned')
const stamp = computed(() => choices.value.find(choice => choice.target.nodeId === 'return'))
const actions = computed(() => choices.value.filter(choice => choice !== stamp.value))
const inspectorState = computed(() => ({
  cursor: state.value.cursor,
  variables: state.value.variables,
  ...(hasAnyMemory.value
    ? {
        shared: {
          umbrellaReturned: memory.umbrellaReturned,
          caseClosed: memory.caseClosed,
        },
      }
    : {}),
}))

watch(returned, (done) => {
  if (done)
    markUmbrellaReturned()
})

let observer: ResizeObserver | undefined
onMounted(() => {
  const el = container.value!
  const measure = () => {
    wide.value = el.clientWidth >= 660
  }
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())

function selectView(showLedger: boolean) {
  compare.value = false
  ledger.value = showLedger
}

function replay() {
  ledger.value = false
  emit('step')
  return reset()
}

function pickChoice(choice: (typeof choices.value)[number]) {
  emit('step')
  return choose(choice)
}

// Only follow the stamp once. Replay, switching views or leaving cancels the cut back to the tram.
watch([returned, ledger, both], ([done, inLedger, comparing], [wasDone], onCleanup) => {
  if (props.mode !== 'compact' || !done || wasDone || !inLedger || comparing)
    return
  if (prefersReducedMotion())
    return selectView(false)
  const timer = setTimeout(selectView, 900, false)
  onCleanup(() => clearTimeout(timer))
})
</script>

<template>
  <div ref="container" class="lost" :class="{ both, ledger }" data-adv-ui="game">
    <div class="tools">
      <div class="brass" role="group" :aria-label="en ? 'View' : '视图'">
        <button type="button" :aria-pressed="!both && !ledger" @click="selectView(false)">
          {{ en ? 'Tram' : '车厢' }}
        </button>
        <button type="button" :aria-pressed="!both && ledger" @click="selectView(true)">
          {{ en ? 'Ledger' : '登记簿' }}
        </button>
      </div>
      <button v-if="wide" class="compare" type="button" :aria-pressed="both" @click="compare = !compare">
        {{ en ? 'Side by side' : '并排对照' }} <i aria-hidden="true" />
      </button>
      <button type="button" class="replay" :disabled="busy" @click="replay">
        {{ en ? 'Replay' : '重演' }}
      </button>
    </div>

    <div class="views">
      <div class="tram" role="img" :aria-label="returned ? (en ? 'A water ring on the empty seat' : '空座位上只留下一圈水迹') : (en ? 'A clear umbrella on a rainy night tram' : '雨夜电车座位上的透明伞')">
        <TramSeat :returned="returned" :water-ring="!!state.variables.waterRing" />
      </div>
      <div class="paper">
        <strong>{{ en ? 'Lost property' : '失物登记簿' }}</strong>
        <div class="rules">
          <div>{{ en ? 'No.' : '编号' }}</div>
          <div>{{ en ? 'Item' : '物品' }}</div>
          <div>{{ en ? 'Status' : '状态' }}</div>
          <div>{{ en ? 'Receipt' : '签收' }}</div>
          <div class="code">
            LN-07
          </div>
          <div>{{ en ? 'Clear umbrella' : '透明雨伞' }}</div>
          <div>{{ returned ? (en ? 'Returned' : '已归还') : (en ? 'Waiting' : '待认领') }}</div>
          <div>
            <button
              v-if="stamp" type="button" class="seal" :disabled="busy"
              :aria-label="en ? 'Stamp as returned' : '盖章归还'" @click="pickChoice(stamp)"
            >
              {{ en ? 'Stamp' : '盖章' }}
            </button>
            <span v-else-if="returned" class="seal printed">{{ en ? 'Returned' : '已归还' }}</span>
          </div>
          <template v-if="returned">
            <div class="claim-cell" aria-hidden="true" />
            <div class="claim-cell">
              {{ en ? 'Claimant' : '认领人' }}
            </div>
            <div class="claim-cell code">
              {{ state.variables.claimant }}
            </div>
            <div class="claim-cell" aria-hidden="true" />
          </template>
        </div>
        <p v-if="memory.caseClosed" class="marginalia">
          {{ en ? 'Note · 23:42 platform file closed' : '旁注 · 23:42 站台档案已核销' }}
        </p>
      </div>
    </div>
    <div class="line" aria-live="polite">
      <b>{{ en ? 'Xiaoyun' : '小云' }}</b>
      <span :lang="en ? 'en' : 'zh-CN'">{{ en ? englishLines[lineKey] ?? line : line }}</span>
    </div>
    <div class="actions">
      <button v-for="action in actions" :key="action.id" type="button" :disabled="busy" @click="pickChoice(action)">
        {{ en ? englishActions[action.target.nodeId] ?? action.label : action.label }}
      </button>
      <button v-if="stamp" type="button" class="to-ledger" @click="selectView(true)">
        {{ en ? 'Open ledger to return' : '翻开登记簿归还' }}
      </button>
    </div>
    <details v-if="mode === 'compact'">
      <summary>{{ en ? 'Runtime state' : '幕后状态' }}</summary>
      <JsonCode class="state-json" :value="inspectorState" />
      <button v-if="hasAnyMemory" type="button" class="clear-memory" @click="clearExhibitMemory">
        {{ en ? 'Clear shared memory' : '清除跨作品记忆' }}
      </button>
    </details>
  </div>
</template>

<style scoped>
.lost {
  --brass: #805e2c;
  --story: var(--adv-font-story);
  max-width: 680px;
  margin-inline: auto;
  font-size: 14px;
  color: var(--vp-c-text-1);
}

.lost.both {
  max-width: 100%;
}

.dark .lost {
  --brass: #dfc08d;
}

.tools,
.brass,
.compare,
.line,
.actions {
  display: flex;
  align-items: center;
}

.tools {
  gap: 16px;
  padding: 12px 0;
}

button {
  cursor: pointer;
}

.brass {
  border: 1px solid var(--brass);
  border-radius: 30px;
  overflow: hidden;
  color: var(--brass);
}

.brass button {
  min-width: 72px;
  padding: 4px 12px;
  line-height: 22px;
}

.brass button:focus-visible {
  outline-offset: -4px;
}

.brass button[aria-pressed='true'] {
  background: var(--brass);
  color: var(--vp-c-bg);
  box-shadow: inset 0 2px 4px #27160033;
}

.compare {
  gap: 8px;
  margin-left: auto;
}

.compare i {
  width: 32px;
  padding: 3px;
  border-radius: 20px;
  background: var(--vp-c-default-soft);
}

.compare i::after {
  content: '';
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--vp-c-text-3);
  transition: transform 180ms;
}

.compare[aria-pressed='true'] i {
  background: var(--brass);
}

.compare[aria-pressed='true'] i::after {
  background: var(--vp-c-bg);
  transform: translateX(14px);
}

.replay {
  margin-left: auto;
  padding-left: 16px;
  border-left: 1px solid var(--vp-c-divider);
}

.compare + .replay {
  margin-left: 0;
}

.replay:hover,
.actions button:hover {
  color: var(--brass);
}

.views {
  display: grid;
  gap: 4px;
  grid-template-columns: minmax(0, 1fr);
}

.tram,
.paper {
  aspect-ratio: 45 / 32;
  min-width: 0;
  width: 100%;
  position: relative;
}

.tram svg {
  display: block;
  width: 100%;
  height: 100%;
}

.paper {
  --ink: #392d20;
  --rule: #75552f70;
  --red: #a8321c;
  display: none;
  padding: 0 4% 4%;
  font-family: var(--story);
  text-align: center;
  color: var(--ink);
  background: linear-gradient(108deg, #ead6bb, #f8ecd7 32%, #f0dfc7);
  container-type: inline-size;
}

.dark .paper {
  --ink: #f5e3c5;
  --rule: #cca77966;
  --red: #ff977c;
  background: linear-gradient(108deg, #30271e, #40352a 35%, #32281e);
}

.paper strong {
  display: block;
  font-size: 4.8cqi;
  line-height: 15cqi;
  letter-spacing: 0.24em;
  text-indent: 0.24em;
}

.rules {
  display: grid;
  grid-template-columns: 18% 27% 25% 30%;
  grid-template-rows: 10cqi 13cqi 11cqi;
  height: 56cqi;
  line-height: 1.15;
  border-top: 1px solid var(--ink);
  border-right: 1px solid var(--rule);
  background: repeating-linear-gradient(transparent 0 calc(11cqi - 1px), var(--rule) calc(11cqi - 1px) 11cqi) 0 23cqi /
    100% 33cqi no-repeat;
}

.rules > div {
  position: relative;
  display: grid;
  place-items: center;
  padding: 0 2px;
  font-size: clamp(12px, 3.65cqi, 17px);
  border-bottom: 1px solid var(--rule);
}

.rules > div:nth-child(-n + 4) {
  font-size: clamp(12px, 3.4cqi, 16px);
  border-bottom-color: var(--ink);
}

.rules > div::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-left: 1px solid var(--rule);
}

.rules > div:nth-child(n + 5):nth-child(-n + 8)::before {
  height: 46cqi;
}

.rules > .claim-cell {
  border-bottom: 0;
  font-size: clamp(12px, 3.4cqi, 15px);
}

.rules > .claim-cell::before {
  content: none;
}

.rules .code {
  font-family: var(--vp-font-family-mono);
}

.seal {
  transform: rotate(-9deg);
  padding: 1.3cqi 2cqi;
  border: 1.5px solid;
  border-radius: 3px;
  font-size: 5cqi;
  font-weight: 700;
  color: var(--red);
}

button.seal:hover {
  box-shadow: 0 0 0 2px currentColor;
}

.printed {
  border: 3px double;
  transform: rotate(-14deg) translateY(1cqi);
  animation: stamp 260ms ease-out;
}

.marginalia {
  position: absolute;
  inset: auto 4% 1.6cqi;
  margin: 0;
  color: var(--ink);
  opacity: 0.72;
  font: 500 clamp(10px, 2.5cqi, 12px) / 1.2 var(--story);
  letter-spacing: 0.04em;
  text-align: right;
  pointer-events: none;
}

.clear-memory {
  margin-top: 8px;
  padding: 2px 0;
  font-size: 12px;
  color: var(--vp-c-text-2);
  text-decoration: underline;
  text-underline-offset: 4px;
}

.clear-memory:hover {
  color: var(--brass);
}

@keyframes stamp {
  from {
    opacity: 0;
    transform: rotate(-14deg) translateY(1cqi) scale(1.6);
  }
}

.ledger .tram,
.ledger .to-ledger,
.both .to-ledger {
  display: none;
}

.ledger .paper,
.both .tram,
.both .paper {
  display: block;
}

.both .views {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.line {
  gap: 1em;
  margin-top: 14px;
  align-items: baseline;
  font: 17px/1.8 var(--story);
}

.line b {
  flex: none;
}

.actions {
  flex-wrap: wrap;
  gap: 0 22px;
}

.actions button {
  padding-block: 10px;
  text-decoration: underline;
  text-underline-offset: 6px;
}

details {
  margin-top: 12px;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

summary {
  cursor: pointer;
}

.state-json {
  margin-top: 8px;
  padding: 12px 14px;
  font-size: 12.5px;
}

@media (max-width: 639px) {
  .brass button,
  .replay {
    min-height: 36px;
  }

  .line {
    font-size: 15.5px;
    line-height: 1.75;
  }
}

@media (prefers-reduced-motion: reduce) {
  .compare i::after {
    transition: none;
  }

  .printed {
    animation: none;
  }
}
</style>
