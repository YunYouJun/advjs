<script setup lang="ts">
import type { StoryNodeDiffStatus } from '@advjs/core'
import type { ToolbarDropdown } from '@advjs/gui/components/toolbar/types'
import type { Position } from '@vue-flow/core'
import type { ProjectFlowViewNode } from '../../../utils/project-flow-view'
import type { CoverageMark } from '../../../utils/story-coverage'
import AGUITag from '@advjs/gui/client/components/tag/AGUITag.vue'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import AGUIIconButton from '@advjs/gui/components/button/AGUIIconButton.vue'
import AGUIDropdownMenu from '@advjs/gui/components/dropdown-menu/AGUIDropdownMenu.vue'
import { Handle } from '@vue-flow/core'
import { computed } from 'vue'
import { coverageLabel } from '../../../utils/story-coverage'
import { STORY_NODE_META, storyNodeIcon } from '../../../utils/story-node-icons'
import { canQuickEditStoryNode } from '../../../utils/story-quick-edit'

const props = defineProps<{
  data: ProjectFlowViewNode
  sourcePosition: Position
  targetPosition: Position
  zh: boolean
  busy: boolean
  active?: boolean
  diffStatus?: StoryNodeDiffStatus
  coverage?: CoverageMark
  canPlaytest?: boolean
  playtestReason?: string
}>()
const emit = defineEmits<{ open: [], expand: [], inspect: [], audio: [], playtest: [], copyContext: [], quickEdit: [] }>()
const diffLabels = computed<Record<StoryNodeDiffStatus, string>>(() => ({
  added: props.zh ? '+ 新增' : '+ Added',
  modified: props.zh ? '~ 修改' : '~ Modified',
  removed: props.zh ? '− 删除' : '− Removed',
  ambiguous: props.zh ? '? 歧义' : '? Ambiguous',
}))
const nodeType = computed(() => {
  if (props.data.overflow)
    return STORY_NODE_META[props.data.overflowKind ?? 'destinations']!
  if (props.data.kind === 'chapter' || props.data.kind === 'section')
    return STORY_NODE_META[props.data.kind]!
  if (props.data.kind === 'choice')
    return STORY_NODE_META.choice!
  const runtimeKind = props.data.runtimeKind ?? ''
  return Object.hasOwn(STORY_NODE_META, runtimeKind) ? STORY_NODE_META[runtimeKind] : undefined
})
const kind = computed(() => nodeType.value?.labels[props.zh ? 0 : 1] ?? props.data.runtimeKind ?? (props.zh ? '剧情' : 'Story'))
const kindIcon = computed(() => {
  if (props.data.overflow)
    return storyNodeIcon(props.data.overflowKind ?? 'destinations')
  if (props.data.kind === 'chapter' || props.data.kind === 'section' || props.data.kind === 'choice')
    return storyNodeIcon(props.data.kind)
  return storyNodeIcon('story', props.data.runtimeKind)
})
const nodeLabel = computed(() => props.zh || !props.data.overflow ? props.data.label : props.data.overflowKind === 'connections' ? 'Other connections' : 'Other destinations')
const reachability = computed(() => ({
  reachable: props.zh ? '静态可达' : 'Statically reachable',
  unreachable: props.zh ? '不可达' : 'Unreachable',
  unknown: props.zh ? '可达性未知' : 'Reachability unknown',
})[props.data.reachability])
const sourceLabel = computed(() => props.data.source ? `${props.data.source.path}:${props.data.source.line}` : '')
const actionMenu = computed<ToolbarDropdown>(() => ({
  type: 'dropdown',
  name: '',
  title: props.zh ? `更多操作：${nodeLabel.value}` : `More actions: ${nodeLabel.value}`,
  icon: 'i-ri-more-2-line',
  children: [
    ...(props.data.kind === 'story' && props.data.address
      ? [{
          type: 'item' as const,
          icon: 'i-ri-play-line',
          label: props.zh ? '从此处试玩' : 'Playtest from here',
          disabled: props.busy || !props.canPlaytest,
          onClick: () => emit('playtest'),
        }]
      : []),
    ...(canQuickEditStoryNode(props.data)
      ? [{
          type: 'item' as const,
          icon: 'i-ri-edit-line',
          label: props.zh ? '快速微调' : 'Quick edit',
          disabled: props.busy,
          onClick: () => emit('quickEdit'),
        }]
      : []),
    {
      type: 'item' as const,
      icon: 'i-ri-clipboard-line',
      label: props.zh ? '复制 AI 上下文' : 'Copy AI context',
      disabled: props.busy,
      onClick: () => emit('copyContext'),
    },
  ],
}))
</script>

