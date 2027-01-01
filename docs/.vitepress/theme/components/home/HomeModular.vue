<script setup lang="ts">
import { computed, defineAsyncComponent, h, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { useHomeCopy, useInView, useTimer } from '../../composables/home'
import HomeRich from './HomeRich.vue'
import HomeSegmented from './HomeSegmented.vue'

const LostAndFoundDemo = defineAsyncComponent({
  loader: () => import('./LostAndFoundDemo.vue'),
  delay: 0,
  loadingComponent: {
    render: () => h('div', { 'class': 'exhibit-placeholder', 'aria-hidden': 'true' }),
  },
})
const nearExhibit = useInView(useTemplateRef<HTMLElement>('exhibit'), 0, '300px')
// Once visited, keep the player's choices when scrolling away and back.
const activated = computed<boolean>(previous => previous || nearExhibit.value)

type Mode = 'game' | 'embed'
type PipelineNode = 'source' | 'compiler' | 'program' | 'runtime' | 'target'

interface Token {
  text: string
  kind?: string
}

const t = useHomeCopy()

const modes = computed(() => [
  { value: 'game', label: t.value.modular.game, id: 'modular-tab-game', controls: 'modular-panel' },
  { value: 'embed', label: t.value.modular.embed, id: 'modular-tab-embed', controls: 'modular-panel' },
])

const mode = defineModel<Mode>({ default: 'game' })
const hoveredNode = ref<PipelineNode | null>(null)
const pulsing = ref(false)
const pulseTimer = useTimer()
let pulseFrame = 0

function triggerPulse() {
  cancelAnimationFrame(pulseFrame)
  pulsing.value = false
  pulseTimer.clear()
  pulseFrame = requestAnimationFrame(() => {
    pulsing.value = true
    pulseTimer.start(() => {
      pulsing.value = false
    }, 600)
  })
}

onBeforeUnmount(() => cancelAnimationFrame(pulseFrame))

watch(mode, triggerPulse)

// Map each pipeline node to the line indices that genuinely appear in the snippet below.
const GAME_LINES: Record<PipelineNode, number[]> = {
  source: [4, 6, 7],
  compiler: [],
  program: [],
  runtime: [],
  target: [],
}
const EMBED_LINES: Record<PipelineNode, number[]> = {
  source: [],
  compiler: [],
  program: [2, 4],
  runtime: [1, 4, 6],
  target: [5],
}

function onNodeEnter(node: PipelineNode, event: PointerEvent) {
  if (event.pointerType === 'mouse')
    hoveredNode.value = node
}

function onNodeLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse')
    hoveredNode.value = null
}

function onNodeClick(node: PipelineNode) {
  hoveredNode.value = hoveredNode.value === node ? null : node
}

function isLineLit(index: number) {
  if (!hoveredNode.value)
    return false
  const map = mode.value === 'game' ? GAME_LINES : EMBED_LINES
  return map[hoveredNode.value].includes(index)
}

const tree = `last-tram/
├── adv.config.json
├── adv/
│   ├── chapters/
│   │   └── tram.adv.md
│   ├── characters/
│   │   └── xiaoyun.character.md
│   └── world.md
└── public/`

const embed = computed(() => `// ${t.value.modular.embedComment}
const { createAdvRuntime } = await import('@advjs/core/runtime')
const program = await stories.load('keeper')

const runtime = createAdvRuntime({ program, plugins })
runtime.subscribe(state => renderDialog(state))
await runtime.start()`)

function highlight(code: string): Token[][] {
  const re = /(\/\/.*$)|('(?:[^'\\]|\\.)*')|\b(const|await|import|from)\b|([a-z_]\w*)(?=\()|([├└│─]+)/gi
  return code.split('\n').map((line) => {
    const tokens: Token[] = []
    let last = 0
    for (const m of line.matchAll(re)) {
      if (m.index! > last)
        tokens.push({ text: line.slice(last, m.index) })
      const kind = m[1] ? 'comment' : m[2] ? 'str' : m[3] ? 'kw' : m[4] ? 'fn' : 'muted'
      tokens.push({ text: m[0], kind })
      last = m.index! + m[0].length
    }
    tokens.push({ text: line.slice(last) })
    return tokens
  })
}

