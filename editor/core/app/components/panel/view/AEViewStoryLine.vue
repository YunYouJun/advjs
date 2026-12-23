<script setup lang="ts">
import type { AdvDialoguesNode, RuntimeAddress } from '@advjs/types'
import type { ProjectFlowSource } from '../../../utils/project-flow'
import { useAdvContext } from '@advjs/client'
import { Toast } from '@advjs/gui'
import { TreeItem, TreeRoot } from 'reka-ui'
import { computed, ref, watch } from 'vue'
import { useEditorLocale } from '../../../composables/useEditorLocale'
import { useProjectSourceNavigation } from '../../../composables/useProjectSourceNavigation'
import { useFlowStore } from '../../../stores/flow'
import { useProjectStore } from '../../../stores/useProjectStore'
import { STORY_NODE_META, storyNodeIcon } from '../../../utils/story-node-icons'

export interface StoryLineTreeNode {
  id: string
  kind: 'chapter' | 'story' | 'choice' | 'dialogue'
  chapterId: string
  title: string
  icon: string
  address?: RuntimeAddress
  source?: ProjectFlowSource
  children?: StoryLineTreeNode[]
}

const { $adv } = useAdvContext()
const project = useProjectStore()
const flowStore = useFlowStore()
const navigation = useProjectSourceNavigation()
const { locale } = useEditorLocale()
const zh = computed(() => locale.value === 'zh-CN')
const busy = computed(() => flowStore.loading || navigation.busy.value)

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
          address: node.address,
          source: node.source,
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
    v-model:expanded="expanded"
    class="ae-storyline-tree list-none flex flex-col select-none"
    :items="items"
    :get-key="(item) => item.id"
    :multiple="false"
    :aria-busy="flowStore.loading"
  >
    <TreeItem
      v-for="item in flattenItems"
      v-slot="{ isExpanded }"
      v-bind="item.bind"
      :key="item._id"
      :style="{ 'padding-left': `${item.level * 0.75}rem` }"
      class="ae-storyline-item flex gap-1.5 cursor-pointer items-center"
      :class="{
        'is-active-node': isActiveChapter(item.value),
        'is-active-dialog': isActiveNode(item.value),
      }"
      :data-storyline-id="item.value.id"
      :data-storyline-kind="item.value.kind"
      @select="activateItem(item.value)"
    >
      <div
        v-if="item.hasChildren"
        :class="isExpanded ? 'i-ri-arrow-down-s-line' : 'i-ri-arrow-right-s-line'"
        class="ae-storyline-icon shrink-0 size-3.5"
        aria-hidden="true"
      />
      <div
        :class="item.value.icon"
        class="ae-storyline-icon shrink-0 size-3.5"
        aria-hidden="true"
      />
      <div class="ae-storyline-label truncate">
        {{ item.value.title }}
      </div>
    </TreeItem>
  </TreeRoot>
  <p v-else class="ae-storyline-empty" role="status" :aria-busy="flowStore.loading">
    {{ emptyMessage }}
  </p>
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
  padding-block: 2px;
  padding-right: var(--agui-space-2, 8px);
  border-radius: var(--agui-radius-sm, 5px);
  color: var(--agui-c-text-1);
  transition: background-color var(--agui-motion-duration, 120ms) var(--agui-motion-ease, ease);
}

.ae-storyline-item:hover {
  background: var(--agui-c-item-hover);
}

.ae-storyline-item.is-active-node {
  background: var(--agui-c-bg-soft);
}

.ae-storyline-item.is-active-dialog {
  background: var(--agui-c-bg-soft);
  box-shadow: inset 2px 0 0 var(--agui-c-primary);
  font-weight: 600;
}

.ae-storyline-item[data-selected] {
  background: var(--agui-c-selection);
  color: var(--agui-c-selection-text);
}

.ae-storyline-item:focus-visible {
  outline: var(--agui-focus-width, 2px) solid var(--agui-c-focus);
  outline-offset: var(--agui-focus-offset, -2px);
}

.ae-storyline-icon {
  color: var(--agui-c-text-2);
}

.ae-storyline-item[data-selected] .ae-storyline-icon {
  color: inherit;
}

@media (prefers-reduced-motion: reduce) {
  .ae-storyline-item {
    transition: none;
  }
}
</style>
