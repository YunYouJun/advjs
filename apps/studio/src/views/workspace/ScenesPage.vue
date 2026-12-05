<script setup lang="ts">
import type { SceneFormData } from '@advjs/parser'
import type { SceneInfo } from '../../composables/useProjectContent'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import DraftRestoreBanner from '../../components/common/DraftRestoreBanner.vue'
import LayoutPage from '../../components/common/LayoutPage.vue'
import ContentEditorModal from '../../components/ContentEditorModal.vue'
import SceneCard from '../../components/SceneCard.vue'
import SceneEditorForm from '../../components/SceneEditorForm.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SFab from '../../components/ui/SFab.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SInfiniteScroll from '../../components/ui/SInfiniteScroll.vue'
import SPullRefresh from '../../components/ui/SPullRefresh.vue'
import SSearchbar from '../../components/ui/SSearchbar.vue'
import SSwipeActions from '../../components/ui/SSwipeActions.vue'
import SToolbar from '../../components/ui/SToolbar.vue'
import { useContentDelete } from '../../composables/useContentDelete'
import { useContentEditor } from '../../composables/useContentEditor'
import { useContentSave } from '../../composables/useContentSave'
import { useIncrementalList } from '../../composables/useIncrementalList'
import { useManagedAssetStorage } from '../../composables/useManagedAssetStorage'
import { useProjectContent } from '../../composables/useProjectContent'
import { useRecentActivity } from '../../composables/useRecentActivity'
import { showToast } from '../../utils/toast'

const { t } = useI18n()
const { scenes, reload, getFs } = useProjectContent()
const { isSaving, saveContent } = useContentSave()
const { deleteFile } = useContentDelete()
const { trackAccess } = useRecentActivity()
const managedAssets = useManagedAssetStorage()

// --- Search ---
const searchQuery = ref('')
const filteredScenes = computed<SceneInfo[]>(() => {
  if (!searchQuery.value)
    return scenes.value
  const q = searchQuery.value.toLowerCase()
  return scenes.value.filter(s =>
    s.name.toLowerCase().includes(q)
    || s.description?.toLowerCase().includes(q)
    || s.tags?.some(tag => tag.toLowerCase().includes(q)),
  )
})

const { visibleItems: visibleScenes, hasMore: hasMoreScenes, loadMore: loadMoreScenes } = useIncrementalList(filteredScenes, 30)

async function handleRefresh(done: () => void) {
  try {
    await reload()
  }
  finally {
    done()
  }
}

function handleLoadMore(done: () => void) {
  loadMoreScenes()
  done()
}

// --- Scene editor ---
const sceneEditor = useContentEditor<SceneFormData>('scene', () => ({
  id: '',
  name: '',
  description: '',
  imagePrompt: '',
  type: 'image' as const,
  tags: [],
}), { getFs })

async function handleEditScene(scene: SceneInfo) {
  trackAccess({ id: scene.file, label: scene.name, type: 'scene', action: 'edit' })
  if (!getFs()) {
    const data: SceneFormData = { id: scene.id || scene.name, name: scene.name, assetId: scene.assetId, src: scene.src, description: scene.description, imagePrompt: scene.imagePrompt, type: scene.type || 'image', tags: scene.tags, linkedLocation: scene.linkedLocation }
    sceneEditor.openEdit(data)
    return
  }
  try {
    await sceneEditor.openFile(scene.file)
  }
  catch (error) {
    await showToast(t('contentEditor.saveFailed', { error: String(error) }), 'danger')
  }
}

// --- Save ---
async function handleSaveScene() {
  const errors = sceneEditor.validate()
  if (errors.length > 0) {
    await showToast(t('contentEditor.validationError', { errors: errors.join(', ') }), 'warning')
    return
  }

  const fs = getFs()
  if (!fs) {
    await showToast(t('contentEditor.saveFailed', { error: 'No file system' }), 'danger')
    return
  }

  const result = await saveContent(fs, 'scene', sceneEditor.mode.value, sceneEditor.formData.value, sceneEditor.originalId.value, sceneEditor.saveContext())
  if (result.success) {
    const complete = sceneEditor.onSaved(result)
    await showToast(t(complete ? 'contentEditor.saveSuccess' : 'contentEditor.savedWithNewerDraft'))
    await reload()
  }
  else {
    await showToast(result.conflict ? t('contentEditor.formSourceChanged') : t('contentEditor.saveFailed', { error: result.error }), 'danger')
  }
}

// --- Delete ---
async function handleDeleteScene(scene: SceneFormData) {
  const filePath = `adv/scenes/${scene.id}.md`
  const deleted = await deleteFile(filePath, t('scenes.confirmDelete', { name: scene.name || scene.id }))
  if (deleted) {
    sceneEditor.close()
  }
}

