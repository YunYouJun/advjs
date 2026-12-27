<script setup lang="ts">
import type { ToolbarDropdown } from '@advjs/gui/components/toolbar/types'
import type { AdvDialoguesNode, RuntimeAddress } from '@advjs/types'
import type { ProjectFlowNode, ProjectFlowSource } from '../../../utils/project-flow'
import { useAdvContext } from '@advjs/client'
import { Toast } from '@advjs/gui'
import AGUIIconButton from '@advjs/gui/components/button/AGUIIconButton.vue'
import AGUIDialog from '@advjs/gui/components/dialog/AGUIDialog.vue'
import AGUIDropdownMenu from '@advjs/gui/components/dropdown-menu/AGUIDropdownMenu.vue'
import { TreeItem, TreeRoot } from 'reka-ui'
import { computed, ref, shallowRef, watch } from 'vue'
import { useEditorLocale } from '../../../composables/useEditorLocale'
import { useProjectSourceNavigation } from '../../../composables/useProjectSourceNavigation'
import { useStoryNodeContext } from '../../../composables/useStoryNodeContext'
import { useStoryNodePlaytest } from '../../../composables/useStoryNodePlaytest'
import { useFlowStore } from '../../../stores/flow'
import { useProjectStore } from '../../../stores/useProjectStore'
import { STORY_NODE_META, storyNodeIcon } from '../../../utils/story-node-icons'
import { canQuickEditStoryNode } from '../../../utils/story-quick-edit'
import ProjectFlowQuickEdit from '../../system/flow/ProjectFlowQuickEdit.vue'

defineOptions({ inheritAttrs: false })

export interface StoryLineTreeNode {
  id: string
  kind: 'chapter' | 'story' | 'choice' | 'dialogue'
  chapterId: string
  title: string
  icon: string
  runtimeKind?: string
  address?: RuntimeAddress
  source?: ProjectFlowSource
  node?: ProjectFlowNode
  children?: StoryLineTreeNode[]
}

const { $adv } = useAdvContext()
const project = useProjectStore()
const flowStore = useFlowStore()
const navigation = useProjectSourceNavigation()
const storyPreview = useStoryNodePlaytest()
const { copyNodeContext } = useStoryNodeContext()
const { locale } = useEditorLocale()
const zh = computed(() => locale.value === 'zh-CN')
const editing = shallowRef<ProjectFlowNode>()
const saving = ref(false)
const busy = computed(() => flowStore.loading || navigation.busy.value || storyPreview.pending.value || saving.value)
const focusedItemId = ref('')

watch(() => project.workspace, () => {
  editing.value = undefined
}, { flush: 'sync' })

watch(() => [project.workspace, project.project] as const, ([workspace, model]) => {
  void flowStore.ensureProjectLoaded(model, workspace)
}, { immediate: true, flush: 'sync' })

const activeChapterId = computed(() => $adv.store?.state?.cursor?.chapterId ?? '')
const activeNodeId = computed(() => $adv.store?.state?.cursor?.nodeId ?? '')
const activeBaseNodeId = computed(() => activeNodeId.value.split('.dialog-')[0] ?? '')

