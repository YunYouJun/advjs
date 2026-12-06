<script setup lang="ts">
import type { KnowledgeEntry } from '../../composables/useKnowledgeBase'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import LayoutPage from '../../components/common/LayoutPage.vue'
import KnowledgeEditorForm from '../../components/KnowledgeEditorForm.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SChip from '../../components/ui/SChip.vue'
import SContent from '../../components/ui/SContent.vue'
import SFab from '../../components/ui/SFab.vue'
import SHeader from '../../components/ui/SHeader.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SList from '../../components/ui/SList.vue'
import SListItem from '../../components/ui/SListItem.vue'
import SModal from '../../components/ui/SModal.vue'
import SPullRefresh from '../../components/ui/SPullRefresh.vue'
import SSearchbar from '../../components/ui/SSearchbar.vue'
import SSwipeActions from '../../components/ui/SSwipeActions.vue'
import SToolbar from '../../components/ui/SToolbar.vue'
import { useKnowledgeBase } from '../../composables/useKnowledgeBase'
import { useProjectContent } from '../../composables/useProjectContent'
import { showAlert } from '../../composables/useStudioOverlay'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { useStudioStore } from '../../stores/useStudioStore'
import { showToast } from '../../utils/toast'

const HEADING_LINE_RE = /^#[^\n]*\n\n?/

const { t } = useI18n()
const studioStore = useStudioStore()
const settingsStore = useSettingsStore()
const { getFs } = useProjectContent()
const knowledgeBase = useKnowledgeBase()

// --- Search ---
const searchQuery = ref('')
const selectedDomain = ref<string | null>(null)

const filteredEntries = computed(() => {
  let result = knowledgeBase.entries.value
  if (selectedDomain.value) {
    result = result.filter(e => e.domain === selectedDomain.value)
  }
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase()
    result = result.filter(e =>
      e.title.toLowerCase().includes(q)
      || e.content.toLowerCase().includes(q)
      || e.domain.toLowerCase().includes(q),
    )
  }
  return result
})

// --- Refresh ---
async function handleRefresh(done: () => void) {
  try {
    await reloadKnowledge()
  }
  finally {
    done()
  }
}

async function reloadKnowledge() {
  const project = studioStore.currentProject
  if (!project)
    return
  const fs = getFs()
  if (fs) {
    await knowledgeBase.loadFromFs(fs)
  }
  else if (project.source === 'cos' && project.cosPrefix) {
    await knowledgeBase.loadFromCos(settingsStore.cos, project.cosPrefix)
  }
}

// --- Editor modal ---
const showEditor = ref(false)
const editingEntry = ref<KnowledgeEntry | null>(null)
const editorData = ref({ title: '', domain: 'general', content: '' })

function handleCreate() {
  editingEntry.value = null
  editorData.value = { title: '', domain: 'general', content: '' }
  showEditor.value = true
}

function handleEdit(entry: KnowledgeEntry) {
  editingEntry.value = entry
  // Extract body content (remove # heading line)
  const bodyContent = entry.content.replace(HEADING_LINE_RE, '').trim()
  editorData.value = {
    title: entry.title,
    domain: entry.domain,
    content: bodyContent,
  }
  showEditor.value = true
}

function handleEditorUpdate(data: { title: string, domain: string, content: string }) {
  editorData.value = data
}

async function handleSave() {
  const fs = getFs()
  if (!fs)
    return

  const { title, domain, content } = editorData.value
  if (!title.trim()) {
    await showToast(t('knowledge.titleRequired'), 'warning')
    return
  }

  try {
    if (editingEntry.value) {
      // Update existing
      const fullContent = `# ${title}\n\n${content}`
      const updatedEntry: KnowledgeEntry = {
        ...editingEntry.value,
        title,
        domain,
        content: fullContent,
        sections: [], // Will be re-parsed on next load
      }
      await knowledgeBase.saveEntryFs(fs, updatedEntry)
    }
    else {
      // Create new
      await knowledgeBase.createEntryFs(fs, domain, title, content)
    }

    showEditor.value = false
    await showToast(t('contentEditor.saveSuccess'), 'success')
  }
  catch {
    await showToast(t('contentEditor.saveFailed', { error: '' }), 'danger')
  }
}

// --- Delete ---
async function handleDelete(entry: KnowledgeEntry) {
  await showAlert({
    header: t('common.confirmDelete'),
    message: t('knowledge.confirmDelete', { name: entry.title }),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.delete'),
        role: 'destructive',
        handler: async () => {
          const fs = getFs()
          if (!fs)
            return
          try {
            await knowledgeBase.deleteEntryFs(fs, entry.file)
            await showToast(t('common.deleted'), 'success')
          }
          catch {
            await showToast(t('contentEditor.saveFailed', { error: '' }), 'danger')
          }
        },
      },
    ],
  })
}
</script>

