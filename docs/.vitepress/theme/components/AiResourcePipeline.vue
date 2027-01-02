<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed, onUnmounted, ref } from 'vue'
import { pipelineStages } from '../data/resources'
import PipelineStageVisual from './PipelineStageVisual.vue'

const stages = pipelineStages
const activeIndex = ref(0)
const isPlaying = ref(false)
const tabRefs = ref<(HTMLButtonElement | null)[]>([])
let timer: ReturnType<typeof setInterval> | null = null

const activeStage = computed(() => stages[activeIndex.value])
const progressPercent = computed(() => {
  if (stages.length <= 1)
    return 0
  return (activeIndex.value / (stages.length - 1)) * 100
})

function clearAutoTimer() {
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
}

function stopPlayback() {
  isPlaying.value = false
  clearAutoTimer()
}

function selectStage(index: number, pause = true) {
  const next = (index + stages.length) % stages.length
  activeIndex.value = next
  if (pause)
    stopPlayback()
}

function togglePlayback() {
  if (isPlaying.value) {
    stopPlayback()
    return
  }
  isPlaying.value = true
  timer = setInterval(() => {
    activeIndex.value = (activeIndex.value + 1) % stages.length
  }, 3800)
}

function handleKeydown(event: KeyboardEvent, index: number) {
  let targetIndex: number | null = null
  if (event.key === 'ArrowRight')
    targetIndex = (index + 1) % stages.length
  else if (event.key === 'ArrowLeft')
    targetIndex = (index - 1 + stages.length) % stages.length
  else if (event.key === 'Home')
    targetIndex = 0
  else if (event.key === 'End')
    targetIndex = stages.length - 1

  if (targetIndex === null)
    return

  event.preventDefault()
  selectStage(targetIndex)
  tabRefs.value[targetIndex]?.focus()
}

function setTabRef(el: unknown, index: number) {
  tabRefs.value[index] = el instanceof HTMLButtonElement ? el : null
}

