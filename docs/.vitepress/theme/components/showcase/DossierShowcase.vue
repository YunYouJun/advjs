<script setup lang="ts">
import type { Exhibit } from '../../composables/exhibit'
import { watch } from 'vue'
import { useExhibit } from '../../composables/exhibit'
import { useExhibitMemory } from '../../composables/exhibit-memory'
import script from './stories/compiled/dossier.json'

defineProps<{ en: boolean }>()
const { markCaseClosed } = useExhibitMemory()
const { state, lineKey, trail, line, choices, choose, reset, busy } = useExhibit(script as unknown as Exhibit)
defineExpose({ state, lineKey, trail, script })

watch(() => Boolean(state.value.variables.caseClosed), (closed) => {
  if (closed)
    markCaseClosed()
})

const evidence = [
  { key: 'hasTicketStub', zh: '票根', en: 'Ticket stub' },
  { key: 'hasPlatformLog', zh: '站台日志', en: 'Platform log' },
  { key: 'hasKeycard', zh: '门卡', en: 'Keycard' },
]
</script>

<template>
  <div class="desk" data-adv-ui="game">
    <header>
      <span>{{ en ? 'Platform records' : '站台档案' }} · 23:42</span>
      <button type="button" :disabled="busy" @click="reset">
        {{ en ? 'Replay' : '重演' }}
      </button>
    </header>
    <div class="tags" role="group" :aria-label="en ? 'Evidence' : '证物'">
      <span v-for="item in evidence" :key="item.key" :class="{ pinned: state.variables[item.key] }">
        {{ state.variables[item.key] ? '✓' : '○' }} {{ en ? item.en : item.zh }}
      </span>
    </div>
    <div class="testimony" aria-live="polite">
      {{ line }}
    </div>
    <div v-if="state.variables.caseClosed" class="closed">
      {{ en ? 'Closed' : '结案' }}
    </div>
    <div v-else class="entries" :aria-busy="busy">
      <button
        v-for="(choice, i) in choices" :key="choice.id" type="button"
        :disabled="busy || choice.locked"
        :aria-label="choice.locked ? (en ? 'Redacted' : '证据不足，内容已涂黑') : undefined"
        @click="choose(choice)"
      >
        <small>0{{ i + 1 }}</small>
        <span :class="{ redacted: choice.locked }">{{ choice.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.desk {
  --ink: #342c23;
  --signal: #a8321c;
  --paper: #f0e1c4;
  --rule: rgb(96 70 39 / 30%);
  min-height: 425px;
  padding: clamp(20px, 5%, 48px);
  background: linear-gradient(100deg, #926a2f0d, transparent 60%), var(--paper);
  border: 1px solid color-mix(in srgb, var(--rule) 75%, transparent);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 45%),
    0 8px 20px -12px rgb(52 44 35 / 18%);
  color: var(--ink);
  font: 15px/1.6 var(--vp-font-family-mono);
}

.dark .desk {
  --ink: #f5e7d0;
  --signal: #ff987d;
  --paper: #362b20;
  --rule: rgb(248 223 184 / 35%);
  border-color: rgb(248 223 184 / 16%);
  background: radial-gradient(ellipse at top left, #50402c, var(--paper) 80%);
  box-shadow:
    inset 0 1px 0 rgb(255 244 220 / 14%),
    0 12px 28px -10px rgb(0 0 0 / 45%);
}

.dark .desk .entries span::after {
  background: #14110f;
  box-shadow: inset 0 0 0 1px rgb(248 223 184 / 16%);
}

header,
.tags,
.entries button {
  display: flex;
  align-items: center;
}

header {
  justify-content: space-between;
  border-bottom: 3px double currentColor;
  padding-bottom: 12px;
  letter-spacing: 0.06em;
}

header button {
  font-size: 14px;
}

.tags {
  gap: 8px 14px;
  flex-wrap: wrap;
  margin: 20px 0;
}

.tags span {
  padding: 5px 10px;
  border: 1px dashed var(--rule);
  font-size: 13px;
}

.tags .pinned {
  border: 1px solid;
  color: var(--signal);
  background: #ffffff0a;
  transform: rotate(-2deg);
}

.testimony {
  min-height: 4.8em;
  font: 600 18px/1.65 var(--adv-font-story);
}

.entries button {
  width: 100%;
  gap: 20px;
  padding: 12px 0;
  border-top: 1px solid var(--rule);
  text-align: left;
}

.entries button:last-child {
  border-bottom: 1px solid var(--rule);
}

button:enabled:hover,
.entries button:enabled small {
  color: var(--signal);
}

.entries span {
  position: relative;
  transition: background-color 520ms ease-out 160ms;
}

.entries span::after {
  content: '';
  position: absolute;
  inset: 0 -4px;
  background: #171513;
  transform-origin: right;
  transform: scaleX(0) rotate(-0.8deg);
  transition: transform 460ms cubic-bezier(0.2, 0.64, 0.3, 1);
}

.entries .redacted {
  user-select: none;
  color: transparent;
  /* The ink hides this highlight until it peels back. */
  background-color: color-mix(in srgb, var(--signal) 18%, transparent);
  transition: none;
}

.entries .redacted::after {
  transform: scaleX(1) rotate(-0.8deg);
}

.closed {
  width: fit-content;
  margin: 30px auto;
  padding: 10px 22px;
  border: 5px double;
  border-radius: 3px;
  transform: rotate(-12deg);
  color: var(--signal);
  font: 900 38px/1.2 var(--adv-font-story);
  letter-spacing: 0.18em;
  animation: close-file 240ms ease-out;
}

@keyframes close-file {
  from {
    opacity: 0;
    transform: scale(1.6) rotate(-12deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .closed,
  .entries span,
  .entries span::after {
    animation: none;
    transition: none;
  }
}
</style>