<template>
  <LayoutPage :title="t('knowledge.title')" show-back-button default-href="/tabs/workspace">
    <template #header-extra>
      <SToolbar>
        <SSearchbar
          v-model="searchQuery"
          class="search-bar"
          :placeholder="t('knowledge.search')"
          :debounce="200"
        />
      </SToolbar>
    </template>

    <SPullRefresh @refresh="handleRefresh">
      <!-- Domain filter chips -->
      <div v-if="knowledgeBase.domains.value.length > 1" class="domain-chips">
        <button
          type="button"
          class="chip-btn"
          @click="selectedDomain = null"
        >
          <SChip :variant="selectedDomain === null ? 'primary' : 'neutral'">
            {{ t('world.timelineFilterAll') }}
          </SChip>
        </button>
        <button
          v-for="d in knowledgeBase.domains.value"
          :key="d"
          type="button"
          class="chip-btn"
          @click="selectedDomain = d"
        >
          <SChip :variant="selectedDomain === d ? 'primary' : 'neutral'">
            {{ d }}
          </SChip>
        </button>
      </div>

      <!-- Empty state -->
      <div v-if="!knowledgeBase.isLoading.value && filteredEntries.length === 0" class="empty-state">
        <SIcon :icon="studioIcons.book" class="empty-state__icon" />
        <p class="empty-state__title">
          {{ searchQuery ? t('knowledge.emptySearch') : t('world.knowledgeEmpty') }}
        </p>
        <p class="empty-state__hint">
          {{ t('world.knowledgeEmptyHint') }}
        </p>
      </div>

      <!-- Entry list -->
      <SList v-else>
        <SSwipeActions v-for="entry in filteredEntries" :key="entry.file">
          <SListItem
            :title="entry.title"
            :subtitle="`${entry.domain} · ${entry.sections.length} ${t('world.knowledgeSections', { count: entry.sections.length })}`"
            @click="handleEdit(entry)"
          >
            <template #trailing>
              <span class="entry-size">{{ Math.round(entry.content.length / 1000) }}k</span>
            </template>
          </SListItem>
          <template #actions="{ close }">
            <button
              type="button"
              class="swipe-delete-btn"
              :aria-label="t('common.delete')"
              @click="close(); handleDelete(entry)"
            >
              <SIcon :icon="studioIcons.trash" />
            </button>
          </template>
        </SSwipeActions>
      </SList>
    </SPullRefresh>

    <!-- FAB -->
    <SFab
      vertical="bottom"
      horizontal="end"
      :aria-label="t('knowledge.create')"
      @click="handleCreate"
    >
      <SIcon :icon="studioIcons.add" />
    </SFab>

    <!-- Editor Modal -->
    <SModal
      :open="showEditor"
      :title="editingEntry ? t('knowledge.edit') : t('knowledge.create')"
      size="lg"
      @update:open="showEditor = $event"
      @did-dismiss="showEditor = false"
    >
      <SHeader bordered>
        <SToolbar :title="editingEntry ? t('knowledge.edit') : t('knowledge.create')" centered>
          <template #start>
            <SButton variant="ghost" size="sm" @click="showEditor = false">
              {{ t('common.cancel') }}
            </SButton>
          </template>
          <template #end>
            <SButton variant="primary" size="sm" @click="handleSave">
              {{ t('common.save') }}
            </SButton>
          </template>
        </SToolbar>
      </SHeader>
      <SContent>
        <KnowledgeEditorForm
          :title="editorData.title"
          :domain="editorData.domain"
          :content="editorData.content"
          :domains="knowledgeBase.domains.value"
          :is-edit="!!editingEntry"
          @update="handleEditorUpdate"
        />
      </SContent>
    </SModal>
  </LayoutPage>
</template>

<style scoped>
.search-bar {
  width: 100%;
}

.domain-chips {
  display: flex;
  gap: 6px;
  padding: var(--adv-space-sm) var(--adv-space-md);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.chip-btn {
  flex-shrink: 0;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.entry-size {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
}

.swipe-delete-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 48px;
  padding: 0 14px;
  border: none;
  background: var(--adv-danger);
  color: #ffffff;
  font-size: var(--adv-font-icon-sm);
  cursor: pointer;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--adv-space-2xl) var(--adv-space-lg);
  text-align: center;
}

.empty-state__icon {
  font-size: var(--adv-font-display-xl);
  color: var(--adv-text-tertiary);
  margin-bottom: var(--adv-space-md);
}

.empty-state__title {
  font-size: var(--adv-font-body);
  color: var(--adv-text-secondary);
  margin: 0 0 var(--adv-space-xs);
}

.empty-state__hint {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  margin: 0;
}
</style>
