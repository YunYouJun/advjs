<script setup lang="ts">
import type { LocationFormData } from '@advjs/parser'
import type { LocationInfo } from '../../composables/useProjectContent'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import DraftRestoreBanner from '../../components/common/DraftRestoreBanner.vue'
import LayoutPage from '../../components/common/LayoutPage.vue'
import ContentEditorModal from '../../components/ContentEditorModal.vue'
import LocationCard from '../../components/LocationCard.vue'
import LocationEditorForm from '../../components/LocationEditorForm.vue'
import LocationGraph from '../../components/LocationGraph.vue'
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
import { useProjectContent } from '../../composables/useProjectContent'
import { useRecentActivity } from '../../composables/useRecentActivity'
import { showToast } from '../../utils/toast'

const { t } = useI18n()
const router = useRouter()

const { locations, scenes, characters, reload, getFs } = useProjectContent()
const { isSaving, saveContent } = useContentSave()
const { deleteFile } = useContentDelete()
const { trackAccess } = useRecentActivity()

// --- Graph toggle ---
const showGraph = ref(false)

// --- Search ---
const searchQuery = ref('')
const filteredLocations = computed<LocationInfo[]>(() => {
  if (!searchQuery.value)
    return locations.value
  const q = searchQuery.value.toLowerCase()
  return locations.value.filter(l =>
    l.name.toLowerCase().includes(q)
    || l.description?.toLowerCase().includes(q)
    || l.tags?.some(tag => tag.toLowerCase().includes(q)),
  )
})

const { visibleItems: visibleLocations, hasMore: hasMoreLocations, loadMore: loadMoreLocations } = useIncrementalList(filteredLocations, 30)

async function handleRefresh(done: () => void) {
  try {
    await reload()
  }
  finally {
    done()
  }
}

function handleLoadMore(done: () => void) {
  loadMoreLocations()
  done()
}

// --- Location editor ---
const locationEditor = useContentEditor<LocationFormData>('location', () => ({
  id: '',
  name: '',
  type: 'other' as const,
  description: '',
  tags: [],
  linkedScenes: [],
  linkedCharacters: [],
}), { getFs })

function handleViewLocation(location: LocationInfo) {
  trackAccess({ id: location.file, label: location.name, type: 'location', action: 'view' })
  router.push(`/tabs/workspace/locations/${encodeURIComponent(location.id || location.name)}`)
}

// --- Save ---
async function handleSaveLocation() {
  const errors = locationEditor.validate()
  if (errors.length > 0) {
    await showToast(t('contentEditor.validationError', { errors: errors.join(', ') }), 'warning')
    return
  }

  const fs = getFs()
  if (!fs) {
    await showToast(t('contentEditor.saveFailed', { error: 'No file system' }), 'danger')
    return
  }

  const result = await saveContent(fs, 'location', locationEditor.mode.value, locationEditor.formData.value, locationEditor.originalId.value, locationEditor.saveContext())
  if (result.success) {
    const complete = locationEditor.onSaved(result)
    await showToast(t(complete ? 'contentEditor.saveSuccess' : 'contentEditor.savedWithNewerDraft'))
    await reload()
  }
  else {
    await showToast(result.conflict ? t('contentEditor.formSourceChanged') : t('contentEditor.saveFailed', { error: result.error }), 'danger')
  }
}

// --- Delete ---
async function handleDeleteLocation(location: LocationFormData) {
  const filePath = `adv/locations/${location.id}.md`
  const deleted = await deleteFile(filePath, t('locations.confirmDelete', { name: location.name || location.id }))
  if (deleted) {
    locationEditor.close()
  }
}
</script>

