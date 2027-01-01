<script setup lang="ts">
import type { Client } from './data/workflow'
import { computed, ref, watch } from 'vue'
import { useHomeCopy, useTimer } from '../../composables/home'
import HomeTypewriter from './HomeTypewriter.vue'

const props = defineProps<{
  client: Client
  label: string
  step: number
  nonce: number
  command: string
  action: string
  speed: number
  instant: boolean
  mounted: boolean
  reduced: boolean
  ended: boolean
}>()
defineEmits<{ toggle: [], replay: [] }>()
const t = useHomeCopy()
const copy = computed(() => t.value.workflow)
const key = computed(() => `${props.step}-${props.nonce}-${props.client}`)
const context = computed(() => props.client === 'context')
const copied = ref(false)
const timer = useTimer()
const copyLabel = computed(() => copied.value ? copy.value.copied : props.step === 1 ? copy.value.copyPrompt : copy.value.copy)
watch(key, () => copied.value = false)
async function copyText() {
  const scene = key.value
  try {
    await navigator.clipboard.writeText(props.command)
    if (key.value === scene) {
      copied.value = true
      timer.start(() => copied.value = false, 2000)
    }
  }
  catch {
    const text = document.querySelector('#workflow .command .h-sr')
    if (text)
      window.getSelection()?.selectAllChildren(text)
  }
}
</script>

