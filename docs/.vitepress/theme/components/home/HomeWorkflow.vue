<script setup lang="ts">
import type { Client } from './data/workflow'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useHomeCopy, useInView, useReducedMotion } from '../../composables/home'
import { computeTypewriterSchedule } from '../../composables/typewriter'
import { clients, skills, workflowSteps } from './data/workflow'
import HomeSegmented from './HomeSegmented.vue'
import HomeWorkflowStage from './HomeWorkflowStage.vue'

const t = useHomeCopy()
const copy = computed(() => t.value.workflow)
const client = ref<Client>('codex')
const options = computed(() => clients.map((value, i) => ({
  value,
  label: ['Codex', 'Claude Code', 'Cursor', copy.value.noMcp][i],
  id: `workflow-${value}`,
  controls: 'workflow-panel',
})))
const clientLabel = computed(() => options.value[clients.indexOf(client.value)].label)
const steps = computed(() => workflowSteps(copy.value, client.value))
const active = ref(0)
const current = computed(() => steps.value[active.value])
const nonce = ref(0)
const reduced = useReducedMotion()
const mounted = ref(false)
const visible = useInView(useTemplateRef('layout'), 0.35, '0px', true)
const hidden = ref(false)
function visibility() {
  hidden.value = document.hidden
}
onMounted(() => {
  mounted.value = true
  visibility()
  document.addEventListener('visibilitychange', visibility)
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', visibility))

// The progress animation is the clock. Pausing CSS freezes the characters,
// scene beats and remaining reading time together, even across tab changes.
const mode = ref<'auto' | 'manual' | 'paused' | 'ended'>('auto')
const fixed = ref(false)
const running = computed(() => visible.value && !hidden.value && !reduced.value && !['paused', 'ended'].includes(mode.value))
const speed = 16
const settle = computed(() => Math.max(
  1800 + (nonce.value ? 160 : 0),
  computeTypewriterSchedule(current.value.command, speed).totalDuration + 100,
))
const action = computed(() => mode.value === 'auto' ? copy.value.pause : mode.value === 'ended' ? copy.value.restart : copy.value.resume)

function show(i: number, auto = false) {
  active.value = i
  nonce.value++
  fixed.value = !auto
  mode.value = auto ? 'auto' : 'manual'
}

function switchClient(value: string) {
  client.value = value as Client
  show(active.value)
}

function advance() {
  if (mode.value !== 'auto' || reduced.value)
    return
  if (active.value === steps.value.length - 1)
    mode.value = 'ended'
  else
    show(active.value + 1, true)
}

function toggle() {
  if (mode.value === 'ended')
    show(0, true)
  else
    mode.value = mode.value === 'auto' ? 'paused' : 'auto'
}

watch(reduced, (value) => {
  if (value)
    mode.value = 'manual'
})
</script>

<template>
  <section id="workflow" tabindex="-1" class="h-section workflow" aria-labelledby="workflow-title">
    <header class="h-head">
      <a class="h-anchor h-hud" href="#workflow">{#workflow}</a>
      <h2 id="workflow-title" class="h-title">
        {{ copy.title }}
      </h2>
      <p class="h-lead">
        {{ copy.lead }}
      </p>
    </header>
    <div ref="layout" class="layout" :class="{ frozen: !running }">
      <div class="controls">
        <HomeSegmented :model-value="client" :options="options" :label="copy.clients" @update:model-value="switchClient" />
        <ol class="steps">
          <li v-for="(step, i) in steps" :key="step.title" :class="{ selected: i === active }">
            <button type="button" class="step h-card" :aria-current="active === i ? 'step' : undefined" :aria-label="step.title" @click="show(i)">
              <span class="h-hud">0{{ i + 1 }}</span>
              <span class="body">
                <strong>{{ step.title }}</strong>
                <span v-if="active === i" class="detail">{{ step.text }}</span>
              </span>
              <span
                v-if="active === i && !reduced && mode !== 'manual' && mode !== 'ended'"
                :key="nonce" class="progress" :style="{ animationDelay: `${settle}ms` }"
                aria-hidden="true" @animationend="advance"
              />
            </button>
          </li>
        </ol>
        <div class="mobile">
          <strong>{{ current.title }}</strong>
          <div class="detail">
            {{ current.text }}
          </div>
        </div>
      </div>
      <HomeWorkflowStage
        id="workflow-panel" role="tabpanel" :aria-labelledby="`workflow-${client}`"
        :client="client" :label="clientLabel"
        :step="active" :nonce="nonce" :command="current.command" :speed="speed"
        :action="action" :instant="reduced || fixed" :mounted="mounted" :reduced="reduced" :ended="mode === 'ended'"
        @toggle="toggle" @replay="show(active)"
      />
    </div>
    <div class="skills">
      <a v-for="(skill, i) in skills" :key="skill.name" :href="skill.link">
        <span>{{ skill.name }}</span>{{ copy.skills[i] }}
      </a>
    </div>
    <div class="links">
      <a class="h-link" href="/guide/quick-start">{{ copy.guide }} →</a>
      <a class="h-link" href="/ai/">{{ copy.more }} →</a>
    </div>
  </section>
</template>

<style scoped>
.workflow.h-section {
  scroll-margin-top: calc(var(--vp-nav-height) - 52px);
}
.workflow .h-head {
  margin-bottom: 28px;
  max-width: 56rem;
}
.layout,
.steps,
.skills {
  display: grid;
}
.layout {
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
}
.controls {
  min-width: 0;
}
.controls :deep(.h-seg) {
  overflow-x: auto;
  white-space: nowrap;
  display: flex;
  width: fit-content;
}
.controls :deep(.h-seg > button) {
  padding-inline: 9px;
  font-size: 13px;
}
.steps {
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
  gap: 6px;
}
.step.h-card {
  --fill: transparent;
  --line: transparent;
  display: flex;
  align-items: baseline;
  gap: 14px;
  width: 100%;
  min-height: 52px;
  text-align: left;
  padding: 12px 16px;
  overflow: hidden;
}
.step:hover {
  --fill: var(--vp-c-default-soft);
}
.selected .step {
  --line: var(--vp-c-divider);
  --fill: var(--vp-c-bg-soft);
}
.selected .step::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--vp-c-brand-1);
}
.h-hud {
  color: var(--vp-c-text-2);
}
.h-anchor {
  color: var(--vp-c-brand-1);
}
strong {
  font: 900 20px/26px var(--h-story);
}
.detail {
  display: block;
  margin-top: 6px;
  font: 14px/1.55 var(--h-system);
  color: var(--vp-c-text-2);
}
.mobile {
  display: none;
}
.progress {
  position: absolute;
  inset: auto 0 0;
  height: 2px;
  background: var(--vp-c-brand-1);
  transform-origin: left;
  animation: progress 2800ms linear both;
}
.frozen .progress,
.frozen :deep(.stage-root *) {
  animation-play-state: paused !important;
}
@keyframes progress {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}
.skills {
  margin-top: 32px;
}
.skills a {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  border-bottom: 1px solid var(--vp-c-divider);
  font: 13px/1.5 var(--h-system);
  color: var(--vp-c-text-2);
}
.skills span {
  flex: none;
  border: 1px solid var(--vp-c-divider);
  border-radius: var(--h-radius-sm);
  padding: 4px 7px;
  color: var(--vp-c-text-1);
  font: 13px var(--h-mono);
}
.skills a:hover span {
  border-color: var(--vp-c-brand-1);
}
.links {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 24px;
  margin-top: 20px;
  font-size: 14px;
}
@media (min-width: 960px) {
  .workflow.h-section {
    scroll-margin-top: calc(var(--vp-nav-height) - 128px);
  }
  .layout {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    gap: 32px;
    align-items: start;
  }
  .skills {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    column-gap: 24px;
    margin-top: 40px;
  }
  .skills a {
    min-height: 64px;
  }
}
@media (min-width: 640px) and (max-width: 959px) {
  .selected .step {
    min-height: 108px;
  }
}
@media (max-width: 639px) {
  .steps {
    display: flex;
    margin-top: 8px;
    gap: 3px;
  }
  li {
    flex: 1;
  }
  .selected {
    flex: 3;
  }
  .step.h-card {
    min-height: 48px;
    padding: 4px;
    gap: 4px;
    align-items: center;
    justify-content: center;
  }
  .body,
  .step .detail {
    display: none;
  }
  .selected .body {
    display: block;
  }
  .body strong {
    font: 600 12px/1.2 var(--h-system);
  }
  .mobile {
    display: block;
    margin-top: 8px;
    min-height: 76px;
  }
  .mobile strong {
    font-size: 17px;
  }
  .detail {
    margin-top: 2px;
  }
}
</style>
