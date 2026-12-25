<script setup lang="ts">
import type { StageLayoutDiagnostics } from '@advjs/core'
import type { RuntimeAddress } from '@advjs/types'
import type { StageReviewViewportPreset } from '../../composables/useStageReview'
import type { ProjectSourcePosition } from '../../stores/useMonacoStore'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { computed } from 'vue'

const props = defineProps<{
  diagnostics: StageLayoutDiagnostics | null
  viewportPreset: StageReviewViewportPreset
  inspectedAddress: RuntimeAddress | null
  inspectedSource: ProjectSourcePosition | null
  navigationError?: string
  zh: boolean
}>()

const emit = defineEmits<{
  'update:viewportPreset': [preset: StageReviewViewportPreset]
  'inspect': []
  'locate': []
  'close': []
}>()

const errorCount = computed(() => props.diagnostics?.warnings.filter(w => w.severity === 'error').length ?? 0)
const warningCount = computed(() => props.diagnostics?.warnings.filter(w => w.severity === 'warning').length ?? 0)

const presets = computed<Array<{ id: StageReviewViewportPreset, label: string }>>(() => [
  { id: 'live', label: props.zh ? '当前' : 'Live' },
  { id: 'desktop', label: '1280×720' },
  { id: 'mobile', label: '390×844' },
])
</script>

<template>
  <section class="stage-review-panel" data-testid="stage-review-panel" :aria-label="zh ? '舞台布局体检' : 'Stage layout review'">
    <header class="stage-review-header">
      <div class="stage-review-title-group">
        <span class="i-ri-layout-line" aria-hidden="true" />
        <span class="stage-review-title">{{ zh ? '舞台体检' : 'Stage Review' }}</span>
        <span v-if="inspectedAddress" class="stage-review-address">
          {{ inspectedAddress.chapterId }}#{{ inspectedAddress.nodeId }}
        </span>
      </div>

      <div class="stage-review-controls">
        <div class="stage-review-presets" role="group" :aria-label="zh ? '预览视口' : 'Preview viewport'">
          <button
            v-for="preset in presets"
            :key="preset.id"
            type="button"
            class="preset-btn"
            :class="{ 'is-active': viewportPreset === preset.id }"
            :aria-pressed="viewportPreset === preset.id"
            @click="emit('update:viewportPreset', preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>

        <AGUIButton icon="i-ri-scan-line" @click="emit('inspect')">
          {{ zh ? '重新检查' : 'Inspect' }}
        </AGUIButton>
        <AGUIButton v-if="inspectedSource" icon="i-ri-code-line" @click="emit('locate')">
          {{ zh ? '定位源码' : 'Locate' }}
        </AGUIButton>
        <AGUIButton icon="i-ri-close-line" :aria-label="zh ? '关闭舞台体检' : 'Close stage review'" @click="emit('close')" />
      </div>
    </header>

    <div v-if="navigationError" class="stage-review-nav-error" role="alert">
      <span class="i-ri-error-warning-line" aria-hidden="true" />
      <span>{{ navigationError }}</span>
    </div>

    <div v-if="diagnostics" class="stage-review-body">
      <div class="stage-review-summary">
        <span class="summary-item" :class="{ 'is-error': errorCount > 0 }">
          <span :class="errorCount > 0 ? 'i-ri-close-circle-line' : 'i-ri-checkbox-circle-line'" aria-hidden="true" />
          {{ zh ? `错误 ${errorCount}` : `${errorCount} errors` }}
        </span>
        <span class="summary-item" :class="{ 'is-warning': warningCount > 0 }">
          <span :class="warningCount > 0 ? 'i-ri-alert-line' : 'i-ri-checkbox-circle-line'" aria-hidden="true" />
          {{ zh ? `警告 ${warningCount}` : `${warningCount} warnings` }}
        </span>
        <span class="summary-item">
          <span class="i-ri-user-line" aria-hidden="true" />
          {{ zh ? `立绘 ${diagnostics.tachies.length}` : `${diagnostics.tachies.length} sprites` }}
        </span>
        <span class="summary-item">
          <span class="i-ri-sparkling-line" aria-hidden="true" />
          {{ zh ? `特效 ${diagnostics.fxPreset}` : `FX: ${diagnostics.fxPreset}` }}
        </span>
      </div>

      <ul v-if="diagnostics.warnings.length" class="stage-review-list">
        <li
          v-for="(item, index) in diagnostics.warnings"
          :key="`${item.code}-${item.target ?? index}`"
          class="stage-review-item"
          :class="item.severity === 'error' ? 'is-error' : 'is-warning'"
        >
          <span :class="item.severity === 'error' ? 'i-ri-close-circle-line' : 'i-ri-alert-line'" class="item-icon" aria-hidden="true" />
          <div class="item-content">
            <div class="item-meta">
              <span class="item-code">{{ item.code }}</span>
              <span v-if="item.target" class="item-target">{{ item.target }}</span>
            </div>
            <p class="item-message">
              {{ item.message }}
            </p>
          </div>
        </li>
      </ul>
      <p v-else class="stage-review-ok" role="status">
        <span class="i-ri-checkbox-circle-line" aria-hidden="true" />
        {{ zh ? '未发现舞台布局异常。' : 'No stage layout issues detected.' }}
      </p>
    </div>

    <p v-else class="stage-review-empty">
      {{ zh ? '点击「重新检查」诊断当前舞台帧的立绘遮挡、裁切与资源加载状态。' : 'Click Inspect to check the current stage frame for overlaps, clipping, and broken images.' }}
    </p>
  </section>
