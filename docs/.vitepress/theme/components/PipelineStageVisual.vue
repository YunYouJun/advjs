<script setup lang="ts">
import type { PipelineStageId } from '../data/resources'

defineProps<{
  stageId: PipelineStageId
  caption: string
  isPlaying?: boolean
}>()

const scriptLines = [
  { key: 'head', tokenClass: 'tok-sym', token: '#', rest: ' 第一章 · 清晨', isHead: true },
  { key: 'line', tokenClass: 'tok-name', token: '@小云', rest: ': 早上好', isHead: false },
  { key: 'choice', tokenClass: 'tok-key', token: 'choices', rest: ' → 分支 A / B', isHead: false },
]

const expressions = [
  { label: '平静', cls: 'expr-1' },
  { label: '开心', cls: 'expr-2' },
  { label: '惊讶', cls: 'expr-3' },
]

const waveBars = [
  { delay: '0s', peak: 0.72 },
  { delay: '0.12s', peak: 1 },
  { delay: '0.24s', peak: 0.56 },
  { delay: '0.36s', peak: 0.92 },
  { delay: '0.48s', peak: 0.68 },
  { delay: '0.6s', peak: 0.98 },
  { delay: '0.72s', peak: 0.52 },
  { delay: '0.84s', peak: 0.82 },
  { delay: '0.96s', peak: 0.62 },
]

const tracks = [
  { id: 'bgm', label: 'BGM' },
  { id: 'voice', label: 'Voice' },
  { id: 'sfx', label: 'SFX' },
]

const sfxClips = ['sfx-1', 'sfx-2']
const distInfo = { icon: 'i-ri-cloud-line', label: 'dist/ 静态' }
</script>

<template>
  <figure class="stage-visual" :class="{ playing: isPlaying }" :aria-label="caption">
    <div class="visual-canvas" aria-hidden="true">
      <div v-if="stageId === 'script'" class="scene-script">
        <div class="script-card">
          <div class="script-scan" />
          <div
            v-for="line in scriptLines"
            :key="line.key"
            class="script-line"
            :class="{ 'is-head': line.isHead }"
          >
            <span :class="line.tokenClass">{{ line.token }}</span>{{ line.rest }}
          </div>
        </div>
        <div class="script-badge" :data-stage="stageId">
          <span class="i-simple-icons-modelcontextprotocol badge-icon" />
          <span>adv check</span>
          <span class="badge-ok">
            <span class="i-ri-check-line" />
          </span>
        </div>
      </div>

      <div v-else-if="stageId === 'visual'" class="scene-visual">
        <div class="frame-card" :data-stage="stageId">
          <div class="frame-sky" :data-stage="stageId" />
          <div class="frame-hill" :data-stage="stageId" />
          <div class="frame-char" :data-stage="stageId">
            <span class="char-head" :data-stage="stageId" />
            <span class="char-body" :data-stage="stageId" />
          </div>
          <span class="frame-id" :data-stage="stageId">char:xiaoyun</span>
        </div>
        <div class="expr-stack">
          <span
            v-for="expr in expressions"
            :key="expr.label"
            class="expr-pill"
            :class="expr.cls"
          >
            {{ expr.label }}
          </span>
        </div>
      </div>

      <div v-else-if="stageId === 'voice'" class="scene-voice">
        <div class="voice-chip" :data-stage="stageId">
          <span class="i-ri-mic-ai-line" />
          <span>voiceProfile v2</span>
        </div>
        <div class="wave-row">
          <span
            v-for="(bar, idx) in waveBars"
            :key="idx"
            class="wave-bar"
            :style="{
              'animationDelay': bar.delay,
              '--bar-peak': String(bar.peak),
            }"
          />
        </div>
        <div class="subtitle-track" :data-stage="stageId">
          <span class="subtitle-base">「今天风很轻，我们走吧。」</span>
          <span class="subtitle-fill">「今天风很轻，我们走吧。」</span>
        </div>
      </div>

      <div v-else-if="stageId === 'music'" class="scene-music">
        <div class="timeline">
          <div class="playhead" />
          <div v-for="track in tracks" :key="track.id" class="track-row">
            <span class="track-label">{{ track.label }}</span>
            <div class="track-lane">
              <template v-if="track.id === 'bgm'">
                <svg viewBox="0 0 160 16" preserveAspectRatio="none" class="bgm-wave">
                  <path
                    d="M0 4 H46 C54 4 56 12 64 12 H112 C120 12 122 4 130 4 H160 V16 H0 Z"
                    class="bgm-fill"
                  />
                  <path
                    d="M0 4 H46 C54 4 56 12 64 12 H112 C120 12 122 4 130 4 H160"
                    class="bgm-line"
                  />
                </svg>
                <span class="duck-tag">Ducking</span>
              </template>
              <span v-else-if="track.id === 'voice'" class="clip-voice" />
              <template v-else>
                <span v-for="clip in sfxClips" :key="clip" class="clip-sfx" :class="clip" />
              </template>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="stageId === 'motion'" class="scene-motion">
        <div class="stage-3d" :data-stage="stageId">
          <div class="grid-plane" />
          <div class="vrm-float">
            <span class="i-ri-body-scan-line" />
            <span class="vrm-label">VRM</span>
          </div>
        </div>
        <div class="flow-link" :data-stage="stageId">
          <span class="flow-dashes" />
          <span class="i-ri-arrow-right-s-line flow-arrow" />
        </div>
        <div class="dist-chip">
          <span :class="distInfo.icon" />
          <span>{{ distInfo.label }}</span>
        </div>
      </div>
    </div>

    <figcaption class="visual-caption">
      {{ caption }}
    </figcaption>
  </figure>
