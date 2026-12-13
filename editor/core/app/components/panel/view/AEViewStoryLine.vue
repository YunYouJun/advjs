<script setup lang="ts">
import type { AdvDialoguesNode } from '@advjs/types'
import { useAdvContext } from '@advjs/client'
import { TreeItem, TreeRoot } from 'reka-ui'

const { $adv } = useAdvContext()

export interface TreeNode {
  id: string
  title: string
  icon?: string
  children?: TreeNode[]
}

const activeNodeId = computed(() => $adv.store.state.cursor.nodeId)
const activeFlowNodeId = computed(() => activeNodeId.value.split('.dialog-')[0])
const activeDialogIndex = computed(() => {
  const match = activeNodeId.value.match(/\.dialog-(\d+)$/)
  return match ? Number(match[1]) - 1 : 0
})

const items = computed(() => {
  const curChapter = $adv.gameConfig.value.chapters?.[0]
  if (!curChapter)
    return []

  // if (typeof curChapter.data === 'string')
  // return []

  const nodes = curChapter.nodes.map((node) => {
    const treeNode: TreeNode = {
      id: node.id,
      title: node.id,
      icon: 'lucide:file',
    }

    switch (String(node.type)) {
      case 'background':
        treeNode.icon = 'i-ri:signpost-line'
        break
      case 'choices':
        treeNode.icon = 'i-ri:toggle-line'
        break
      case 'tachie':
        treeNode.icon = 'i-ri:user-line'
        break
      case 'narration':
        treeNode.icon = 'i-ri:chat-2-line'
        break
      default:
        break
    }

    if (node.type === 'dialogues') {
      const curNode = node as unknown as AdvDialoguesNode
      if (curNode.dialogues.length > 0) {
        treeNode.children = curNode.dialogues.map((child, i) => ({
          id: `${node.id}-${i}`,
          title: `${i}. ${child.speaker}`,
          icon: 'i-ri-message-2-line',
        }))
      }
    }
    return treeNode
  })

  return nodes
})

const expanded = ref<string[]>([])
watch(
  activeFlowNodeId,
  (nodeId) => {
    if (!nodeId)
      return
    expanded.value = [nodeId]
  },
  { immediate: true },
)
</script>

<template>
  <TreeRoot
    v-slot="{ flattenItems }"
    v-model:expanded="expanded"
    class="ae-storyline-tree list-none flex flex-col select-none"
    :items="items"
    :get-key="(item) => item.id || ''"
    :multiple="false"
  >
    <TreeItem
      v-for="item in flattenItems"
      v-slot="{ isExpanded }"
      v-bind="item.bind"
      :key="item._id"
      :style="{ 'padding-left': `${item.level * 0.75}rem` }"
      class="ae-storyline-item flex gap-1.5 cursor-pointer items-center"
      :class="{
        'is-active-node': item.value.id === activeFlowNodeId,
        'is-active-dialog': item.value.id === `${activeFlowNodeId}-${activeDialogIndex}`,
      }"
    >
      <template v-if="item.hasChildren">
        <div
          v-if="!isExpanded"
          class="i-vscode-icons:folder-type-log shrink-0 size-4"
          aria-hidden="true"
        />
        <div
          v-else
          class="i-vscode-icons:folder-type-log-opened shrink-0 size-4"
          aria-hidden="true"
        />
      </template>
      <div
        v-else
        :class="item.value.icon || 'i-ri:file-3-line'"
        class="ae-storyline-icon shrink-0 size-3.5"
        aria-hidden="true"
      />
      <div class="ae-storyline-label truncate">
        {{ item.value.title }}
      </div>
    </TreeItem>
  </TreeRoot>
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