const code = computed(() => highlight(mode.value === 'game' ? tree : embed.value))
</script>

<template>
  <section id="compose" tabindex="-1" class="h-section modular" aria-labelledby="modular-title">
    <header class="h-head">
      <a class="h-anchor h-hud" href="#compose">{#compose}</a>
      <h2 id="modular-title" class="h-title">
        {{ t.modular.title }}
      </h2>
      <p class="h-lead">
        {{ t.modular.lead }}
      </p>
    </header>

    <div ref="exhibit" class="example">
      <h3>{{ t.locale === 'en' ? 'Lost and Found' : '失物招领处' }}</h3>
      <p class="example-lead">
        {{ t.modular.exhibitLead }}
      </p>
      <LostAndFoundDemo v-if="activated" @step="triggerPulse" />
      <div v-else class="exhibit-placeholder" aria-hidden="true" />
      <a class="h-link" href="/resources/showcases">{{ t.locale === 'en' ? 'Visit the exhibition' : '前往互动个展查看更多案例' }} →</a>
    </div>

    <HomeSegmented
      class="modes"
      :model-value="mode"
      :label="t.modular.modes"
      :options="modes"
      @update:model-value="value => mode = value as Mode"
    />

    <div
      id="modular-panel"
      class="panel"
      :class="`is-${mode}`"
      role="tabpanel"
      :aria-labelledby="`modular-tab-${mode}`"
    >
      <div class="pipeline h-card" :class="{ 'is-pulsing': pulsing }">
        <div class="group">
          <span class="group-label">{{ t.modular.build }}</span>
          <div class="group-row">
            <div
              class="node"
              tabindex="0"
              @pointerenter="onNodeEnter('source', $event)"
              @pointerleave="onNodeLeave($event)"
              @click="onNodeClick('source')"
              @focus="hoveredNode = 'source'"
              @blur="hoveredNode = null"
            >
              <span class="node-name">.adv.md</span>
              <span class="node-note">{{ t.modular.source }}</span>
            </div>
            <i class="wire" aria-hidden="true" />
            <div
              class="node"
              tabindex="0"
              @pointerenter="onNodeEnter('compiler', $event)"
              @pointerleave="onNodeLeave($event)"
              @click="onNodeClick('compiler')"
              @focus="hoveredNode = 'compiler'"
              @blur="hoveredNode = null"
            >
              <span class="node-name">@advjs/core/compiler</span>
              <span class="node-note">{{ t.modular.compiler }}</span>
            </div>
          </div>
        </div>

        <i class="wire" aria-hidden="true" />

        <div
          class="node is-data"
          tabindex="0"
          @pointerenter="onNodeEnter('program', $event)"
          @pointerleave="onNodeLeave($event)"
          @click="onNodeClick('program')"
          @focus="hoveredNode = 'program'"
          @blur="hoveredNode = null"
        >
          <span class="node-name">RuntimeProgram</span>
          <span class="node-note">{{ t.modular.program }}</span>
        </div>

        <i class="wire" aria-hidden="true" />

        <div class="group">
          <span class="group-label">{{ t.modular.player }}</span>
          <div class="group-row">
            <div
              class="node"
              tabindex="0"
              @pointerenter="onNodeEnter('runtime', $event)"
              @pointerleave="onNodeLeave($event)"
              @click="onNodeClick('runtime')"
              @focus="hoveredNode = 'runtime'"
              @blur="hoveredNode = null"
            >
              <span class="node-name">@advjs/core/runtime</span>
              <span class="node-note">{{ t.modular.runtime }}</span>
            </div>
            <i class="wire stack-only" aria-hidden="true" />
            <svg class="fork" viewBox="0 0 48 160" preserveAspectRatio="none" aria-hidden="true">
              <path class="fork-path to-game" d="M0 80 C24 80 24 32 48 32" />
              <path class="fork-path to-embed" d="M0 80 C24 80 24 128 48 128" />
            </svg>
            <div class="targets">
              <div
                class="node target is-game"
                tabindex="0"
                @pointerenter="onNodeEnter('target', $event)"
                @pointerleave="onNodeLeave($event)"
                @click="onNodeClick('target')"
                @focus="hoveredNode = 'target'"
                @blur="hoveredNode = null"
              >
                <span class="node-name">advjs + @advjs/client</span>
                <span class="node-note">{{ t.modular.client }}</span>
              </div>
              <div
                class="node target is-embed"
                tabindex="0"
                @pointerenter="onNodeEnter('target', $event)"
                @pointerleave="onNodeLeave($event)"
                @click="onNodeClick('target')"
                @focus="hoveredNode = 'target'"
                @blur="hoveredNode = null"
              >
                <span class="node-name">{{ t.modular.host }}</span>
                <span class="node-note">{{ t.modular.hostNote }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Transition name="detail-fade" mode="out-in">
        <div :key="mode" class="detail">
          <pre class="code h-ink"><code><span v-for="(line, i) in code" :key="`${mode}-${i}`" class="code-line" :class="{ 'is-lit': isLineLit(i) }"><span v-for="(tok, j) in line" :key="j" :class="tok.kind && `t-${tok.kind}`">{{ tok.text }}</span>
</span></code></pre>
          <div v-if="mode === 'game'" class="copy">
            <p v-for="text in t.modular.gameCopy" :key="text">
              <HomeRich :text="text" />
            </p>
            <a class="h-link" href="/guide/project-structure">{{ t.modular.gameLink }}</a>
          </div>
          <div v-else class="copy">
            <p v-for="text in t.modular.embedCopy" :key="text">
              <HomeRich :text="text" />
            </p>
            <a class="h-link" href="/guide/runtime/embedding">{{ t.modular.embedLink }}</a>
          </div>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
:deep(.exhibit-placeholder) {
  aspect-ratio: 45 / 32;
  margin-block: 54px 104px;
}

.example {
  max-width: 680px;
  margin: 0 auto 40px;
}

.example:has(> .lost.both) {
  max-width: 960px;
}

.example h3 {
  margin: 0;
  font: 600 24px/1.5 var(--h-story);
}

.example-lead {
  margin: 6px 0 0;
  font-size: 14.5px;
  line-height: 1.7;
  color: var(--vp-c-text-2);
}

.example .h-link {
  margin-top: 12px;
}

.modes {
  margin-bottom: 20px;
}

.modes :deep(> button) {
  scroll-margin-top: calc(var(--vp-nav-height) + 24px);
}

.panel {
  --wire: color-mix(in srgb, var(--vp-c-text-3) 42%, transparent);
  --flow: var(--vp-c-brand-1);
}

/* Pipeline */

.pipeline {
  --h-radius: 20px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: 28px 20px;
}

@media (min-width: 1100px) {
  .pipeline {
    flex-direction: row;
    align-items: center;
    padding: 36px 28px;
  }
}

.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px dashed var(--vp-c-divider);
  border-radius: 14px;
}

.group-label {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: var(--vp-c-text-3);
}

.group-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
}

