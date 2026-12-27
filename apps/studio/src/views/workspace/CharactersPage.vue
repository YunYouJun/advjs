<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import { computed, inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import CharacterCard from '../../components/CharacterCard.vue'
import CharacterCardActions from '../../components/CharacterCardActions.vue'
import CharacterEditorForm from '../../components/CharacterEditorForm.vue'
import CharacterLibrary from '../../components/CharacterLibrary.vue'
import DraftRestoreBanner from '../../components/common/DraftRestoreBanner.vue'
import LayoutPage from '../../components/common/LayoutPage.vue'
import ContentEditorModal from '../../components/ContentEditorModal.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SInfiniteScroll from '../../components/ui/SInfiniteScroll.vue'
import SPullRefresh from '../../components/ui/SPullRefresh.vue'
import SSearchbar from '../../components/ui/SSearchbar.vue'
import SToolbar from '../../components/ui/SToolbar.vue'
import { useContentDelete } from '../../composables/useContentDelete'
import { useContentEditor } from '../../composables/useContentEditor'
import { useContentSave } from '../../composables/useContentSave'
import { useIncrementalList } from '../../composables/useIncrementalList'
import { useProjectContent } from '../../composables/useProjectContent'
import { useRecentActivity } from '../../composables/useRecentActivity'
import { showActionSheet } from '../../composables/useStudioOverlay'
import { useCharacterStateStore } from '../../stores/useCharacterStateStore'
import { exportCharactersToCSV, exportRelationshipsToCSV } from '../../utils/csvExport'
import { downloadAsFile } from '../../utils/fs'
import { copyCharacterInfo, shareCharacterAsImage, shareCharacterAsMd } from '../../utils/shareUtils'
import { studioLibraryKey } from '../../utils/studioLibrary'
import { showToast } from '../../utils/toast'
import { voiceWorkflowLocation } from '../../utils/voiceWorkflow'

const { t } = useI18n()
const router = useRouter()
const characterStateStore = useCharacterStateStore()
const library = inject(studioLibraryKey, null)
const libraryOpen = ref(false)

const { characters, reload, getFs } = useProjectContent()
const { isSaving, saveContent } = useContentSave()
const { deleteFile } = useContentDelete()
const { trackAccess } = useRecentActivity()

// --- Search ---
const searchQuery = ref('')
const filteredCharacters = computed<AdvCharacter[]>(() => {
  if (!searchQuery.value)
    return characters.value
  const q = searchQuery.value.toLowerCase()
  return characters.value.filter(c =>
    c.name.toLowerCase().includes(q)
    || c.id.toLowerCase().includes(q)
    || c.tags?.some(tag => tag.toLowerCase().includes(q))
    || c.faction?.toLowerCase().includes(q),
  )
})

const { visibleItems: visibleCharacters, hasMore, loadMore } = useIncrementalList(filteredCharacters, 30)

async function handleRefresh(done: () => void) {
  try {
    await reload()
  }
  finally {
    done()
  }
}

function handleLoadMore(done: () => void) {
  loadMore()
  done()
}

// --- Character editor ---
const characterEditor = useContentEditor<AdvCharacter>('character', () => ({
  id: '',
  name: '',
  tags: [],
  faction: '',
  appearance: '',
  personality: '',
  background: '',
  concept: '',
  speechStyle: '',
  relationships: [],
}), { getFs })

async function handleEditCharacter(character: AdvCharacter) {
  trackAccess({ id: character.id, label: character.name, type: 'character', action: 'edit', avatar: character.avatar })
  if (!getFs()) {
    characterEditor.openEdit(character)
    return
  }
  try {
    await characterEditor.openFile(`adv/characters/${character.id}.character.md`)
  }
  catch (error) {
    await showToast(t('contentEditor.saveFailed', { error: String(error) }), 'danger')
  }
}

function goToChat(character: AdvCharacter) {
  router.push(`/tabs/world/chat/${character.id}`)
}

async function handleShareCharacter(character: AdvCharacter) {
  await showActionSheet({
    header: t('characters.actionShare'),
    buttons: [
      {
        text: t('characters.shareAsImage'),
        handler: async () => {
          await shareCharacterAsImage(character)
          await showToast(t('characters.shareImageSaved'))
        },
      },
      {
        text: t('characters.shareAsMd'),
        handler: () => shareCharacterAsMd(character),
      },
      {
        text: t('characters.shareCopyInfo'),
        handler: async () => {
          const ok = await copyCharacterInfo(character)
          if (ok)
            showToast(t('characters.shareCopied'))
        },
      },
      { text: t('common.cancel'), role: 'cancel' },
    ],
  })
}

// --- Save ---
async function handleSaveCharacter() {
  const errors = characterEditor.validate()
  if (errors.length > 0) {
    await showToast(t('contentEditor.validationError', { errors: errors.join(', ') }), 'warning')
    return false
  }

  const fs = getFs()
  if (!fs) {
    await showToast(t('contentEditor.saveFailed', { error: 'No file system' }), 'danger')
    return false
  }

  const result = await saveContent(fs, 'character', characterEditor.mode.value, characterEditor.formData.value, characterEditor.originalId.value, characterEditor.saveContext())
  if (result.success) {
    const complete = characterEditor.onSaved(result)
    await showToast(t(complete ? 'contentEditor.saveSuccess' : 'contentEditor.savedWithNewerDraft'))
    await reload()
    return complete
  }
  else {
    await showToast(result.conflict ? t('contentEditor.formSourceChanged') : t('contentEditor.saveFailed', { error: result.error }), 'danger')
    return false
  }
}

async function handleDesignVoice() {
  const speakerId = characterEditor.formData.value.id
  if (await handleSaveCharacter())
    await router.push(voiceWorkflowLocation('design', speakerId))
}

// --- Delete ---
async function handleDeleteCharacter(character: AdvCharacter) {
  const filePath = `adv/characters/${character.id}.character.md`
  const deleted = await deleteFile(filePath, t('characters.confirmDelete', { name: character.name }))
  if (deleted) {
    characterEditor.close()
  }
}

async function handleExportCSV() {
  if (characters.value.length === 0) {
    showToast(t('characters.emptySearch'), 'warning')
    return
  }
  await showActionSheet({
    header: t('world.exportTitle'),
    buttons: [
      {
        text: t('characters.exportCharacters'),
        handler: () => {
          const csv = exportCharactersToCSV(characters.value)
          downloadAsFile(csv, 'characters.csv', 'text/csv;charset=utf-8')
        },
      },
      {
        text: t('characters.exportRelationships'),
        handler: () => {
          const csv = exportRelationshipsToCSV(characters.value)
          downloadAsFile(csv, 'relationships.csv', 'text/csv;charset=utf-8')
        },
      },
      { text: t('common.cancel'), role: 'cancel' },
    ],
  })
}
</script>

<template>
  <LayoutPage :title="t('workspace.characters')" show-back-button default-href="/tabs/workspace">
    <template #end>
      <SButton variant="icon" size="sm" :aria-label="t('world.exportTitle')" @click="handleExportCSV">
        <SIcon :icon="studioIcons.download" />
      </SButton>
      <SButton variant="icon" size="sm" :aria-label="t('batchImport.title')" @click="router.push('/tabs/workspace/batch-import')">
        <SIcon :icon="studioIcons.cloudUpload" />
      </SButton>
      <SButton variant="icon" size="sm" :aria-label="t('contentEditor.createCharacter')" @click="characterEditor.openCreate()">
        <SIcon :icon="studioIcons.add" />
      </SButton>
    </template>
    <template #header-extra>
      <SToolbar>
        <SSearchbar
          v-model="searchQuery"
          class="search-bar"
          :placeholder="t('common.search')"
          :debounce="300"
        />
        <template v-if="library" #end>
          <SButton variant="ghost" @click="libraryOpen = true">
            <SIcon icon="library" />
            {{ t('library.title') }}
          </SButton>
        </template>
      </SToolbar>
    </template>

    <SPullRefresh @refresh="handleRefresh">
      <!-- Draft restore banner -->
      <DraftRestoreBanner
        v-if="characterEditor.hasDraft.value"
        :message="t('contentEditor.draftFound', { type: t('contentEditor.createCharacter') })"
        @restore="characterEditor.restoreDraft()"
        @discard="characterEditor.clearDraft()"
      />

      <!-- Character grid -->
      <template v-if="filteredCharacters.length > 0">
        <div class="card-grid">
          <CharacterCard
            v-for="character in visibleCharacters"
            :key="character.id"
            :character="character"
            :location="characterStateStore.getState(character.id).location"
            @click="handleEditCharacter"
          >
            <template #actions>
              <CharacterCardActions
                :character="character"
                @edit="handleEditCharacter"
                @chat="goToChat"
                @share="handleShareCharacter"
                @delete="handleDeleteCharacter"
              />
              <SButton size="lg" variant="outline" @click.stop="router.push(voiceWorkflowLocation('design', character.id))">
                {{ t('voiceWorkflow.designCharacter') }}
              </SButton>
            </template>
          </CharacterCard>
        </div>

        <SInfiniteScroll :disabled="!hasMore" @load="handleLoadMore" />
      </template>

      <!-- Empty state -->
      <div v-else-if="searchQuery" class="empty-state">
        <p class="empty-state__note">
          {{ t('characters.emptySearch') }}
        </p>
      </div>
      <div v-else class="empty-state">
        <div class="empty-state__illustration">
          👤
        </div>
        <p class="empty-state__title">
          {{ t('workspace.noCharacters') }}
        </p>
        <SButton variant="outline" size="sm" @click="characterEditor.openCreate()">
          <SIcon :icon="studioIcons.add" />
          {{ t('contentEditor.createCharacter') }}
        </SButton>
      </div>
    </SPullRefresh>

    <CharacterLibrary
      v-if="library && libraryOpen"
      :library="library"
      :characters="characters"
      :has-draft="characterEditor.hasDraft.value"
      @close="libraryOpen = false"
    />

    <!-- Character Editor Modal -->
    <ContentEditorModal
      v-model:active-tab="characterEditor.activeTab.value"
      :is-open="characterEditor.isOpen.value"
      :title="characterEditor.mode.value === 'create' ? t('contentEditor.createCharacter') : t('contentEditor.editCharacter')"
      :mode="characterEditor.mode.value"
      :is-saving="isSaving"
      :markdown="characterEditor.markdown.value"
      :markdown-error="characterEditor.markdownError.value"
      :monaco-filename="`${characterEditor.formData.value.id || 'character'}.character.md`"
      @update:is-open="(v: boolean) => { if (!v) characterEditor.close() }"
      @update:markdown="characterEditor.updateMarkdown($event)"
      @sync-to-markdown="characterEditor.syncToMarkdown()"
      @sync-from-markdown="characterEditor.updateMarkdown($event)"
      @save="handleSaveCharacter"
      @cancel="characterEditor.close()"
    >
      <template #form>
        <CharacterEditorForm v-model="characterEditor.formData.value" :characters="characters" :voice-design-busy="isSaving" @voice-design="handleDesignVoice" />
      </template>
      <template #header-actions>
        <SButton
          v-if="characterEditor.mode.value === 'edit'"
          variant="ghost"
          size="sm"
          class="delete-action-btn"
          :aria-label="t('common.delete')"
          @click="handleDeleteCharacter(characterEditor.formData.value)"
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
  gap: var(--adv-space-sm, 10px);
  padding: var(--adv-space-md, 16px);
  box-sizing: border-box;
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
