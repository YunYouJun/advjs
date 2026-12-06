<script setup lang="ts">
import type { StudioIconKey } from './ui'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  SButton,
  SChip,
  SContent,
  SHeader,
  SIcon,
  SList,
  SModal,
  SToolbar,
} from './ui'

const props = defineProps<{
  chapters: string[]
  currentChapter?: string
  nodes?: { index: number, type: string, preview: string }[]
  currentNodeIndex?: number
}>()

const emit = defineEmits<{
  select: [file: string]
  selectNode: [index: number]
}>()

const { t } = useI18n()
const isOpen = ref(false)

// Reset to current chapter view when modal opens
const activeChapter = ref('')
watch(isOpen, (open) => {
  if (open)
    activeChapter.value = props.currentChapter || props.chapters[0] || ''
})

const displayChapters = computed(() =>
  props.chapters.map(f => ({
    file: f,
    name: f.split('/').pop()?.replace('.adv.md', '') || f,
  })),
)

function selectChapter(file: string) {
  activeChapter.value = file
  emit('select', file)
}

function selectNode(index: number) {
  emit('selectNode', index)
  isOpen.value = false
}

function getNodeIcon(type: string): StudioIconKey {
  switch (type) {
    case 'dialog': return 'chatbox'
    case 'narration': return 'reader'
    case 'choices': return 'chatbubbles'
    case 'paragraph': return 'text'
    default: return 'list'
  }
}
</script>

<template>
  <SButton variant="icon" size="sm" :aria-label="t('preview.nodes')" @click="isOpen = true">
    <SIcon icon="list" />
  </SButton>

  <SModal
    :open="isOpen"
    size="sheet"
    :title="t('preview.nodes')"
    @update:open="isOpen = $event"
  >
    <SHeader>
      <SToolbar :title="t('preview.nodes')">
        <template #end>
          <SButton variant="ghost" size="sm" @click="isOpen = false">
            {{ t('common.ok') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent>
      <!-- Chapter chips (horizontal scroll) -->
      <div v-if="chapters.length > 1" class="chapter-chips">
        <button
          v-for="ch in displayChapters"
          :key="ch.file"
          type="button"
          class="chapter-chip-btn"
          @click="selectChapter(ch.file)"
        >
          <SChip :variant="ch.file === activeChapter ? 'primary' : 'neutral'">
            {{ ch.name }}
          </SChip>
        </button>
      </div>

      <!-- Node list -->
      <SList v-if="nodes && nodes.length > 0" lines="full">
        <button
          v-for="node in nodes"
          :key="node.index"
          type="button"
          class="node-item"
          :class="{ 'node-item--active': node.index === currentNodeIndex }"
          @click="selectNode(node.index)"
        >
          <SIcon :icon="getNodeIcon(node.type)" class="node-item__icon" />
          <div class="node-item__body">
            <h3 class="node-item__title">
              <span class="node-item__index">#{{ node.index + 1 }}</span>
              <span class="node-item__type">{{ node.type }}</span>
            </h3>
            <p class="node-item__preview">
              {{ node.preview }}
            </p>
          </div>
        </button>
      </SList>

      <div v-else class="empty-selector">
        <p>{{ t('preview.noChapters') }}</p>
      </div>
    </SContent>
  </SModal>
</template>

<style scoped>
.chapter-chips {
  display: flex;
  gap: 6px;
  padding: var(--adv-space-sm) var(--adv-space-md);
  overflow-x: auto;
  flex-shrink: 0;
  border-bottom: 1px solid var(--adv-border-subtle);
}

.chapter-chip-btn {
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  flex-shrink: 0;
}

.node-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 16px;
  border: none;
  background: transparent;
  color: var(--adv-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--adv-duration-fast, 150ms) ease;
}

.node-item:hover {
  background: var(--adv-surface-elevated);
}

.node-item--active {
  background: var(--adv-primary-light);
  color: var(--adv-primary);
}

.node-item__icon {
  font-size: 18px;
  color: var(--adv-text-secondary);
  flex-shrink: 0;
}

.node-item--active .node-item__icon {
  color: var(--adv-primary);
}

.node-item__body {
  flex: 1;
  min-width: 0;
}

.node-item__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}

.node-item__index {
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-tertiary);
  min-width: 28px;
}

.node-item__type {
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  text-transform: capitalize;
}

.node-item__preview {
  margin: 2px 0 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.empty-selector {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--adv-space-lg);
  color: var(--adv-text-tertiary);
}
</style>
