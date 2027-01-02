<script setup lang="ts">
import { withBase } from 'vitepress'
import { computed, onUnmounted, ref } from 'vue'

interface PipelineStage {
  id: string
  step: string
  title: string
  subtitle: string
  summary: string
  artifacts: string[]
  officialLabel: string
  officialLink: string
  anchor: string
}

const stages: PipelineStage[] = [
  {
    id: 'script',
    step: '01',
    title: '剧本与设定',
    subtitle: '世界观 · 角色卡 · 分支',
    summary: '用 Markdown 编写世界观、角色卡与 .adv.md 剧本，借助 MCP 与 Agent 辅助起草并自动校验语法与分支。',
    artifacts: ['.adv.md', '*.character.md', 'world.md'],
    officialLabel: 'MCP 与 AI 创作工作流',
    officialLink: '/ai/mcp',
    anchor: '#script-and-agents',
  },
  {
    id: 'visual',
    step: '02',
    title: '立绘与场景',
    subtitle: '角色差分 · 背景 · CG',
    summary: '结合 AI 生图或传统素材库产出立绘、表情差分与背景，通过逻辑 ID 统一登记到资源目录。',
    artifacts: ['adv/assets.json', '立绘 / 差分', '背景 / CG'],
    officialLabel: '资源目录协议',
    officialLink: '/guide/assets/catalog',
    anchor: '#visual-assets',
  },
  {
    id: 'voice',
    step: '03',
    title: '角色配音',
    subtitle: '音色设计 · 对白绑定',
    summary: '为角色建立版本化音色档案，生成对白候选并试听选用，可选生成逐字高亮时间轴。',
    artifacts: ['voiceProfile', 'selectedTake', '逐字对齐'],
    officialLabel: '作者语音模块',
    officialLink: '/guide/authoring-voice',
    anchor: '#voice-and-tts',
  },
  {
    id: 'music',
    step: '04',
    title: '音乐与音效',
    subtitle: 'BGM · 主题曲 · SFX',
    summary: '用官方音乐适配器或外部 AI / 版权音库准备背景音乐与音效，试听采用后绑定到剧情节点。',
    artifacts: ['bgm / sfx', '循环与淡入淡出', '来源与许可'],
    officialLabel: '背景音乐与主题曲创作',
    officialLink: '/guide/authoring-music',
    anchor: '#music-and-sfx',
  },
  {
    id: 'motion',
    step: '05',
    title: '3D 与动效',
    subtitle: 'VRM · 演出 · 发布',
    summary: '按需叠加 VRM 角色、Web 动效和主题定制，确认素材来源与授权后构建发布静态站点。',
    artifacts: ['VRM 模型', '主题与动效', 'ASSETS.md'],
    officialLabel: 'VRM 模型编辑器',
    officialLink: '/guide/editor/vrm',
    anchor: '#3d-and-motion',
  },
]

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
  }, 3600)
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
          上一步
        </button>
        <button
          type="button"
          class="control-btn"
          aria-label="下一步"
          @click="selectStage(activeIndex + 1)"
        >
          下一步
        </button>
        <button
          type="button"
          class="control-btn control-toggle"
          :class="{ active: isPlaying }"
          :aria-pressed="isPlaying"
          @click="togglePlayback"
        >
          {{ isPlaying ? '暂停演示' : '自动演示' }}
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
            <p class="detail-summary">
              {{ activeStage.summary }}
            </p>
            <ul class="artifact-list" aria-label="阶段产物">
              <li v-for="item in activeStage.artifacts" :key="item" class="artifact-pill">
                {{ item }}
              </li>
            </ul>
          </div>
          <div class="detail-actions">
            <a class="action-primary" :href="withBase(activeStage.officialLink)">
              {{ activeStage.officialLabel }} →
            </a>
            <a
              class="action-secondary"
              :href="activeStage.anchor"
              @click="jumpToSection($event, activeStage.anchor)"
            >
              查看本阶段工具与素材 ↓
            </a>
          </div>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.ai-pipeline {
  container-type: inline-size;
  margin: 24px 0 32px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
  padding: 18px 20px 20px;
}

.pipeline-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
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
  margin-left: 4px;
}

.header-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.control-btn {
  appearance: none;
  border: 1px solid var(--vp-c-border);
  border-radius: 6px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  line-height: 1;
  padding: 6px 10px;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    color 0.2s ease,
    background-color 0.2s ease;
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
  position: relative;
  margin-bottom: 16px;
}

.rail {
  position: absolute;
  top: 15px;
  left: 10%;
  right: 10%;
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
  background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.7) 50%, transparent 100%);
  transform: translateX(-100%);
  animation: rail-flow 2.4s linear infinite;
}

.stage-list {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.stage-node {
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border: 0;
  background: transparent;
  padding: 0 4px 6px;
  cursor: pointer;
  text-align: center;
  color: var(--vp-c-text-2);
}

.node-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  border: 1.5px solid var(--vp-c-border);
  background: var(--vp-c-bg);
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

.stage-node.completed .node-step {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.stage-node.active .node-step {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  box-shadow: 0 0 0 4px var(--vp-c-brand-soft);
  transform: translateY(-1px);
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.detail-main {
  flex: 1 1 320px;
  min-width: 0;
}

.detail-summary {
  margin: 0 0 10px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--vp-c-text-1);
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
  font-size: 12px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.action-primary,
.action-secondary {
  display: inline-flex;
  align-items: center;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  padding: 9px 14px;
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

@container (max-width: 640px) {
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

  .stage-node.active .node-step {
    box-shadow: none;
    transform: none;
  }

  .node-step {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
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