function jumpToSection(event: MouseEvent, anchor: string) {
  if (typeof document === 'undefined' || typeof window === 'undefined')
    return
  const id = anchor.replace(/^#/, '')
  const target = document.getElementById(id)
  if (!target)
    return

  event.preventDefault()
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  window.history?.replaceState?.(null, '', anchor)
}

onUnmounted(() => {
  clearAutoTimer()
})
</script>

<template>
  <section class="ai-pipeline" aria-label="AI 时代 AVG 创作管线">
    <div class="pipeline-header">
      <div class="header-title">
        <span class="header-dot" :class="{ pulsing: isPlaying }" aria-hidden="true" />
        <span class="title-text">AI 时代 AVG 创作管线</span>
        <span class="stage-counter" aria-hidden="true">{{ activeStage.step }} / 0{{ stages.length }}</span>
      </div>
      <div class="header-controls">
        <button
          type="button"
          class="control-btn"
          aria-label="上一步"
          @click="selectStage(activeIndex - 1)"
        >
          <span class="i-ri-arrow-left-s-line btn-icon" aria-hidden="true" />
          <span>上一步</span>
        </button>
        <button
          type="button"
          class="control-btn"
          aria-label="下一步"
          @click="selectStage(activeIndex + 1)"
        >
          <span>下一步</span>
          <span class="i-ri-arrow-right-s-line btn-icon" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="control-btn control-toggle"
          :class="{ active: isPlaying }"
          :aria-pressed="isPlaying"
          @click="togglePlayback"
        >
          <span
            class="btn-icon"
            :class="isPlaying ? 'i-ri-pause-fill' : 'i-ri-play-fill'"
            aria-hidden="true"
          />
          <span>{{ isPlaying ? '暂停演示' : '自动演示' }}</span>
        </button>
      </div>
    </div>

    <div class="track-wrap">
      <div class="rail" aria-hidden="true">
        <div class="rail-base" />
        <div class="rail-active" :style="{ width: `${progressPercent}%` }">
          <span class="rail-pulse" />
        </div>
      </div>

      <div class="stage-list" role="tablist" aria-label="AVG 创作管线阶段">
        <button
          v-for="(stage, index) in stages"
          :id="`pipeline-tab-${stage.id}`"
          :key="stage.id"
          :ref="(el) => setTabRef(el, index)"
          type="button"
          role="tab"
          class="stage-node"
          :class="{
            active: index === activeIndex,
            completed: index < activeIndex,
          }"
          :aria-selected="index === activeIndex"
          :aria-controls="`pipeline-panel-${stage.id}`"
          :tabindex="index === activeIndex ? 0 : -1"
          @click="selectStage(index)"
          @keydown="handleKeydown($event, index)"
        >
          <span class="node-step">{{ stage.step }}</span>
          <span class="node-meta">
            <span class="node-title">{{ stage.title }}</span>
            <span class="node-subtitle">{{ stage.subtitle }}</span>
          </span>
        </button>
      </div>
    </div>

    <div
      :id="`pipeline-panel-${activeStage.id}`"
      class="detail-panel"
      role="tabpanel"
      :aria-labelledby="`pipeline-tab-${activeStage.id}`"
      aria-live="polite"
    >
      <Transition name="stage-fade" mode="out-in">
        <div :key="activeStage.id" class="detail-body">
          <div class="detail-main">
            <div class="detail-heading">
              <span class="stage-icon-badge" aria-hidden="true">
                <span :class="activeStage.icon" />
              </span>
              <span class="detail-stage-title">{{ activeStage.title }}</span>
              <span class="detail-stage-step">{{ activeStage.step }}</span>
            </div>

            <p class="detail-summary">
              {{ activeStage.summary }}
            </p>

            <div class="detail-meta-row">
              <ul class="artifact-list" aria-label="阶段产物">
                <li v-for="item in activeStage.artifacts" :key="item" class="artifact-pill">
                  {{ item }}
                </li>
              </ul>

              <ul class="logo-strip" aria-label="常用生态工具">
                <li
                  v-for="logo in activeStage.logos"
                  :key="logo.name"
                  class="logo-chip"
                  :title="logo.name"
                  :style="logo.color ? { '--logo-color': logo.color } : undefined"
                >
                  <span :class="logo.icon" class="logo-glyph" aria-hidden="true" />
                  <span class="sr-only">{{ logo.name }}</span>
                </li>
              </ul>
            </div>

            <div class="detail-actions">
              <a class="action-primary" :href="withBase(activeStage.officialLink)">
                <span>{{ activeStage.officialLabel }}</span>
                <span class="i-ri-arrow-right-line" aria-hidden="true" />
              </a>
              <a
                class="action-secondary"
                :href="activeStage.anchor"
                @click="jumpToSection($event, activeStage.anchor)"
              >
                <span>本阶段工具</span>
                <span class="i-ri-arrow-down-line" aria-hidden="true" />
              </a>
            </div>
          </div>

          <PipelineStageVisual
            class="detail-visual"
            :stage-id="activeStage.id"
            :caption="activeStage.visualCaption"
            :is-playing="isPlaying"
          />
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.ai-pipeline {
  container-type: inline-size;
  margin: 20px 0 32px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
  padding: 16px 18px 18px;
}

.pipeline-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  margin-bottom: 12px;
}

.header-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--vp-c-brand-1);
  flex-shrink: 0;
}

.header-dot.pulsing {
  animation: dot-pulse 1.4s ease-in-out infinite;
}

.title-text {
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.stage-counter {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  color: var(--vp-c-text-3);
  margin-left: 2px;
}

.header-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.control-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid var(--vp-c-border);
  border-radius: 6px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  line-height: 1;
  padding: 6px 9px;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    color 0.2s ease,
    background-color 0.2s ease;
}

.btn-icon {
  font-size: 14px;
  flex-shrink: 0;
}

.control-btn:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.control-btn:focus-visible,
.stage-node:focus-visible,
.action-primary:focus-visible,
.action-secondary:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.control-toggle.active {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-weight: 500;
}

.track-wrap {
  --step-size: 36px;
  --node-pad-top: 10px;
  --stage-gap: 8px;

  position: relative;
  margin-bottom: 14px;
}

.rail {
  position: absolute;
  z-index: 0;
  top: calc(var(--node-pad-top) + var(--step-size) / 2 - 1px);
  left: calc((100% - 4 * var(--stage-gap)) / 10);
  right: calc((100% - 4 * var(--stage-gap)) / 10);
  height: 2px;
  pointer-events: none;
}

.rail-base {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: repeating-linear-gradient(90deg, var(--vp-c-border) 0 6px, transparent 6px 12px);
}