</template>

<style scoped>
.stage-visual {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  margin: 0;
  min-height: 132px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  padding: 10px 12px 9px;
  overflow: hidden;
}

.visual-canvas {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 92px;
  position: relative;
}

.visual-caption {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px dashed var(--vp-c-divider);
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  line-height: 1.3;
  color: var(--vp-c-text-3);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 01 Script */
.scene-script {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  width: 100%;
}

.script-card {
  position: relative;
  width: 100%;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  background: var(--vp-c-bg);
  padding: 6px 9px;
  font-family: var(--vp-font-family-mono);
  font-size: 10.5px;
  line-height: 1.55;
  color: var(--vp-c-text-2);
  overflow: hidden;
}

.script-scan {
  position: absolute;
  left: 0;
  right: 0;
  top: 4px;
  height: 18px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--vp-c-brand-1) 18%, transparent),
    color-mix(in srgb, var(--vp-c-brand-1) 6%, transparent)
  );
  border-left: 2px solid var(--vp-c-brand-1);
  animation: script-scan 3.4s ease-in-out infinite;
  pointer-events: none;
}

.script-line {
  position: relative;
  z-index: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.script-line.is-head {
  color: var(--vp-c-text-1);
  font-weight: 600;
}

.tok-sym,
.tok-name {
  color: var(--vp-c-brand-1);
}

.tok-key {
  color: var(--adv-json-bool, var(--vp-c-brand-2));
}

.script-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 30%, transparent);
  background: var(--vp-c-bg);
  font-family: var(--vp-font-family-mono);
  font-size: 10px;
  color: var(--vp-c-text-1);
}

.badge-icon {
  font-size: 11px;
  color: var(--vp-c-brand-1);
}

.badge-ok {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-bg);
  font-size: 9px;
  animation: ok-pulse 2.2s ease-in-out infinite;
}

/* 02 Visual */
.scene-visual {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.frame-card {
  position: relative;
  flex: 1 1 auto;
  height: 82px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  overflow: hidden;
}

.frame-sky {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--vp-c-brand-3) 20%, var(--vp-c-bg)) 0%,
    color-mix(in srgb, var(--vp-c-brand-1) 8%, var(--vp-c-bg)) 68%,
    var(--vp-c-bg-soft) 100%
  );
}

.frame-hill {
  position: absolute;
  left: -12%;
  right: -12%;
  bottom: -14px;
  height: 36px;
  border-radius: 50% 50% 0 0;
  background: color-mix(in srgb, var(--vp-c-brand-1) 18%, var(--vp-c-bg));
}