const items = computed<StoryLineTreeNode[]>(() => {
  if (project.project) {
    const graph = flowStore.graph
    if (!graph?.chapters.length)
      return []
    const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
    return graph.chapters.map((chapter) => {
      const header = nodeById.get(`chapter:${chapter.id}`)
      const children: StoryLineTreeNode[] = []
      for (const nodeId of chapter.nodeIds) {
        const node = nodeById.get(nodeId)
        if (!node)
          continue
        children.push({
          id: node.id,
          kind: node.kind === 'choice' ? 'choice' : 'story',
          chapterId: node.chapterId,
          title: node.label,
          icon: storyNodeIcon(node.kind, node.runtimeKind),
          runtimeKind: node.runtimeKind,
          address: node.address,
          source: node.source,
          node,
        })
      }
      return {
        id: `chapter:${chapter.id}`,
        kind: 'chapter',
        chapterId: chapter.id,
        title: chapter.title || chapter.id,
        icon: STORY_NODE_META.chapter!.icon,
        source: header?.source,
        children: children.length ? children : undefined,
      }
    })
  }

  // Standalone preview fallback when no project workspace is open.
  const chapters = $adv.gameConfig?.value?.chapters ?? []
  return chapters.map((chapter, chapterIndex) => {
    const chapterId = chapter.id || `chapter-${chapterIndex}`
    const nodes = (chapter.nodes ?? []).map((node): StoryLineTreeNode => {
      const treeNode: StoryLineTreeNode = {
        id: `${chapterId}:${node.id}`,
        kind: node.type === 'choices' ? 'choice' : 'story',
        chapterId,
        title: node.id,
        icon: storyNodeIcon('story', String(node.type)),
        runtimeKind: String(node.type),
        address: { chapterId, nodeId: node.id },
      }
      if (node.type === 'dialogues') {
        const dialoguesNode = node as unknown as AdvDialoguesNode
        if (dialoguesNode.dialogues?.length) {
          treeNode.children = dialoguesNode.dialogues.map((child, index) => ({
            id: `${chapterId}:${node.id}.dialog-${index + 1}`,
            kind: 'dialogue',
            chapterId,
            title: `${index + 1}. ${child.speaker}`,
            icon: STORY_NODE_META.dialogue!.icon,
            address: {
              chapterId,
              nodeId: index === 0 ? node.id : `${node.id}.dialog-${index + 1}`,
            },
          }))
        }
      }
      return treeNode
    })
    return {
      id: `chapter:${chapterId}`,
      kind: 'chapter',
      chapterId,
      title: chapter.title || chapterId,
      icon: STORY_NODE_META.chapter!.icon,
      children: nodes.length ? nodes : undefined,
    }
  })
})

const emptyMessage = computed(() => {
  if (!project.project)
    return zh.value ? '打开项目后查看章节与剧情大纲。' : 'Open a project to view chapters and story outline.'
  if (flowStore.loading)
    return zh.value ? '正在更新故事线…' : 'Updating story outline…'
  if (flowStore.graph?.status === 'invalid')
    return zh.value ? '项目编译未通过，请先修复诊断。' : 'Compilation failed. Fix diagnostics first.'
  return zh.value ? '当前项目尚无可展示的章节。' : 'No chapters are available in this project.'
})

const expanded = ref<string[]>([])
watch(
  activeChapterId,
  (chapterId) => {
    if (!chapterId)
      return
    const key = `chapter:${chapterId}`
    if (!expanded.value.includes(key))
      expanded.value = [...expanded.value, key]
  },
  { immediate: true },
)

function collectHighlightableNodes(nodes: StoryLineTreeNode[], out: StoryLineTreeNode[] = []) {
  for (const node of nodes) {
    if (node.kind === 'story' || node.kind === 'dialogue')
      out.push(node)
    if (node.children?.length)
      collectHighlightableNodes(node.children, out)
  }
  return out
}

// Match at most one story/dialogue node: choice items share their parent's
// runtime address in project-flow, and expanded dialogue lines share a base id.
const activeItemId = computed<string | undefined>(() => {
  if (!activeNodeId.value)
    return undefined
  const candidates = collectHighlightableNodes(items.value).filter(item =>
    item.address && (!activeChapterId.value || item.address.chapterId === activeChapterId.value),
  )
  const exact = candidates.find(item => item.address?.nodeId === activeNodeId.value)
  if (exact)
    return exact.id
  const baseMatch = candidates.find(item => item.kind === 'story' && item.address?.nodeId === activeBaseNodeId.value)
  return baseMatch?.id
})

function isActiveChapter(item: StoryLineTreeNode) {
  return item.kind === 'chapter' && Boolean(activeChapterId.value) && item.chapterId === activeChapterId.value
}

function isActiveNode(item: StoryLineTreeNode) {
  return Boolean(activeItemId.value && item.id === activeItemId.value)
}

