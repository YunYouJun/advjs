<script setup lang="ts">
/**
 * Real-time preview panel for .adv.md scripts.
 * Renders parsed AST as character dialogue bubbles + scene annotations.
 */
import type { AdvAst } from '@advjs/types'
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SIcon from './ui/SIcon.vue'

defineProps<{
  nodes?: AdvAst.Item[]
  parseError?: string
}>()

const { t } = useI18n()

function phrasingText(parts: readonly AdvAst.PhrasingContent[]): string {
  let result = ''
  for (const part of parts) {
    if (part.type === 'waitCue' || part.type === 'speedCue')
      continue
    if (part.type === 'break')
      result += '\n'
    else if ('children' in part)
      result += phrasingText(part.children)
    else if ('value' in part && typeof part.value === 'string')
      result += part.value
  }
  return result
}

function codeOperations(node: AdvAst.Item): AdvAst.CodeOperation[] {
  if (node.type !== 'code' || !Array.isArray(node.value))
    return []
  return node.value
}

function operationSummary(operation: AdvAst.CodeOperation): string {
  const value = operation as unknown as Record<string, unknown>
  if (operation.type === 'background') {
    const transition = typeof value.transition === 'string'
      ? value.transition
      : (value.transition as Record<string, unknown> | undefined)?.name
    return `${String(value.name ?? '')}${transition ? ` · ${String(transition)}` : ''}`
  }
  if (operation.type === 'transition')
    return `${String(value.name ?? 'crossfade')} · ${String(value.duration ?? 800)}ms`
  if (operation.type === 'cg')
    return `${String(value.action ?? 'show')} · ${String(value.id ?? '')}`
  if (operation.type === 'bgm') {
    const fade = value.fade as Record<string, unknown> | undefined
    return `${String(value.stop ? 'stop' : value.name ?? '')}${fade ? ` · in ${String(fade.in ?? 0)} / out ${String(fade.out ?? 0)}ms` : ''}`
  }
  if (operation.type === 'tachie') {
    const enter = Array.isArray(value.enter) ? value.enter : [value.enter]
    return enter.filter(Boolean).map((item) => {
      if (typeof item === 'string')
        return item
      const state = item as Record<string, unknown>
      return `${String(state.name ?? '')}:${String(state.status ?? 'default')}@${String(state.position ?? 'center')}${state.motion ? `/${String(state.motion)}` : ''}`
    }).join(', ')
  }
  return JSON.stringify(value)
}
</script>