<template>
  <div class="project-flow-node" :class="{ 'is-playing': active }" :data-flow-node-id="data.id" :data-flow-kind="data.kind" :data-flow-runtime-kind="data.runtimeKind" :data-flow-reachability="data.reachability" :data-flow-portal="data.portal || undefined" :data-flow-playing="active || undefined">
    <Handle type="target" :position="targetPosition" :connectable="false" />
    <div class="node-meta">
      <span class="node-kind">
        <span class="node-kind-icon" :class="kindIcon" :data-flow-icon="kindIcon" aria-hidden="true" data-testid="flow-node-kind-icon" />
        {{ kind }}{{ data.isEntry ? (zh ? ' · 入口' : ' · Entry') : '' }}
      </span>
      <AGUITag v-if="active" tone="info" class="node-playing" data-testid="flow-node-playing">
        {{ zh ? '当前播放' : 'Playing' }}
      </AGUITag>
      <AGUITag v-if="diffStatus" tone="neutral" class="node-diff-badge" :data-diff-status="diffStatus" data-testid="flow-node-diff">
        {{ diffLabels[diffStatus] }}
      </AGUITag>
      <span v-if="data.diagnostics.length" class="node-diagnostics">{{ data.diagnostics.length }} {{ zh ? '诊断' : 'issues' }}</span>
    </div>
    <AGUIButton
      class="node-source nodrag nopan" variant="text" :disabled="!data.source || busy"
      :aria-label="`${zh ? '定位源码：' : 'Open source: '}${nodeLabel}`"
      :data-flow-source="data.source?.path" :title="sourceLabel" @click="emit('open')"
    >
      {{ nodeLabel }}
    </AGUIButton>
    <div v-if="data.aggregate && !data.overflow" class="node-aggregate">
      <span v-if="data.kind === 'chapter'">{{ data.aggregate.sections }} {{ zh ? '段落' : 'sections' }} · </span>
      {{ data.aggregate.storyNodes }} {{ zh ? '剧情' : 'story nodes' }} · {{ data.aggregate.choices }} {{ zh ? '选项' : 'choices' }}
      <span v-if="data.aggregate.endings"> · {{ data.aggregate.endings }} {{ zh ? '结局' : 'endings' }}</span>
    </div>
    <div class="node-state" :data-state="data.reachability">
      <span v-if="!data.overflow">{{ reachability }}</span>
      <span v-if="coverage" class="node-coverage" :data-flow-coverage="coverage" :title="coverageLabel(coverage, zh)" role="img" :aria-label="coverageLabel(coverage, zh)">
        <i :class="coverage === 'hit' ? 'i-ri-check-line' : 'i-ri-checkbox-blank-circle-line'" aria-hidden="true" />
      </span>
      <span v-if="data.conditional && !data.overflow">{{ zh ? '有条件' : 'Conditional' }}</span>
      <span v-if="data.overflow">{{ zh ? '展开明细选择准确目标' : 'Open details to choose a destination' }}</span>
      <span v-else-if="data.portal">{{ zh ? '其他区块' : 'Other block' }}</span>
      <AGUIIconButton v-if="data.kind === 'story' && data.source?.path.endsWith('.adv.md')" class="node-expand nodrag nopan" icon="i-ri-volume-up-line" :title="`${zh ? '音频属性：' : 'Audio properties: '}${nodeLabel}`" :disabled="busy" @click="emit('audio')" />
      <AGUIDropdownMenu v-if="!data.overflow && (data.kind === 'chapter' || data.kind === 'story' || data.kind === 'choice')" :data="actionMenu">
        <template #trigger>
          <AGUIIconButton class="node-action-menu nodrag nopan" icon="i-ri-more-2-line" :title="playtestReason || (zh ? `更多操作：${nodeLabel}` : `More actions: ${nodeLabel}`)" :disabled="busy" data-testid="flow-node-actions" />
        </template>
      </AGUIDropdownMenu>
      <AGUIIconButton v-if="data.expandTo" class="node-expand nodrag nopan" icon="i-ri-arrow-right-up-line" :title="`${zh ? '展开：' : 'Expand: '}${nodeLabel}`" :disabled="busy" @click="emit('expand')" />
      <AGUIIconButton v-else-if="data.overflow" class="node-expand nodrag nopan" icon="i-ri-git-branch-line" :title="`${zh ? '查看跳转：' : 'View transitions: '}${nodeLabel}`" :disabled="busy" @click="emit('inspect')" />
    </div>
    <Handle type="source" :position="sourcePosition" :connectable="false" />
  </div>
</template>

<style scoped lang="scss">
.project-flow-node {
  box-sizing: border-box;
  width: 210px;
  padding: 6px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  color: var(--agui-c-text-1);
  background: var(--agui-c-bg-panel);
  font-size: 12px;
}
.project-flow-node[data-flow-kind='chapter'] {
  border-color: var(--agui-c-primary);
}
.project-flow-node[data-flow-portal] {
  border-style: dashed;
}
.project-flow-node.is-playing {
  border-color: var(--agui-c-primary);
  box-shadow: inset 2px 0 0 var(--agui-c-primary);
}
.node-coverage {
  display: inline-flex;
  align-items: center;
  font-size: 14px;
}
.node-coverage[data-flow-coverage='hit'] {
  color: var(--agui-c-success-text);
}
.node-playing {
  padding: 0 4px;
  border-radius: var(--agui-radius-sm, 5px);
  background: var(--agui-c-selection);
  color: var(--agui-c-selection-text);
  font-size: 11px;
  line-height: 16px;
}
/* Neutral AGUI diff badge: never use green for added diffs. */
.node-diff-badge {
  padding: 0 4px;
  border: 1px solid var(--agui-c-border);
  border-radius: 2px;
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-1);
  font-size: 11px;
  line-height: 16px;
}
.node-diff-badge[data-diff-status='ambiguous'] {
  border-style: dashed;
  color: var(--agui-c-warning-text);
}
.node-diff-badge[data-diff-status='removed'] {
  color: var(--agui-c-text-2);
}
.node-action-menu {
  pointer-events: auto;
}
.node-aggregate {
  color: var(--agui-c-text-2);
  line-height: 18px;
}
.node-expand {
  pointer-events: auto;
  margin-left: auto;
}
.node-meta,
.node-state {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  color: var(--agui-c-text-2);
  line-height: 18px;
}
.node-meta {
  justify-content: space-between;
}
.node-kind {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.node-kind-icon {
  flex: none;
  width: 14px;
  height: 14px;
  color: inherit;
}
.node-source {
  // Read-only Vue Flow nodes disable pointer events; source remains actionable.
  pointer-events: auto;
  display: block;
  width: 100%;
  padding: 4px 2px;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  max-height: 70px;
  overflow: auto;
}
.node-state[data-state='unreachable'],
.node-diagnostics {
  color: var(--agui-c-warning-text);
}
</style>