function playtestLabel(item: StoryLineTreeNode) {
  return zh.value ? `从此处试玩：${item.title}` : `Playtest from here: ${item.title}`
}

function nodeMenu(node: ProjectFlowNode): ToolbarDropdown {
  const children: ToolbarDropdown['children'] = []
  if (canQuickEditStoryNode(node)) {
    children.push({
      type: 'item',
      icon: 'i-ri-edit-line',
      label: zh.value ? '快速编辑' : 'Quick edit',
      onClick: () => { editing.value = node },
    })
  }
  children.push({
    type: 'item',
    icon: 'i-ri-clipboard-line',
    label: zh.value ? '复制 AI 上下文' : 'Copy AI context',
    onClick: () => copyNodeContext(node),
  })
  return { type: 'dropdown', name: '', children }
}

function finishEdit(playtest: boolean) {
  const node = editing.value
  editing.value = undefined
  if (playtest && node)
    void storyPreview.playtestNode(node)
}

async function activateItem(item: StoryLineTreeNode) {
  if (busy.value)
    return
  flowStore.selectChapter(item.chapterId)
  if (item.kind !== 'chapter' && item.source) {
    const opened = await navigation.navigate(item.source)
    if (!opened && navigation.error.value) {
      Toast({
        title: zh.value ? '无法定位源码' : 'Could not open source',
        description: navigation.error.value,
        type: 'error',
      })
    }
  }
}
</script>

<template>
  <TreeRoot
    v-if="items.length"
    v-slot="{ flattenItems }"
    v-bind="$attrs"
    v-model:expanded="expanded"
    class="ae-storyline-tree list-none flex flex-col select-none"
    :items="items"
    :get-key="(item) => item.id"
    :multiple="false"
    :aria-busy="busy"
  >
    <li v-if="storyPreview.unavailableReason.value" role="presentation" class="ae-storyline-empty">
      <span role="status">{{ storyPreview.unavailableReason.value }}</span>
    </li>
    <TreeItem
      v-for="item in flattenItems"
      v-slot="{ isExpanded }"
      v-bind="item.bind"
      :key="item._id"
      :style="{ '--story-depth': item.level - 1 }"
      class="ae-storyline-item flex shrink-0 gap-1 cursor-pointer items-center"
      :class="{
        'is-active-node': isActiveChapter(item.value),
        'is-active-dialog': isActiveNode(item.value),
      }"
      :data-storyline-id="item.value.id"
      :data-storyline-kind="item.value.kind"
      :aria-current="isActiveNode(item.value) ? 'step' : undefined"
      @focusin="focusedItemId = item.value.id"
      @select="activateItem(item.value)"
    >
      <div
        :class="item.hasChildren && (isExpanded ? 'i-ri-arrow-down-s-line' : 'i-ri-arrow-right-s-line')"
        class="ae-storyline-icon shrink-0 size-3"
        aria-hidden="true"
      />
      <div
        :class="item.value.icon"
        :data-story-icon="item.value.runtimeKind ?? item.value.kind"
        class="ae-storyline-icon shrink-0 size-3.5"
        aria-hidden="true"
      />
      <div class="ae-storyline-label flex-1 min-w-0 truncate" :title="item.value.title">
        {{ item.value.title }}
      </div>
      <!-- Tab reaches the focused row's action without traversing every expanded node. -->
      <AGUIIconButton
        v-if="item.value.address && (item.value.kind === 'story' || item.value.kind === 'dialogue')"
        class="story-playtest"
        :icon="isActiveNode(item.value) ? 'i-ri-play-fill' : 'i-ri-play-line'"
        :tabindex="focusedItemId === item.value.id ? 0 : -1"
        :aria-label="playtestLabel(item.value)"
        :title="storyPreview.reasonFor(item.value) || playtestLabel(item.value)"
        :disabled="busy || !!storyPreview.reasonFor(item.value)"
        @click.stop="storyPreview.playtestNode(item.value)"
        @keydown.enter.stop
        @keydown.space.stop
      />
      <AGUIDropdownMenu v-if="item.value.node?.address && item.value.source?.path.endsWith('.adv.md')" :data="nodeMenu(item.value.node)">
        <template #trigger>
          <AGUIIconButton
            icon="i-ri-more-2-line"
            :tabindex="focusedItemId === item.value.id ? 0 : -1"
            :title="zh ? `更多操作：${item.value.title}` : `More actions: ${item.value.title}`"
            :disabled="busy"
            @click.stop
            @keydown.stop
          />
        </template>
      </AGUIDropdownMenu>
    </TreeItem>
  </TreeRoot>
  <p v-else v-bind="$attrs" class="ae-storyline-empty" role="status" :aria-busy="flowStore.loading">
    {{ emptyMessage }}
  </p>
  <AGUIDialog
    :open="!!editing"
    :title="zh ? '快速编辑' : 'Quick edit'"
    content-class="w-md"
    @update:open="!$event && !saving && finishEdit(false)"
  >
    <ProjectFlowQuickEdit
      v-if="editing"
      :node="editing"
      :zh="zh"
      :write-blocked="flowStore.loading"
      :playtest-reason="storyPreview.reasonFor(editing)"
      dialog
      @saving-change="saving = $event"
      @close="finishEdit(false)"
      @saved="finishEdit"
    />
  </AGUIDialog>
