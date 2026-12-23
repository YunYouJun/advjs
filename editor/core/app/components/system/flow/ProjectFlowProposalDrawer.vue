<script setup lang="ts">
import type { MarkdownStoryProposalReview, StoryNodeDiffEntry, StoryNodeDiffStatus } from '@advjs/core'
import AGUITag from '@advjs/gui/client/components/tag/AGUITag.vue'
import AGUIDetails from '@advjs/gui/components/AGUIDetails.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  zh: boolean
  busy: boolean
  available: boolean
  review?: MarkdownStoryProposalReview
  applying?: boolean
  error?: string
}>()

const emit = defineEmits<{
  review: [raw: string]
  apply: []
  clear: []
  copyTemplate: []
  locate: [entry: StoryNodeDiffEntry]
  inputChange: []
  toggle: []
}>()

const rawInput = ref('')
watch(rawInput, () => {
  emit('inputChange')
})

const statusLabels = computed<Record<StoryNodeDiffStatus, string>>(() => ({
  added: props.zh ? '+ 新增' : '+ Added',
  modified: props.zh ? '~ 修改' : '~ Modified',
  removed: props.zh ? '− 删除' : '− Removed',
  ambiguous: props.zh ? '? 歧义' : '? Ambiguous',
}))

const title = computed(() => {
  const base = props.zh ? '变更审阅' : 'Proposal review'
  if (!props.review)
    return base
  const { added, modified, removed, ambiguous } = props.review.counts
  const parts = [`+${added}`, `~${modified}`, `−${removed}`]
  if (ambiguous > 0)
    parts.push(`?${ambiguous}`)
  return `${base} · ${parts.join(' ')}`
})

const canSubmitReview = computed(() => props.available && !props.busy && !props.applying && rawInput.value.trim().length > 0)
const canApply = computed(() => Boolean(props.review?.canApply) && !props.busy && !props.applying)
const canClear = computed(() => Boolean(props.review || rawInput.value || props.error))

function clearAll() {
  rawInput.value = ''
  emit('clear')
}
</script>

<template>
  <AGUIDetails class="flow-proposal-drawer" :title="title" data-testid="flow-proposal-drawer" @toggle="emit('toggle')">
    <div class="proposal-body">
      <div class="proposal-actions">
        <AGUIButton variant="text" :disabled="!available || busy || applying" data-testid="proposal-copy-template" @click="emit('copyTemplate')">
          {{ zh ? '复制基线模板' : 'Copy template' }}
        </AGUIButton>
        <AGUIButton variant="text" :disabled="!canSubmitReview" data-testid="proposal-review-btn" @click="emit('review', rawInput)">
          {{ zh ? '比较与校验' : 'Review & validate' }}
        </AGUIButton>
        <AGUIButton variant="text" :disabled="!canApply" data-testid="proposal-apply-btn" @click="emit('apply')">
          {{ applying ? (zh ? '写入中…' : 'Applying…') : (zh ? '采纳并写入项目' : 'Apply to project') }}
        </AGUIButton>
        <AGUIButton v-if="canClear" variant="text" :disabled="applying" data-testid="proposal-clear-btn" @click="clearAll">
          {{ zh ? '清除审阅' : 'Clear' }}
        </AGUIButton>
      </div>

      <textarea
        v-model="rawInput"
        class="proposal-input"
        rows="4"
        :disabled="!available || applying"
        :placeholder="zh ? '粘贴符合 schemaVersion: 1 的 Markdown 提案 JSON…' : 'Paste a schemaVersion: 1 Markdown proposal JSON…'"
        :aria-label="zh ? 'Markdown 提案 JSON' : 'Markdown proposal JSON'"
        data-testid="proposal-json-input"
      />

      <p v-if="error" class="proposal-alert" role="alert" data-testid="proposal-error">
        {{ error }}
      </p>

      <template v-if="review">
        <div class="proposal-gate" :data-can-apply="review.canApply" data-testid="proposal-gate">
          <span>
            {{ review.canApply
              ? (zh ? '零错误门禁已通过，可采纳写入' : 'Zero-error gate passed; ready to apply')
              : (zh ? '门禁阻止写入' : 'Apply blocked by gate') }}
          </span>
          <span class="proposal-rev">
            {{ zh ? '基线' : 'Base' }} {{ review.currentRevision.slice(0, 15) }} → {{ review.afterRevision.slice(0, 15) }}
          </span>
        </div>

        <ul v-if="review.blockedReasons.length" class="proposal-blocked" role="alert" data-testid="proposal-blocked-reasons">
          <li v-for="reason in review.blockedReasons" :key="reason">
            {{ reason }}
          </li>
        </ul>

        <p class="proposal-write-note" data-testid="proposal-write-note">
          {{ zh
            ? '写入按逐文件原子替换执行，不支持跨文件事务；若中途失败将保留本次审阅并提示重试。'
            : 'Writes replace files atomically one by one (not a cross-file transaction). Any partial failure preserves this review for recovery.' }}
        </p>

        <div v-if="review.nodeChanges.length" class="proposal-section">
          <p class="proposal-section-title">
            {{ zh ? '语义与结构变更' : 'Semantic & structural changes' }} · {{ review.nodeChanges.length }}
          </p>
          <ul class="proposal-change-list" data-testid="proposal-node-changes">
            <li v-for="(entry, index) in review.nodeChanges" :key="`${entry.chapterId}:${entry.nodeId}:${entry.status}:${index}`" class="proposal-change-item">
              <AGUITag tone="neutral" class="proposal-diff-badge" :data-diff-status="entry.status">
                {{ statusLabels[entry.status] }}
              </AGUITag>
              <AGUIButton class="proposal-locate-btn" variant="text" :disabled="busy" @click="emit('locate', entry)">
                {{ entry.chapterId }} · {{ entry.label }}
              </AGUIButton>
              <span v-if="entry.changedFields.length && entry.status === 'modified'" class="proposal-fields">
                {{ entry.changedFields.join(', ') }}
              </span>
            </li>
          </ul>
        </div>
        <p v-else class="proposal-empty">
          {{ zh ? '未检测到剧情节点语义或结构变化（可能仅为前置元数据或空白调整）。' : 'No semantic or structural node changes detected (frontmatter or whitespace only).' }}
        </p>

        <div v-if="review.fileDiffs.length" class="proposal-section">
          <AGUIDetails
            v-for="fileDiff in review.fileDiffs"
            :key="fileDiff.path"
            class="proposal-file-diff"
            :title="`${fileDiff.path} (+${fileDiff.addedLines} / −${fileDiff.removedLines})`"
          >
            <p v-if="fileDiff.lineEndingChanged" class="proposal-empty" data-testid="proposal-line-ending-note">
              {{ zh ? `换行符变更：${fileDiff.beforeLineEnding} → ${fileDiff.afterLineEnding}` : `Line ending changed: ${fileDiff.beforeLineEnding} → ${fileDiff.afterLineEnding}` }}
            </p>
            <pre class="proposal-diff-pre"><code><span
              v-for="(line, lineIdx) in fileDiff.lines"
              :key="lineIdx"
              class="proposal-diff-line"
              :data-line-type="line.type"
            >{{ line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' ' }} {{ line.text }}
