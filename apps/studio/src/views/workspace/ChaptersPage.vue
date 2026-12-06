<script setup lang="ts">
import type { ChapterFormData } from '@advjs/parser'
import type { ChapterInfo } from '../../composables/useProjectContent'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import MarkdownMusicBinding from '../../components/audio/MarkdownMusicBinding.vue'
import ChapterCard from '../../components/ChapterCard.vue'
import ChapterEditorForm from '../../components/ChapterEditorForm.vue'
import DraftRestoreBanner from '../../components/common/DraftRestoreBanner.vue'
import LayoutPage from '../../components/common/LayoutPage.vue'
import ContentEditorModal from '../../components/ContentEditorModal.vue'
import FlowWorkspace from '../../components/flow/FlowWorkspace.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SFab from '../../components/ui/SFab.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SPullRefresh from '../../components/ui/SPullRefresh.vue'
import SSearchbar from '../../components/ui/SSearchbar.vue'
import SSwipeActions from '../../components/ui/SSwipeActions.vue'
import SToolbar from '../../components/ui/SToolbar.vue'
import { useContentDelete } from '../../composables/useContentDelete'
import { useContentEditor } from '../../composables/useContentEditor'
import { useContentSave } from '../../composables/useContentSave'
import { useProjectContent } from '../../composables/useProjectContent'
import { useRecentActivity } from '../../composables/useRecentActivity'
import { useStudioStore } from '../../stores/useStudioStore'
import { musicAssetQuery } from '../../utils/musicWorkflow'
import { loadStudioSourceFormat } from '../../utils/projectRuntimeFiles'
import { showToast } from '../../utils/toast'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const studio = useStudioStore()
const active = shallowRef(true)
const sourceFormat = shallowRef<'flow' | 'adv-md'>('adv-md')
watch(() => route.path, path => active.value = path === '/tabs/workspace/chapters', { immediate: true })
onMounted(() => {
  active.value = route.path === '/tabs/workspace/chapters'
})
onBeforeUnmount(() => {
  active.value = false
})

const { chapters, reload, getFs, whenReady } = useProjectContent()
watch(() => studio.currentProjectId, async () => {
  await whenReady()
  const fs = getFs()
  if (fs)
    sourceFormat.value = await loadStudioSourceFormat(fs)
}, { immediate: true })
const { isSaving, saveContent } = useContentSave()
const { deleteFile } = useContentDelete()
const { trackAccess } = useRecentActivity()

// --- Search ---
const searchQuery = ref('')
const filteredChapters = computed<ChapterInfo[]>(() => {
  if (!searchQuery.value)
    return chapters.value
  const q = searchQuery.value.toLowerCase()
  return chapters.value.filter(c =>
    c.name.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q),
  )
})

async function handleRefresh(done: () => void) {
  try {
    await reload()
  }
  finally {
    done()
  }
}

// --- Chapter editor ---
const chapterEditor = useContentEditor<ChapterFormData>('chapter', () => ({
  filename: '',
  title: '',
  plotSummary: '',
  content: '',
}), { getFs })

// --- Navigation ---
function handleEditChapter(file: string) {
  const name = file.split('/').pop()?.replace('.adv.md', '') || file
  trackAccess({ id: file, label: name, type: 'chapter', action: 'edit' })
  router.push(`/editor?file=${encodeURIComponent(file)}`)
}

function handlePlayChapter(file: string) {
  const name = file.split('/').pop()?.replace('.adv.md', '') || file
  trackAccess({ id: file, label: name, type: 'chapter', action: 'view' })
  router.push(`/tabs/play?file=${encodeURIComponent(file)}`)
}

// --- Save ---
async function handleSaveChapter() {
  const errors = chapterEditor.validate()
  if (errors.length > 0) {
    await showToast(t('contentEditor.validationError', { errors: errors.join(', ') }), 'warning')
    return
  }

  const fs = getFs()
  if (!fs) {
    await showToast(t('contentEditor.saveFailed', { error: 'No file system' }), 'danger')
    return
  }

  const result = await saveContent(fs, 'chapter', chapterEditor.mode.value, chapterEditor.formData.value, chapterEditor.originalId.value, chapterEditor.saveContext())
  if (result.success) {
    const complete = chapterEditor.onSaved(result)
    await showToast(t(complete ? 'contentEditor.saveSuccess' : 'contentEditor.savedWithNewerDraft'))
    await reload()
  }
  else {
    await showToast(result.conflict ? t('contentEditor.formSourceChanged') : t('contentEditor.saveFailed', { error: result.error }), 'danger')
  }
}

// --- Delete ---
async function handleDeleteChapter(file: string) {
  const name = file.split('/').pop()?.replace('.adv.md', '') || file
  await deleteFile(file, t('chapters.confirmDelete', { name }))
}
</script>