<template>
  <LayoutPage :title="t('locations.title')" show-back-button default-href="/tabs/workspace">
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
        v-if="locationEditor.hasDraft.value"
        :message="t('contentEditor.draftFound', { type: t('locations.createLocation') })"
        @restore="locationEditor.restoreDraft()"
        @discard="locationEditor.clearDraft()"
      />

      <!-- Location graph toggle -->
      <div v-if="locations.length >= 2" class="graph-toggle">
        <SButton
          variant="ghost"
          size="sm"
          @click="showGraph = !showGraph"
        >
          {{ showGraph ? '📋' : '📊' }}
          {{ showGraph ? t('locations.title') : t('locations.locationGraph') }}
        </SButton>
      </div>

      <!-- Location graph (collapsible) -->
      <Transition name="fade">
        <LocationGraph
          v-if="showGraph && locations.length >= 2"
          :locations="locations"
          :scenes="scenes"
          :characters="characters"
          @select-location="(id: string) => router.push(`/tabs/workspace/locations/${encodeURIComponent(id)}`)"
        />
      </Transition>

      <!-- Location grid -->
      <template v-if="filteredLocations.length > 0">
        <div class="card-grid">
          <SSwipeActions v-for="location in visibleLocations" :key="location.file" class="swipe-card">
            <LocationCard
              :location="location"
              @click="handleViewLocation(location)"
            />
            <template #actions="{ close }">
              <button
                type="button"
                class="swipe-delete-btn"
                :aria-label="t('common.delete')"
                @click="close(); handleDeleteLocation({ id: location.id || location.name, name: location.name, type: location.type || 'other', description: location.description, tags: location.tags, linkedScenes: location.linkedScenes, linkedCharacters: location.linkedCharacters })"
              >
                <SIcon :icon="studioIcons.trash" />
              </button>
            </template>
          </SSwipeActions>
        </div>

        <SInfiniteScroll :disabled="!hasMoreLocations" @load="handleLoadMore" />
      </template>

      <!-- Empty state -->
      <div v-else-if="searchQuery" class="empty-state">
        <p class="empty-state__note">
          {{ t('locations.emptySearch') }}
        </p>
      </div>
      <div v-else class="empty-state">
        <div class="empty-state__illustration">
          📍
        </div>
        <p class="empty-state__title">
          {{ t('workspace.noLocations') }}
        </p>
        <SButton variant="outline" size="sm" @click="locationEditor.openCreate()">
          <SIcon :icon="studioIcons.add" />
          {{ t('locations.createLocation') }}
        </SButton>
      </div>
    </SPullRefresh>

    <!-- FAB add button -->
    <SFab
      vertical="bottom"
      horizontal="end"
      :aria-label="t('locations.createLocation')"
      @click="locationEditor.openCreate()"
    >
      <SIcon :icon="studioIcons.add" />
    </SFab>

    <!-- Location Editor Modal -->
    <ContentEditorModal
      v-model:active-tab="locationEditor.activeTab.value"
      :is-open="locationEditor.isOpen.value"
      :title="locationEditor.mode.value === 'create' ? t('locations.createLocation') : t('locations.editLocation')"
      :mode="locationEditor.mode.value"
      :is-saving="isSaving"
      :markdown="locationEditor.markdown.value"
      :markdown-error="locationEditor.markdownError.value"
      :monaco-filename="`${locationEditor.formData.value.id || 'location'}.md`"
      @update:is-open="(v: boolean) => { if (!v) locationEditor.close() }"
      @update:markdown="locationEditor.updateMarkdown($event)"
      @sync-to-markdown="locationEditor.syncToMarkdown()"
      @sync-from-markdown="locationEditor.updateMarkdown($event)"
      @save="handleSaveLocation"
      @cancel="locationEditor.close()"
    >
      <template #form>
        <LocationEditorForm v-model="locationEditor.formData.value" />
      </template>
      <template #header-actions>
        <SButton
          v-if="locationEditor.mode.value === 'edit'"
          variant="ghost"
          size="sm"
          class="delete-action-btn"
          :aria-label="t('common.delete')"
          @click="handleDeleteLocation(locationEditor.formData.value)"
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

.graph-toggle {
  padding: var(--adv-space-sm) var(--adv-space-md) 0;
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