</span></code></pre>
            <p v-if="fileDiff.truncated" class="proposal-empty">
              {{ zh ? '紧凑差异已按上限截断预览；可展开下方完整文本核对全部待写入内容。' : 'Compact diff preview truncated; expand the full resulting content below to review every byte.' }}
            </p>
            <AGUIDetails class="proposal-full-content" :title="zh ? '查看完整写入后文本' : 'View full resulting content'" data-testid="proposal-full-content">
              <pre class="proposal-diff-pre"><code>{{ fileDiff.after }}</code></pre>
            </AGUIDetails>
          </AGUIDetails>
        </div>
      </template>
    </div>
  </AGUIDetails>
</template>

<style scoped lang="scss">
.flow-proposal-drawer {
  flex: 0 0 auto;
  max-height: 45%;
  overflow: auto;
  border-top: 1px solid var(--agui-c-divider);
  font-size: 12px;
  color: var(--agui-c-text-2);
}
.proposal-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px 8px;
}
.proposal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
}
.proposal-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 64px;
  padding: 6px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-1);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.4;
  resize: vertical;
}
.proposal-input:focus-visible {
  outline: 2px solid var(--agui-c-focus);
  outline-offset: -1px;
}
.proposal-alert,
.proposal-blocked {
  margin: 0;
  padding: 4px 6px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-warning-text);
  overflow-wrap: anywhere;
}
.proposal-blocked {
  padding-left: 18px;
}
.proposal-gate {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 8px;
  padding: 4px 6px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-1);
}
.proposal-rev {
  color: var(--agui-c-text-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}
.proposal-write-note {
  margin: 0;
  font-size: 11px;
  color: var(--agui-c-text-2);
  overflow-wrap: anywhere;
}
.proposal-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.proposal-section-title {
  margin: 0;
  color: var(--agui-c-text-1);
}
.proposal-change-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.proposal-change-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  padding: 2px 0;
  border-top: 1px solid var(--agui-c-divider);
}
/* Neutral AGUI diff badges: never use green for added diffs (docs/agui/design.md). */
.proposal-diff-badge {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-1);
  font-size: 11px;
  line-height: 16px;
}
.proposal-diff-badge[data-diff-status='ambiguous'] {
  border-style: dashed;
  color: var(--agui-c-warning-text);
}
.proposal-diff-badge[data-diff-status='removed'] {
  color: var(--agui-c-text-2);
}
.proposal-locate-btn {
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.proposal-fields {
  color: var(--agui-c-text-2);
  font-size: 11px;
}
.proposal-empty {
  margin: 0;
  font-size: 11px;
  color: var(--agui-c-text-2);
}
.proposal-file-diff {
  border: 1px solid var(--agui-c-divider);
  border-radius: 2px;
}
.proposal-diff-pre {
  margin: 0;
  padding: 6px;
  overflow: auto;
  max-height: 180px;
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-1);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.4;
}
.proposal-diff-line {
  display: block;
  white-space: pre;
}
.proposal-diff-line[data-line-type='added'] {
  background: var(--agui-c-bg-soft);
  font-weight: 600;
}
.proposal-diff-line[data-line-type='removed'] {
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-2);
}
</style>