.frame-char {
  position: absolute;
  right: 16px;
  bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.char-head {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid var(--vp-c-brand-1);
  background: var(--vp-c-bg);
}

.char-body {
  width: 34px;
  height: 30px;
  border-radius: 16px 16px 0 0;
  border: 1.5px solid var(--vp-c-brand-1);
  border-bottom: 0;
  background: color-mix(in srgb, var(--vp-c-brand-1) 20%, var(--vp-c-bg));
}

.frame-id {
  position: absolute;
  left: 7px;
  top: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--vp-c-divider);
  background: color-mix(in srgb, var(--vp-c-bg) 88%, transparent);
  font-family: var(--vp-font-family-mono);
  font-size: 9.5px;
  color: var(--vp-c-text-2);
}

.expr-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex-shrink: 0;
}

.expr-pill {
  padding: 2px 8px;
  border-radius: 5px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  font-size: 10.5px;
  line-height: 1.4;
  color: var(--vp-c-text-3);
  text-align: center;
  animation: expr-cycle 4.5s ease-in-out infinite;
}

.expr-1 {
  animation-delay: 0s;
}

.expr-2 {
  animation-delay: 1.5s;
}

.expr-3 {
  animation-delay: 3s;
}

/* 03 Voice */
.scene-voice {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
}

.voice-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 30%, transparent);
  background: var(--vp-c-bg);
  font-family: var(--vp-font-family-mono);
  font-size: 10px;
  color: var(--vp-c-brand-1);
}

.wave-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
}

.wave-bar {
  width: 4px;
  height: 22px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  transform-origin: center;
  transform: scaleY(calc(var(--bar-peak, 0.7) * 0.75));
  animation: wave-bounce 1.4s ease-in-out infinite;
}

.subtitle-track {
  position: relative;
  display: inline-grid;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  font-size: 11px;
  line-height: 1.3;
  white-space: nowrap;
}

.subtitle-base {
  grid-area: 1 / 1;
  color: var(--vp-c-text-3);
}

.subtitle-fill {
  grid-area: 1 / 1;
  color: var(--vp-c-brand-1);
  font-weight: 600;
  clip-path: inset(0 38% 0 0);
  animation: karaoke-sweep 3.2s linear infinite;
}

/* 04 Music */
.scene-music {
  width: 100%;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  padding: 9px 10px;
}

.timeline {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.playhead {
  position: absolute;
  top: -2px;
  bottom: -2px;
  left: 38px;
  width: 1.5px;
  background: var(--vp-c-brand-1);
  box-shadow: 0 0 6px color-mix(in srgb, var(--vp-c-brand-1) 50%, transparent);
  animation: playhead-sweep 4s linear infinite;
  z-index: 2;
  pointer-events: none;
}

.track-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.track-label {
  width: 32px;
  font-family: var(--vp-font-family-mono);
  font-size: 9.5px;
  color: var(--vp-c-text-3);
  flex-shrink: 0;
}

.track-lane {
  position: relative;
  flex: 1 1 auto;
  height: 16px;
  border-radius: 4px;
  background: var(--vp-c-bg-soft);
  overflow: hidden;
}

.bgm-wave {
  display: block;
  width: 100%;
  height: 100%;
}

.bgm-fill {
  fill: color-mix(in srgb, var(--vp-c-brand-1) 18%, transparent);
}

.bgm-line {
  fill: none;
  stroke: var(--vp-c-brand-1);
  stroke-width: 1.5;
}

.duck-tag {
  position: absolute;
  left: 55%;
  top: 1px;
  transform: translateX(-50%);
  font-family: var(--vp-font-family-mono);
  font-size: 7.5px;
  line-height: 1;
  color: var(--vp-c-brand-1);
  font-weight: 600;
  pointer-events: none;
}

.clip-voice {
  position: absolute;
  left: 34%;
  width: 42%;
  top: 2px;
  bottom: 2px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--vp-c-brand-3) 34%, transparent);
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 50%, transparent);
}