</template>

<style scoped>
.stage-review-panel {
  display: flex;
  flex-direction: column;
  flex: none;
  max-height: 220px;
  border-top: 1px solid var(--agui-c-border);
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-1);
  font-size: 12px;
}
.stage-review-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-panel-title);
}
.stage-review-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.stage-review-title {
  font-weight: 600;
}
.stage-review-address {
  font-family: var(--agui-font-mono, ui-monospace, monospace);
  color: var(--agui-c-text-2);
  font-size: 11px;
}
.stage-review-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.stage-review-presets {
  display: inline-flex;
  border: 1px solid var(--agui-c-button-border);
  border-radius: 5px;
  overflow: hidden;
  background: var(--agui-c-field);
}
.preset-btn {
  height: 22px;
  padding: 0 8px;
  border: 0;
  font-size: 11px;
  color: var(--agui-c-text-2);
  background: transparent;
  cursor: pointer;
}
.preset-btn:hover {
  background: var(--agui-c-item-hover);
  color: var(--agui-c-text-1);
}
.preset-btn.is-active {
  background: var(--agui-c-selection);
  color: var(--agui-c-selection-text);
  font-weight: 600;
}
.preset-btn:focus-visible {
  outline: 2px solid var(--agui-c-focus);
  outline-offset: -2px;
}
.stage-review-nav-error {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  background: var(--agui-c-danger-soft);
  color: var(--agui-c-danger-text);
  border-bottom: 1px solid var(--agui-c-divider);
}
.stage-review-body {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  padding: 6px 8px;
  gap: 6px;
}
.stage-review-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  color: var(--agui-c-text-2);
  font-size: 11px;
}
.summary-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.summary-item.is-error {
  color: var(--agui-c-danger-text);
  font-weight: 600;
}
.summary-item.is-warning {
  color: var(--agui-c-warning-text);
  font-weight: 600;
}
.stage-review-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.stage-review-item {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 5px;
  border: 1px solid var(--agui-c-divider-light);
  background: var(--agui-c-bg-soft);
}
.stage-review-item.is-error .item-icon {
  color: var(--agui-c-danger-text);
}
.stage-review-item.is-warning .item-icon {
  color: var(--agui-c-warning-text);
}
.item-icon {
  flex: none;
  margin-top: 2px;
}
.item-content {
  min-width: 0;
  flex: 1;
}
.item-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
}
.item-code {
  font-family: var(--agui-font-mono, ui-monospace, monospace);
  font-weight: 600;
  color: var(--agui-c-text-1);
}
.item-target {
  color: var(--agui-c-text-2);
}
.item-message {
  margin: 2px 0 0;
  color: var(--agui-c-text-2);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.stage-review-ok {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--agui-c-success-text);
}
.stage-review-empty {
  margin: 0;
  padding: 8px;
  color: var(--agui-c-text-2);
  line-height: 1.5;
}
</style>