.rail-active {
  position: relative;
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  overflow: hidden;
  transition: width 0.35s ease;
}

.rail-pulse {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.72) 50%, transparent 100%);
  transform: translateX(-100%);
  animation: rail-flow 2.4s linear infinite;
}

.stage-list {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--stage-gap);
}

.stage-node {
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  padding: var(--node-pad-top) 6px 10px;
  cursor: pointer;
  text-align: center;
  color: var(--vp-c-text-2);
}

.node-step {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--step-size);
  height: var(--step-size);
  border-radius: 999px;
  border: 1.5px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  box-shadow: 0 0 0 5px var(--vp-c-bg-soft);
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-text-2);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

.stage-node:hover .node-step {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

/* Fully opaque fill so the rail behind never bleeds through step numbers. */
.stage-node.completed .node-step {
  border-color: var(--vp-c-brand-1);
  background: color-mix(in srgb, var(--vp-c-brand-1) 12%, var(--vp-c-bg));
  color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 5px var(--vp-c-bg-soft);
}

.stage-node.active .node-step {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  box-shadow:
    0 0 0 4px var(--vp-c-bg-soft),
    0 0 0 8px color-mix(in srgb, var(--vp-c-brand-1) 22%, transparent);
  transform: scale(1.04);
}

.node-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.node-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--vp-c-text-2);
  transition: color 0.2s ease;
}

.stage-node.active .node-title,
.stage-node:hover .node-title {
  color: var(--vp-c-text-1);
}

.node-subtitle {
  font-size: 11px;
  line-height: 1.3;
  color: var(--vp-c-text-3);
}

.detail-panel {
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-elv, var(--vp-c-bg));
  padding: 16px 18px;
}

.detail-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 232px;
  align-items: center;
  gap: 16px;
}

.detail-main {
  display: flex;
  flex-direction: column;
  gap: 11px;
  min-width: 0;
}

.detail-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}

.stage-icon-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-size: 15px;
  flex-shrink: 0;
}

.detail-stage-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.detail-stage-step {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: var(--vp-c-text-3);
}

.detail-summary {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}

.detail-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.artifact-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.artifact-pill {
  margin: 0;
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

.logo-strip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.logo-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin: 0;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  color: var(--logo-color, var(--vp-c-text-2));
}

:global(.dark) .logo-chip {
  color: color-mix(in srgb, var(--logo-color, var(--vp-c-text-2)) 80%, white);
}

.logo-glyph {
  font-size: 13px;
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

.action-primary,
.action-secondary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  padding: 8px 13px;
  text-decoration: none;
  white-space: nowrap;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    color 0.2s ease;
}

.action-primary {
  background: var(--vp-c-brand-soft);
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 40%, transparent);
  color: var(--vp-c-brand-1);
}

.action-primary:hover {
  border-color: var(--vp-c-brand-1);
  background: color-mix(in srgb, var(--vp-c-brand-1) 18%, transparent);
  color: var(--vp-c-brand-1);
}

.action-secondary {
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-border);
  color: var(--vp-c-text-2);
}

.action-secondary:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.detail-visual {
  width: 100%;
}

.stage-fade-enter-active,
.stage-fade-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.stage-fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.stage-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@keyframes rail-flow {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(100%);
  }
}

@keyframes dot-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }

  50% {
    opacity: 0.45;
    transform: scale(0.85);
  }
}

@container (max-width: 559px) {
  .detail-body {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
}

@container (max-width: 499px) {
  .rail {
    display: none;
  }

  .stage-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stage-node {
    flex-direction: row;
    align-items: center;
    text-align: left;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    padding: 8px 10px;
  }

  .stage-node.active {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
  }

  .stage-node.completed .node-step,
  .stage-node .node-step {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    box-shadow: none;
  }

  .stage-node.active .node-step {
    box-shadow: none;
    transform: none;
  }

  .detail-actions {
    width: 100%;
  }

  .action-primary,
  .action-secondary {
    flex: 1 1 auto;
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .rail-active,
  .node-step,
  .node-title,
  .control-btn,
  .action-primary,
  .action-secondary,
  .stage-fade-enter-active,
  .stage-fade-leave-active {
    transition: none;
  }

  .rail-pulse,
  .header-dot.pulsing {
    animation: none;
  }

  .stage-fade-enter-from,
  .stage-fade-leave-to {
    transform: none;
  }
}
</style>