<template>
  <LayoutPage :title="t('preview.chapters')" show-back-button default-href="/tabs/workspace">
    <template #header-extra>
      <SToolbar v-if="sourceFormat !== 'flow'">
        <SSearchbar
          v-model="searchQuery"
          class="search-bar"
          :placeholder="t('common.search')"
          :debounce="300"
        />
      </SToolbar>
    </template>

    <FlowWorkspace v-if="sourceFormat === 'flow'" :active="active" :music-asset-id="musicAssetQuery(route.query.music)" :initial-file="typeof route.query.file === 'string' ? route.query.file : ''" @play="handlePlayChapter" />
    <template v-else>
      <SPullRefresh @refresh="handleRefresh">
        <MarkdownMusicBinding v-if="musicAssetQuery(route.query.music)" :asset-id="musicAssetQuery(route.query.music)" :active="active" />
        <!-- Draft restore banner -->
        <DraftRestoreBanner
          v-if="chapterEditor.hasDraft.value"
          :message="t('contentEditor.draftFound', { type: t('contentEditor.createChapter') })"
          @restore="chapterEditor.restoreDraft()"
          @discard="chapterEditor.clearDraft()"
        />

        <!-- Chapter list -->
        <div v-if="filteredChapters.length > 0" class="card-list">
          <SSwipeActions v-for="chapter in filteredChapters" :key="chapter.file" class="swipe-card">
            <ChapterCard
              :chapter="chapter"
              @edit="handleEditChapter"
              @play="handlePlayChapter"
            />
            <template #actions="{ close }">
              <button
                type="button"
                class="swipe-delete-btn"
                :aria-label="t('common.delete')"
                @click="close(); handleDeleteChapter(chapter.file)"
              >
                <SIcon :icon="studioIcons.trash" />
              </button>
            </template>
          </SSwipeActions>
        </div>

        <!-- Empty state -->
        <div v-else-if="searchQuery" class="empty-state">
          <p class="empty-state__note">
            {{ t('chapters.emptySearch') }}
          </p>
        </div>
        <div v-else class="empty-state">
          <div class="empty-state__illustration">
            📖
          </div>
          <p class="empty-state__title">
            {{ t('preview.noChapters') }}
          </p>
          <SButton variant="outline" size="sm" @click="chapterEditor.openCreate()">
            <SIcon :icon="studioIcons.add" />
            {{ t('contentEditor.createChapter') }}
          </SButton>
        </div>
      </SPullRefresh>

      <!-- FAB add button -->
      <SFab
        vertical="bottom"
        horizontal="end"
        :aria-label="t('contentEditor.createChapter')"
        @click="chapterEditor.openCreate()"
      >
        <SIcon :icon="studioIcons.add" />
      </SFab>

      <!-- Chapter Editor Modal -->
      <ContentEditorModal
        v-model:active-tab="chapterEditor.activeTab.value"
        :is-open="chapterEditor.isOpen.value"
        :title="chapterEditor.mode.value === 'create' ? t('contentEditor.createChapter') : t('contentEditor.editChapter')"
        :mode="chapterEditor.mode.value"
        :is-saving="isSaving"
        :markdown="chapterEditor.markdown.value"
        :markdown-error="chapterEditor.markdownError.value"
        :monaco-filename="`${chapterEditor.formData.value.filename || 'chapter'}.adv.md`"
        @update:is-open="(v: boolean) => { if (!v) chapterEditor.close() }"
        @update:markdown="chapterEditor.updateMarkdown($event)"
        @sync-to-markdown="chapterEditor.syncToMarkdown()"
        @sync-from-markdown="chapterEditor.updateMarkdown($event)"
        @save="handleSaveChapter"
        @cancel="chapterEditor.close()"
      >
        <template #form>
          <ChapterEditorForm v-model="chapterEditor.formData.value" />
        </template>
      </ContentEditorModal>
    </template>
  </LayoutPage>
</template>

<style scoped>
.search-bar {
  width: 100%;
}

.card-list {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
  padding: var(--adv-space-md);
}

.swipe-card {
  border-radius: var(--adv-radius-lg);
}

.swipe-delete-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  padding: 0 14px;
  border: none;
  border-radius: 0 var(--adv-radius-lg) var(--adv-radius-lg) 0;
  background: var(--adv-danger);
  color: #ffffff;
  font-size: var(--adv-font-icon-sm);
  cursor: pointer;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--adv-space-xl) var(--adv-space-md);
  text-align: center;
  gap: var(--adv-space-sm);
}

.empty-state__illustration {
  font-size: var(--adv-font-display-xl);
  opacity: 0.6;
}

.empty-state__title {
  font-size: var(--adv-font-body);
  color: var(--adv-text-tertiary);
  margin: 0;
}

.empty-state__note {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  margin: 0;
}
</style>
