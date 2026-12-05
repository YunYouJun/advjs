<script setup lang="ts">
import type { FSDirItem, FSFileItem, FSItem } from '@advjs/gui'
import { getFileTypeFromPath, getIconFromFileType, listFilesInDir } from '@advjs/gui'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { SIcon, SList, SSpinner } from './ui'

const props = defineProps<{
  dir: FSDirItem
  selectedFile?: string
}>()

const emit = defineEmits<{
  (e: 'fileSelect', item: FSFileItem): void
}>()

const { t } = useI18n()

interface FlatNode {
  item: FSItem
  path: string
  depth: number
}

const expandedPaths = reactive(new Set<string>())
const rootChildren = ref<FSItem[]>([])
const rootLoading = ref(false)

/** Directories to auto-expand on first load */
const AUTO_EXPAND_DIRS = new Set(['adv', 'src', 'chapters'])

/** Get vscode-icons class for a file node */
function getFileIcon(name: string): string {
  return getIconFromFileType(getFileTypeFromPath(name))
}

/** Get vscode-icons class for a folder node, with open/close state */
function getFolderIcon(path: string): string {
  if (expandedPaths.has(path))
    return 'i-vscode-icons-default-folder-opened'
  return 'i-vscode-icons-default-folder'
}

async function loadRootChildren() {
  rootLoading.value = true
  try {
    const children = await listFilesInDir(props.dir, { showFiles: true })
    rootChildren.value = children

    // Auto-expand key directories
    for (const child of children) {
      if (child.kind === 'directory' && AUTO_EXPAND_DIRS.has(child.name.toLowerCase()))
        expandedPaths.add(child.name)
    }
  }
  catch {
    rootChildren.value = []
  }
  finally {
    rootLoading.value = false
  }
}

watch(() => props.dir, () => {
  expandedPaths.clear()
  rootChildren.value = []
  loadRootChildren()
})

onMounted(loadRootChildren)

function toggleDir(path: string) {
  if (expandedPaths.has(path))
    expandedPaths.delete(path)
  else
    expandedPaths.add(path)
}

const flatNodes = computed<FlatNode[]>(() => {
  const nodes: FlatNode[] = []

  function walk(items: FSItem[], parentPath: string, depth: number) {
    for (const item of items) {
      const path = parentPath ? `${parentPath}/${item.name}` : item.name
      nodes.push({ item, path, depth })

      if (
        item.kind === 'directory'
        && expandedPaths.has(path)
        && (item as FSDirItem).children
      ) {
        walk((item as FSDirItem).children!, path, depth + 1)
      }
    }
  }

  walk(rootChildren.value, '', 0)
  return nodes
})

function handleFileClick(item: FSFileItem) {
  emit('fileSelect', item)
}
</script>

<template>
  <SList lines="full" class="mobile-file-tree">
    <!-- Loading root -->
    <div v-if="rootLoading" class="tree-loading">
      <SSpinner size="sm" />
      <span class="tree-loading__label">
        {{ t('workspace.fileTree') }}...
      </span>
    </div>

    <!-- Empty state -->
    <div v-else-if="rootChildren.length === 0" class="tree-empty">
      <span class="tree-empty__label">
        {{ t('workspace.selectFile') }}
      </span>
    </div>

    <!-- Flat node list -->
    <template v-for="node in flatNodes" :key="node.path">
      <!-- Directory node -->
      <button
        v-if="node.item.kind === 'directory'"
        type="button"
        class="tree-node"
        :style="{ paddingLeft: `${node.depth * 20 + 16}px` }"
        @click="toggleDir(node.path)"
      >
        <div class="tree-slot-start">
          <SIcon
            icon="chevronForward"
            class="tree-chevron"
            :class="{ 'tree-chevron--expanded': expandedPaths.has(node.path) }"
          />
          <span class="tree-icon" :class="getFolderIcon(node.path)" />
        </div>
        <span class="tree-label">{{ node.item.name }}</span>
      </button>

      <!-- File node -->
      <button
        v-else
        type="button"
        class="tree-node"
        :class="{ 'tree-node--selected': selectedFile === node.item.name }"
        :style="{ paddingLeft: `${node.depth * 20 + 16}px` }"
        @click="handleFileClick(node.item as FSFileItem)"
      >
        <div class="tree-slot-start">
          <span class="tree-chevron-spacer" />
          <span class="tree-icon" :class="getFileIcon(node.item.name)" />
        </div>
        <span class="tree-label">{{ node.item.name }}</span>
      </button>
    </template>
  </SList>
</template>

<style scoped>
.mobile-file-tree {
  padding: 0;
}

.tree-node {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 36px;
  padding: 6px 8px 6px 16px;
  border: none;
  background: transparent;
  color: var(--adv-text-primary);
  font: inherit;
  font-size: var(--adv-font-body-sm);
  text-align: left;
  cursor: pointer;
  transition: background var(--adv-duration-fast, 150ms) ease;
}

.tree-node:hover {
  background: var(--adv-surface-elevated);
}

.tree-node--selected {
  background: var(--adv-primary-light);
  color: var(--adv-primary);
  font-weight: 600;
}

.tree-slot-start {
  display: flex;
  align-items: center;
  margin-right: 6px;
  flex-shrink: 0;
}

.tree-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-chevron {
  font-size: var(--adv-font-body-sm);
  margin-right: 2px;
  transition: transform 0.2s ease;
  flex-shrink: 0;
  color: var(--adv-text-tertiary);
}

.tree-chevron--expanded {
  transform: rotate(90deg);
}

.tree-chevron-spacer {
  display: inline-block;
  width: 14px;
  flex-shrink: 0;
}

.tree-icon {
  font-size: var(--adv-font-subtitle);
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.tree-loading,
.tree-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--adv-space-sm);
  min-height: 60px;
  padding: var(--adv-space-md);
  color: var(--adv-text-secondary);
  font-size: var(--adv-font-body-sm);
}

.tree-empty__label {
  color: var(--adv-text-tertiary);
  text-align: center;
}
</style>