<template>
  <div class="adv-preview">
    <div class="adv-preview__header">
      <span class="adv-preview__title">Preview</span>
    </div>

    <div v-if="parseError" class="adv-preview__error">
      {{ parseError }}
    </div>

    <div v-else-if="!nodes?.length" class="adv-preview__empty">
      {{ t('editor.editPlaceholder', { file: '.adv.md' }) }}
    </div>

    <div v-else class="adv-preview__content">
      <template v-for="(node, idx) in nodes" :key="idx">
        <!-- Scene marker -->
        <div v-if="node.type === 'scene'" class="preview-scene">
          <SIcon :icon="studioIcons.film" class="preview-scene__icon" />
          <span class="preview-scene__text">
            {{ node.place }}
            <template v-if="node.time">
              · {{ node.time }}
            </template>
            <template v-if="node.inOrOut">
              · {{ node.inOrOut }}
            </template>
          </span>
        </div>

        <!-- Dialog -->
        <div v-else-if="node.type === 'dialog'" class="preview-dialog">
          <div class="preview-dialog__name">
            {{ node.character.name || '???' }}
          </div>
          <div class="preview-dialog__bubble">
            {{ phrasingText(node.children) }}
          </div>
        </div>

        <!-- Narration -->
        <div v-else-if="node.type === 'narration'" class="preview-narration">
          <template v-for="(line, li) in node.children" :key="li">
            {{ line }}
          </template>
        </div>

        <!-- Choices -->
        <div v-else-if="node.type === 'choices'" class="preview-choices">
          <div
            v-for="(choice, ci) in node.choices"
            :key="ci"
            class="preview-choice"
          >
            ▸ {{ choice.text }}
          </div>
        </div>

        <!-- Heading / text -->
        <div v-else-if="node.type === 'heading'" class="preview-heading">
          {{ node.value || '' }}
        </div>

        <!-- Presentation command cards -->
        <div v-else-if="node.type === 'code' && codeOperations(node).length" class="preview-operations">
          <div
            v-for="(operation, operationIndex) in codeOperations(node)"
            :key="operationIndex"
            class="preview-operation"
            :data-operation="operation.type"
          >
            <strong>{{ operation.type }}</strong>
            <span>{{ operationSummary(operation) }}</span>
          </div>
        </div>

        <!-- Fallback: raw text -->
        <div v-else class="preview-text">
          <template v-if="node.type === 'paragraph'">
            <template v-for="(child, ci) in node.children" :key="ci">
              {{ child.type === 'dialog' ? phrasingText(child.children) : phrasingText([child]) }}
            </template>
          </template>
          <template v-else-if="node.type === 'words'">
            {{ node.text }}
          </template>
          <template v-else-if="'value' in node">
            {{ node.value }}
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.adv-preview {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--adv-surface-card, #fff);
  border-left: 1px solid var(--adv-border-subtle, #e2e8f0);
}

.adv-preview__header {
  padding: 8px 16px;
  border-bottom: 1px solid var(--adv-border-subtle, #e2e8f0);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-secondary, #64748b);
}

.adv-preview__error {
  padding: 16px;
  color: var(--adv-danger, #ef4444);
  font-size: var(--adv-font-body-sm);
}

.adv-preview__empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--adv-text-tertiary, #94a3b8);
  font-size: var(--adv-font-body-sm);
}

.adv-preview__content {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* Scene marker */
.preview-scene {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.08), rgba(59, 130, 246, 0.08));
  border-left: 3px solid var(--adv-primary, #3b82f6);
  border-radius: 0 8px 8px 0;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-primary, #3b82f6);
}

.preview-scene__icon {
  font-size: var(--adv-font-body);
}

/* Dialog bubble */
.preview-dialog {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.preview-dialog__name {
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-primary);
  padding-left: 4px;
}

.preview-dialog__bubble {
  background: var(--adv-surface-elevated, #f1f5f9);
  border-radius: var(--adv-radius-md) 12px 12px 4px;
  padding: 10px 14px;
  font-size: var(--adv-font-body-sm);
  line-height: 1.5;
  color: var(--adv-text-primary, #1e293b);
  max-width: 85%;
}

:root.dark .preview-dialog__bubble {
  background: var(--adv-surface-elevated, #2a2a3e);
}

/* Narration */
.preview-narration {
  font-style: italic;
  color: var(--adv-text-secondary, #64748b);
  padding: 8px 16px;
  border-left: 2px solid var(--adv-border-subtle, #e2e8f0);
  font-size: var(--adv-font-body-sm);
  line-height: 1.5;
}

/* Choices */
.preview-choices {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-choice {
  padding: 8px 14px;
  background: rgba(59, 130, 246, 0.06);
  border: 1px solid rgba(59, 130, 246, 0.2);
  border-radius: var(--adv-radius-sm);
  font-size: var(--adv-font-body-sm);
  color: var(--adv-primary, #3b82f6);
  cursor: default;
}

/* Heading */
.preview-heading {
  font-size: var(--adv-font-body);
  font-weight: 700;
  color: var(--adv-text-primary, #1e293b);
  padding: 4px 0;
}

.preview-operations {
  display: grid;
  gap: 0.35rem;
}

.preview-operation {
  display: grid;
  grid-template-columns: 6rem 1fr;
  gap: 0.5rem;
  padding: 0.45rem 0.65rem;
  border: 1px solid color-mix(in srgb, var(--adv-primary, #3b82f6) 24%, transparent);
  border-radius: 0.45rem;
  background: color-mix(in srgb, var(--adv-primary, #3b82f6) 7%, transparent);
  color: var(--adv-text-secondary, #64748b);
  font:
    0.75rem/1.4 ui-monospace,
    monospace;
}

.preview-operation strong {
  color: var(--adv-primary, #3b82f6);
  text-transform: uppercase;
}

/* Fallback text */
.preview-text {
  font-size: var(--adv-font-body-sm);
  line-height: 1.5;
  color: var(--adv-text-primary, #1e293b);
}
</style>