</template>

<style scoped>
.ae-storyline-tree {
  margin: 0;
  padding: var(--agui-space-1, 4px);
  color: var(--agui-c-text-1);
  font-family: var(--agui-font-family-ui);
  font-size: var(--agui-font-size-body, 12px);
  line-height: 1.5;
}

.ae-storyline-empty {
  margin: 0;
  padding: var(--agui-space-2, 8px);
  color: var(--agui-c-text-2);
  font-family: var(--agui-font-family-ui);
  font-size: var(--agui-font-size-body, 12px);
  line-height: 1.5;
}

.ae-storyline-item {
  min-height: var(--agui-control-height, 24px);
  padding-inline-start: calc(var(--story-depth) * var(--agui-space-3));
  padding-inline-end: var(--agui-space-1, 4px);
  border-radius: var(--agui-radius-sm, 5px);
  color: var(--agui-c-text-1);
  transition: background-color var(--agui-motion-duration, 120ms) var(--agui-motion-ease, ease);
}

.ae-storyline-item.is-active-node,
.ae-storyline-item.is-active-dialog {
  font-weight: 600;
}

.ae-storyline-item.is-active-dialog {
  background: var(--agui-c-bg-soft);
}

.ae-storyline-item:hover {
  background: var(--agui-c-item-hover);
}

.ae-storyline-item[data-selected] {
  background: var(--agui-c-selection);
  color: var(--agui-c-selection-text);
}

.ae-storyline-item:focus-visible {
  outline: var(--agui-focus-width, 2px) solid var(--agui-c-focus);
  outline-offset: var(--agui-focus-offset, -2px);
}

.ae-storyline-icon,
.ae-storyline-item .agui-icon-button {
  color: var(--agui-c-text-2);
}

[data-story-icon='chapter'],
[data-story-icon='anchor'] {
  color: var(--agui-c-story-structure);
}

[data-story-icon='dialog'],
[data-story-icon='dialogues'],
[data-story-icon='dialogue'] {
  color: var(--agui-c-story-dialogue);
}

[data-story-icon='choices'],
[data-story-icon='choice'],
[data-story-icon='jump'] {
  color: var(--agui-c-story-branch);
}

[data-story-icon='scene'],
[data-story-icon='background'],
[data-story-icon='tachie'],
[data-story-icon='effects'],
[data-story-icon='actions'] {
  color: var(--agui-c-story-stage);
}

[data-story-icon='end'] {
  color: var(--agui-c-story-ending);
}

.ae-storyline-item.is-active-dialog .story-playtest {
  color: var(--agui-c-link);
}

@media (prefers-reduced-motion: reduce) {
  .ae-storyline-item {
    transition: none;
  }
}
</style>