<template>
  <div class="stage-root" :class="{ static: !mounted }">
    <div class="terminal h-ink">
      <div class="bar">
        <span class="path">~/rain-letter</span>
        <span class="badge">{{ client }}</span>
        <span class="h-hud">0{{ step + 1 }} / 04</span>
        <button v-if="!reduced" type="button" :aria-label="action" :title="action" @click="$emit('toggle')">
          <span :class="ended ? 'i-ri-restart-line' : action === copy.pause ? 'i-ri-pause-line' : 'i-ri-play-line'" />
          <span class="caption">{{ action }}</span>
        </button>
        <button class="copy" type="button" :aria-label="copyLabel" :title="copyLabel" @click="copyText">
          <span :class="copied ? 'i-ri-check-line' : 'i-ri-file-copy-line'" />
          <span class="caption">{{ copyLabel }}</span>
        </button>
        <button type="button" :aria-label="copy.replay" :title="copy.replay" @click="$emit('replay')">
          <span aria-hidden="true">↻</span>
        </button>
      </div>
      <div :key="key" class="command" :class="{ prompt: step === 1 }" tabindex="0">
        <span v-if="step === 1" class="tag">{{ copy.promptTag }}</span>
        <span v-else class="dollar" aria-hidden="true">$</span>
        <HomeTypewriter :text="command" :speed="speed" :instant="instant" />
        <span class="cursor" :class="{ blinking: !ended && !instant }" aria-hidden="true" />
      </div>
    </div>
    <div class="canvas h-card">
      <Transition name="wf-scene" :mode="reduced ? undefined : 'out-in'" :css="!reduced">
        <div :key="key" class="scene" :data-scene="step + 1">
          <template v-if="step === 0">
            <div class="setup">
              <div class="files paper">
                <div v-for="(file, i) in ['adv.config.json', 'adv/world.md', 'adv/characters/', 'adv/chapters/']" :key="file" class="beat" :style="{ animationDelay: `${120 * i}ms` }">
                  <span :class="file.endsWith('/') ? 'i-ri-folder-line' : 'i-ri-file-text-line'" /> {{ file }}
                </div>
              </div>
              <div class="nodes">
                <svg viewBox="0 0 2 100" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M1 0 V100" pathLength="100" />
                </svg>
                <span v-for="node in context ? ['adv context', 'Markdown', copy.chat] : [label, 'MCP Server', 'Skills']" :key="node" class="paper">{{ node }}</span>
              </div>
            </div>
            <div class="status beat">
              {{ context ? 'adv context ✔ · Markdown' : 'adv doctor ✔ · 12 resources ready' }}
            </div>
          </template>
          <template v-else-if="step === 1">
            <div class="generator">
              <span class="paper">Prompt ↓ adv-create</span>
              <svg viewBox="0 0 2 100" preserveAspectRatio="none" aria-hidden="true">
                <path d="M1 0 V100" pathLength="100" />
              </svg>
            </div>
            <div class="row drafts">
              <span v-for="file in ['world.md', 'xiaoyun.character.md', '01-rain.adv.md']" :key="file" class="paper">{{ file }}</span>
            </div>
            <div class="preview paper beat">
              <div>---</div>
              <div class="beat">
                <b>@xiaoyun</b>
              </div>
              <div class="beat">
                <b>&gt;</b> {{ copy.line }}
              </div>
              <div class="beat">
                <b>-</b> {{ copy.choice }} -&gt; #open
              </div>
            </div>
            <div class="diagnosis">
              adv_validate <span class="old">…</span><span class="beat status">0 errors · 2 endings reachable ✔</span>
            </div>
          </template>
          <template v-else-if="step === 2">
            <div class="edit">
              <div class="diff">
                <strong>adv-story-edit</strong>
                <div class="minus beat">
                  - &gt; {{ copy.before }}
                </div>
                <div class="plus beat">
                  + &gt; {{ copy.after }}
                </div>
                <span class="gate beat">0 errors gate ✔</span>
              </div>
              <svg viewBox="0 0 100 2" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 1 H100" pathLength="100" />
              </svg>
              <div class="vn">
                <span class="reload beat">Hot Reload · 127.0.0.1</span>
                <div class="dialogue">
                  <span class="old">{{ copy.before }}</span>
                  <span class="beat">{{ copy.after }}</span>
                </div>
              </div>
            </div>
            <div class="row tools">
              <span v-for="(tool, i) in ['adv-review', 'adv-art', 'adv-theme']" :key="tool" class="paper beat" :style="{ animationDelay: `${1300 + 120 * i}ms` }">{{ tool }}</span>
            </div>
          </template>
          <template v-else>
            <div class="row pipeline">
              <span v-for="(cmd, i) in ['check', 'build', 'deploy']" :key="cmd" class="paper beat" :style="{ animationDelay: `${300 * i}ms` }">adv {{ cmd }} ✔</span>
            </div>
            <div class="browser paper beat">
              <div class="address">
                <span aria-hidden="true">● ○ ○</span>
                <HomeTypewriter text="https://rain-letter.pages.dev" :speed="speed" :delay="900" :instant="reduced" />
              </div>
              <div class="cover">
                <span class="i-ri-mail-line" /> {{ copy.game }}
              </div>
              <span>Static Web Game · No LLM key needed for players</span>
            </div>
          </template>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.static :deep(*) {
  animation: none !important;
}
.stage-root {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  container-type: inline-size;
}
.bar,
button,
.row,
.setup,
.files > div,
.address,
.cover {
  display: flex;
  align-items: center;
}
.bar {
  height: 40px;
  gap: 10px;
  padding-inline: 14px;
  border-bottom: 1px solid var(--line);
  font: 12px var(--h-mono);
  color: var(--h-mist-2);
  white-space: nowrap;
}
.badge,
.paper,
.vn,
.tag,
.diff > div {
  border-radius: var(--h-radius-sm);
}
.badge {
  border: 1px solid var(--line);
  padding: 2px 5px;
}
.bar .h-hud {
  margin-left: auto;
  letter-spacing: 0.04em;
}
button {
  justify-content: center;
  gap: 4px;
  min-width: 28px;
  height: 30px;
  font: 13px var(--h-system);
}
button:hover {
  color: var(--h-mist);
}
button > :first-child {
  font-size: 16px;
}
.command {
  height: 112px;
  padding: 10px 14px;
  white-space: nowrap;
  overflow: auto;
  font: 13px/22px var(--h-mono);
  color: var(--h-mist);
}
.command:not(.prompt) :deep(.h-type) {
  white-space: pre;
}
.command:focus-visible {
  outline: 1px solid var(--h-cyan);
  outline-offset: -3px;
}
.prompt {
  white-space: normal;
  font: 14px/22px var(--h-system);
}
.tag {
  display: block;
  width: fit-content;
  padding-inline: 8px;
  background: var(--h-lamp);
  color: #3b2400;
  font-size: 12px;
}
.dollar {
  color: var(--h-cyan);
  margin-right: 8px;
}
.cursor {
  display: inline-block;
  vertical-align: text-bottom;
  width: 7px;
  height: 15px;
  margin-left: 4px;
  background: var(--h-cyan);
}
.blinking {
  animation: blink 1100ms steps(1) infinite;
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}
.canvas {
  height: 240px;
  overflow: hidden;
  font: 13px/1.45 var(--h-mono);
  color: var(--vp-c-text-1);
}
.scene {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  height: 100%;
  gap: 10px;
  padding: 16px 24px;
}
.paper {
  padding: 4px 8px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
}
.setup,
.row {
  justify-content: center;
  gap: 10px;
}
.setup {
  gap: 10%;
}
.files {
  padding: 12px 20px;
}
.files > div {
  gap: 8px;
  line-height: 30px;
  white-space: nowrap;
}
.files > div > span {
  flex: none;
}
.nodes,
.generator {
  display: grid;
  justify-items: center;
  position: relative;
  gap: 18px;
}
.nodes span,
.generator span {
  z-index: 1;
  text-align: center;
  min-width: 120px;
}
svg {
  position: absolute;
  width: 2px;
  height: 80%;
  top: 10%;
  background: var(--vp-c-divider);
}
path {
  stroke: var(--vp-c-brand-1);
  stroke-width: 2;
  opacity: 0;
  stroke-dasharray: 14 100;
  animation: sync 640ms var(--h-ease) 600ms;
}
@keyframes sync {
  from {
    stroke-dashoffset: 14;
    opacity: 0.9;
  }
  to {
    stroke-dashoffset: -100;
    opacity: 0.9;
  }
}
.status,
.diagnosis {
  text-align: center;
  color: var(--vp-c-text-2);
}
.generator svg {
  top: 90%;
  height: 16px;
}
.generator path {
  animation-delay: 0ms;
  animation-duration: 600ms;
}
.preview {
  padding: 6px 14px;
  line-height: 1.4;
}
.preview b,
.cover > span {
  color: var(--vp-c-brand-1);
}
.diagnosis {
  position: relative;
}
.old {
  position: absolute;
  animation: replace 240ms var(--h-ease) 1400ms both;
}
@keyframes replace {
  to {
    opacity: 0;
  }
}
.edit {
  display: grid;
  position: relative;
  grid-template-columns: 5fr 7fr;
  align-items: center;
  gap: 24px;
}
.diff {
  display: grid;
  gap: 6px;
}
.diff > div {
  padding: 4px 6px;
}
.minus {
  background: rgb(220 60 60 / 10%);
}
.plus {
  background: rgb(45 170 92 / 12%);
}
.edit svg {
  width: 10%;
  height: 2px;
  left: 36%;
  top: 50%;
}
.vn {
  background: var(--h-ink);
  color: var(--h-mist);
  padding: 14px;
  display: grid;
  align-content: space-between;
  height: 152px;
}
.reload {
  color: var(--h-mist-2);
  text-align: right;
  font-size: 12px;
}
.dialogue {
  border-top: 1px solid var(--h-mist-3);
  padding-top: 10px;
  font: 17px/1.5 var(--h-story);
}
.dialogue .old {
  animation-delay: 940ms;
}
.browser {
  text-align: center;
  padding: 0 0 12px;
  font: 13px var(--h-system);
}
.address {
  font: 12px var(--h-mono);
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--vp-c-divider);
}
.cover {
  height: 90px;
  justify-content: center;
  gap: 12px;
  font: 900 28px var(--h-story);
}
.beat {
  animation: enter 240ms var(--h-ease) both;
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
}
.status.beat {
  animation-name: settle;
  animation-delay: 1400ms;
}
@keyframes settle {
  from {
    opacity: 0;
    transform: translateY(2px);
  }
}
.preview {
  animation-delay: 500ms;
}
.preview :nth-child(2) {
  animation-delay: 620ms;
}
.preview :nth-child(3) {
  animation-delay: 740ms;
}
.preview :nth-child(4) {
  animation-delay: 860ms;
}
.plus {
  animation-delay: 120ms;
}
.gate {
  animation-delay: 240ms;
}
.reload,
.dialogue .beat {
  animation-delay: 1040ms;
}
.browser {
  animation-delay: 900ms;
}
.wf-scene-leave-active {
  transition: opacity 160ms var(--h-ease);
}
.wf-scene-enter-active {
  transition:
    opacity 240ms var(--h-ease),
    transform 240ms var(--h-ease);
}
.wf-scene-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.wf-scene-leave-to {
  opacity: 0;
}
@container (max-width: 590px) {
  .caption {
    display: none;
  }
  .bar {
    gap: 5px;
    padding-inline: 8px;
    font-size: 11px;
  }
  .command {
    font-size: 12px;
  }
  .scene {
    padding: 10px;
    gap: 8px;
    font-size: 12px;
  }
  .paper {
    padding: 3px 5px;
  }
  .row {
    gap: 4px;
  }
  .setup {
    gap: 6%;
  }
}
@container (max-width: 420px) {
  .drafts {
    font-size: 10px;
  }
  .bar .h-hud {
    font-size: 10px;
  }
  .browser {
    font-size: 12px;
  }
}
@container (max-width: 330px) {
  .path {
    display: none;
  }
  .drafts {
    overflow-wrap: anywhere;
  }
  .nodes span {
    min-width: 100px;
  }
}
@media (max-width: 639px) {
  .scene {
    font-size: 11px;
    padding: 8px;
    gap: 6px;
  }
  .setup {
    gap: 12px;
  }
  .files {
    padding: 8px 12px;
  }
  .files > div {
    gap: 6px;
    line-height: 24px;
    white-space: nowrap;
  }
  .files > div > span {
    flex: none;
  }
  .paper {
    padding: 3px 6px;
  }
  .canvas {
    height: 210px;
  }
  .edit {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .diff {
    position: relative;
    gap: 3px;
  }
  .gate {
    position: absolute;
    right: 0;
  }
  .edit svg {
    left: 45%;
    top: 48%;
  }
  .vn {
    height: 74px;
    padding: 6px 10px;
  }
  .dialogue {
    font-size: 15px;
    padding-top: 4px;
  }
  .cover {
    height: 72px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .stage-root * {
    animation: none !important;
    transition: none !important;
  }
  .old {
    display: none;
  }
}
</style>