.clip-sfx {
  position: absolute;
  top: 3px;
  bottom: 3px;
  width: 10px;
  border-radius: 3px;
  background: var(--adv-json-num, #b45309);
  opacity: 0.72;
  animation: sfx-ping 4s ease-out infinite;
}

.sfx-1 {
  left: 16%;
  animation-delay: 0.6s;
}

.sfx-2 {
  left: 78%;
  animation-delay: 3.1s;
}

/* 05 Motion */
.scene-motion {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
}

.stage-3d {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 68px;
  height: 74px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  overflow: hidden;
  perspective: 140px;
  flex-shrink: 0;
}

.grid-plane {
  position: absolute;
  left: -12px;
  right: -12px;
  bottom: -6px;
  height: 36px;
  background-image:
    linear-gradient(color-mix(in srgb, var(--vp-c-brand-1) 24%, transparent) 1px, transparent 1px),
    linear-gradient(90deg, color-mix(in srgb, var(--vp-c-brand-1) 24%, transparent) 1px, transparent 1px);
  background-size: 12px 12px;
  transform: rotateX(62deg);
}

.vrm-float {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 10px;
  border: 1.5px solid var(--vp-c-brand-1);
  border-radius: 8px;
  background: color-mix(in srgb, var(--vp-c-brand-1) 12%, var(--vp-c-bg));
  color: var(--vp-c-brand-1);
  font-size: 20px;
  animation: vrm-float 2.8s ease-in-out infinite;
}

.vrm-label {
  font-family: var(--vp-font-family-mono);
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
}

.flow-link {
  display: flex;
  align-items: center;
  width: 18px;
  color: var(--vp-c-brand-1);
  flex-shrink: 0;
}

.flow-dashes {
  flex: 1 1 auto;
  height: 2px;
  background: repeating-linear-gradient(90deg, var(--vp-c-brand-1) 0 4px, transparent 4px 8px);
  background-size: 16px 2px;
  animation: dash-move 1.1s linear infinite;
}

.flow-arrow {
  margin-left: -6px;
  font-size: 16px;
}

.dist-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 35%, transparent);
  background: var(--vp-c-bg);
  font-family: var(--vp-font-family-mono);
  font-size: 9.5px;
  color: var(--vp-c-text-1);
  white-space: nowrap;
}

@keyframes script-scan {
  0%,
  100% {
    transform: translateY(0);
  }

  50% {
    transform: translateY(34px);
  }
}

@keyframes ok-pulse {
  0%,
  100% {
    transform: scale(1);
    opacity: 1;
  }

  50% {
    transform: scale(1.12);
    opacity: 0.82;
  }
}

@keyframes expr-cycle {
  0%,
  26% {
    border-color: var(--vp-c-brand-1);
    background: color-mix(in srgb, var(--vp-c-brand-1) 12%, var(--vp-c-bg));
    color: var(--vp-c-brand-1);
    font-weight: 600;
  }

  33%,
  100% {
    border-color: var(--vp-c-divider);
    background: var(--vp-c-bg);
    color: var(--vp-c-text-3);
    font-weight: 400;
  }
}

@keyframes wave-bounce {
  0%,
  100% {
    transform: scaleY(0.28);
  }

  50% {
    transform: scaleY(var(--bar-peak, 0.9));
  }
}

@keyframes karaoke-sweep {
  0% {
    clip-path: inset(0 100% 0 0);
  }

  75%,
  95% {
    clip-path: inset(0 0% 0 0);
  }

  100% {
    clip-path: inset(0 100% 0 0);
  }
}

@keyframes playhead-sweep {
  from {
    left: 38px;
  }

  to {
    left: calc(100% - 2px);
  }
}

@keyframes sfx-ping {
  0%,
  10% {
    transform: scale(1.22);
    opacity: 1;
  }

  35%,
  100% {
    transform: scale(1);
    opacity: 0.65;
  }
}

@keyframes vrm-float {
  0%,
  100% {
    transform: translateY(-2px);
  }

  50% {
    transform: translateY(-7px);
  }
}

@keyframes dash-move {
  from {
    background-position: 0 0;
  }

  to {
    background-position: 16px 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .script-scan,
  .badge-ok,
  .expr-pill,
  .wave-bar,
  .subtitle-fill,
  .playhead,
  .clip-sfx,
  .vrm-float,
  .flow-dashes {
    animation: none;
  }
}
</style>