@media (min-width: 1100px) {
  .group-row {
    flex-direction: row;
    align-items: center;
  }
}

.node {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg);
  transition:
    opacity 0.25s,
    border-color 0.25s,
    background-color 0.25s;
}

.node:hover,
.node:focus-visible {
  border-color: var(--vp-c-brand-1);
}

@media (min-width: 1100px) {
  .node {
    flex: none;
    box-sizing: border-box;
    min-height: 64px;
    align-content: center;
  }

  .node-note {
    white-space: nowrap;
  }
}

.node-name {
  font-family: var(--h-mono);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--vp-c-text-1);
}

.node-note {
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.node.is-data {
  border: 1.5px solid var(--vp-c-brand-1);
  background: color-mix(in srgb, var(--vp-c-brand-soft) 45%, var(--vp-c-bg));
}

/* Calm static wires with a single event-driven pulse on mode switch or exhibit step. */
.wire {
  flex: none;
  align-self: center;
  width: 1.5px;
  height: 28px;
  background: var(--wire);
  position: relative;
  overflow: hidden;
}

@media (min-width: 1100px) {
  .wire {
    flex: 1 1 24px;
    min-width: 20px;
    width: auto;
    height: 1.5px;
  }
}

.is-pulsing .wire::after {
  content: '';
  position: absolute;
  inset: 0;
  background: var(--flow);
  animation: wire-pulse-y 550ms var(--h-ease) both;
}

@media (min-width: 1100px) {
  .is-pulsing .wire::after {
    animation-name: wire-pulse-x;
  }
}

.fork {
  display: none;
  flex: none;
  width: 40px;
  height: 160px;
  overflow: visible;
}

.fork-path {
  fill: none;
  stroke: var(--wire);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
  transition: stroke 0.25s;
}

.is-game .to-game,
.is-embed .to-embed {
  stroke: var(--flow);
}

.is-game .is-pulsing .to-game,
.is-embed .is-pulsing .to-embed {
  stroke-dasharray: 120;
  animation: fork-pulse 550ms var(--h-ease) both;
}

@media (min-width: 1100px) {
  .fork {
    display: block;
  }

  .stack-only {
    display: none;
  }
}

.targets {
  display: grid;
  gap: 12px;
}

@media (min-width: 640px) {
  .targets {
    grid-template-columns: 1fr 1fr;
  }
}

@media (min-width: 1100px) {
  .targets {
    grid-template-rows: 64px 64px;
    grid-template-columns: none;
    gap: 32px;
  }
}

.target {
  opacity: 0.45;
}

.is-game .target.is-game,
.is-embed .target.is-embed {
  opacity: 1;
  border-color: var(--vp-c-brand-1);
  background: color-mix(in srgb, var(--vp-c-brand-soft) 35%, var(--vp-c-bg));
}

/* Detail */

.detail {
  display: grid;
  gap: 24px;
  margin-top: 24px;
}

@media (min-width: 960px) {
  .detail {
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    gap: 40px;
    align-items: start;
  }
}

.code {
  margin: 0;
  padding: 20px 0;
  font-family: var(--h-mono);
  font-size: 13.5px;
  line-height: 1.75;
}

/* Scroll inside the frame so its outline stays put. */
.code code {
  display: block;
  padding: 0 22px;
  overflow-x: auto;
}

@media (max-width: 639px) {
  .code {
    padding: 16px 0;
    font-size: 12.5px;
  }

  .code code {
    padding: 0 16px;
    scrollbar-width: thin;
  }
}

.code-line {
  border-radius: 3px;
  transition: background-color 0.18s;
}

.code-line.is-lit {
  padding-inline: 4px;
  margin-inline: -4px;
  background: rgba(255, 196, 107, 0.16);
}

.detail-fade-enter-active,
.detail-fade-leave-active {
  transition: opacity 150ms ease;
}

.detail-fade-enter-from,
.detail-fade-leave-to {
  opacity: 0;
}

.t-comment,
.t-muted {
  color: var(--h-mist-3);
}

.t-str {
  color: var(--h-lamp);
}

.t-kw {
  color: var(--h-cyan);
}

.t-fn {
  color: var(--h-link);
}

.copy {
  font-size: 15px;
  line-height: 1.8;
  color: var(--vp-c-text-2);
}

.copy p {
  margin: 0 0 12px;
}

.copy :deep(code) {
  padding: 1px 6px;
  border-radius: 4px;
  font-family: var(--h-mono);
  font-size: 0.9em;
  color: var(--vp-c-text-1);
  background: var(--vp-c-default-soft);
}

@keyframes wire-pulse-x {
  from {
    transform: translateX(-100%);
    opacity: 0.9;
  }
  to {
    transform: translateX(100%);
    opacity: 0;
  }
}

@keyframes wire-pulse-y {
  from {
    transform: translateY(-100%);
    opacity: 0.9;
  }
  to {
    transform: translateY(100%);
    opacity: 0;
  }
}

@keyframes fork-pulse {
  from {
    stroke-dashoffset: 120;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-pulsing .wire::after,
  .is-game .is-pulsing .to-game,
  .is-embed .is-pulsing .to-embed {
    animation: none;
    opacity: 0;
  }

  .detail-fade-enter-active,
  .detail-fade-leave-active {
    transition: none;
  }
}
</style>