async function handlePublishScene(scene: SceneInfo) {
  if (!scene.assetId)
    return
  try {
    await managedAssets.publish(scene.assetId)
    await showToast(t('assetStorage.publishSuccess'))
  }
  catch (error) {
    await showToast(t('assetStorage.publishFailed', { error: error instanceof Error ? error.message : String(error) }), 'danger')
  }
}
</script>

<template>
  <LayoutPage :title="t('workspace.scenes')" show-back-button default-href="/tabs/workspace">
    <template #header-extra>
      <SToolbar>
        <SSearchbar
          v-model="searchQuery"
          class="search-bar"
          :placeholder="t('common.search')"
          :debounce="300"
        />
      </SToolbar>
    </template>

    <SPullRefresh @refresh="handleRefresh">
      <!-- Draft restore banner -->
      <DraftRestoreBanner
        v-if="sceneEditor.hasDraft.value"
        :message="t('contentEditor.draftFound', { type: t('contentEditor.createScene') })"
        @restore="sceneEditor.restoreDraft()"
        @discard="sceneEditor.clearDraft()"
      />

      <!-- Scene grid -->
      <template v-if="filteredScenes.length > 0">
        <div class="card-grid">
          <SSwipeActions v-for="scene in visibleScenes" :key="scene.file" class="swipe-card">
            <SceneCard
              :scene="scene"
              :is-publishing="managedAssets.isPublishing(scene.assetId)"
              @click="handleEditScene(scene)"
              @publish="handlePublishScene"
            />
            <template #actions="{ close }">
              <button
                type="button"
                class="swipe-delete-btn"
                :aria-label="t('common.delete')"
                @click="close(); handleDeleteScene({ id: scene.id || scene.name, name: scene.name, description: scene.description, imagePrompt: scene.imagePrompt, type: scene.type || 'image', tags: scene.tags })"
              >
                <SIcon :icon="studioIcons.trash" />
              </button>
            </template>
          </SSwipeActions>
        </div>

        <SInfiniteScroll :disabled="!hasMoreScenes" @load="handleLoadMore" />
      </template>

      <!-- Empty state -->
      <div v-else-if="searchQuery" class="empty-state">
        <p class="empty-state__note">
          {{ t('scenes.emptySearch') }}
        </p>
      </div>
      <div v-else class="empty-state">
        <div class="empty-state__illustration">
          🎬
        </div>
        <p class="empty-state__title">
          {{ t('workspace.noScenes') }}
        </p>
        <SButton variant="outline" size="sm" @click="sceneEditor.openCreate()">
          <SIcon :icon="studioIcons.add" />
          {{ t('contentEditor.createScene') }}
        </SButton>
      </div>
    </SPullRefresh>

    <!-- FAB add button -->
    <SFab
      vertical="bottom"
      horizontal="end"
      :aria-label="t('contentEditor.createScene')"
      @click="sceneEditor.openCreate()"
    >
      <SIcon :icon="studioIcons.add" />
    </SFab>

    <!-- Scene Editor Modal -->
    <ContentEditorModal
      v-model:active-tab="sceneEditor.activeTab.value"
      :is-open="sceneEditor.isOpen.value"
      :title="sceneEditor.mode.value === 'create' ? t('contentEditor.createScene') : t('contentEditor.editScene')"
      :mode="sceneEditor.mode.value"
      :is-saving="isSaving"
      :markdown="sceneEditor.markdown.value"
      :markdown-error="sceneEditor.markdownError.value"
      :monaco-filename="`${sceneEditor.formData.value.id || 'scene'}.md`"
      @update:is-open="(v: boolean) => { if (!v) sceneEditor.close() }"
      @update:markdown="sceneEditor.updateMarkdown($event)"
      @sync-to-markdown="sceneEditor.syncToMarkdown()"
      @sync-from-markdown="sceneEditor.updateMarkdown($event)"
      @save="handleSaveScene"
      @cancel="sceneEditor.close()"
    >
      <template #form>
        <SceneEditorForm v-model="sceneEditor.formData.value" />
      </template>
      <template #header-actions>
        <SButton
          v-if="sceneEditor.mode.value === 'edit'"
          variant="ghost"
          size="sm"
          class="delete-action-btn"
          :aria-label="t('common.delete')"
          @click="handleDeleteScene(sceneEditor.formData.value)"
        >
          <SIcon :icon="studioIcons.trash" />
        </SButton>
      </template>
    </ContentEditorModal>
  </LayoutPage>
</template>

<style scoped>
.search-bar {
  width: 100%;
}

.delete-action-btn {
  color: var(--adv-danger);
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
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
  min-width: 40px;
  padding: 0 10px;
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

@media (max-width: 767px) {
  .card-grid {
    grid-template-columns: 1fr;
  }
}
</style>
