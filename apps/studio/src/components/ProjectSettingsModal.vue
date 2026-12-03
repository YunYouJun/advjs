<script setup lang="ts">
import {
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
} from 'reka-ui'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useProjectCover } from '../composables/useProjectCover'
import { showAlert, showToast } from '../composables/useStudioOverlay'
import { useStudioStore } from '../stores/useStudioStore'
import {
  SButton,
  SContent,
  SHeader,
  SModal,
  SToolbar,
} from './ui'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const { t } = useI18n()
const router = useRouter()
const studioStore = useStudioStore()

const activeTab = ref('general')

const editName = ref('')
const editUrl = ref('')
const editCosPrefix = ref('')
const editDescription = ref('')
const coverFileInput = ref<HTMLInputElement | null>(null)
const { currentCover, uploadCover, removeCover } = useProjectCover(() => props.open)
const isUpdatingCover = ref(false)

const project = computed(() => studioStore.currentProject)

const sourceLabel = computed(() => {
  const s = project.value?.source
  if (s === 'url')
    return t('projects.sourceUrl')
  if (s === 'cos')
    return t('projects.sourceCos')
  return t('projects.sourceLocal')
})

const showUrlField = computed(() =>
  project.value?.source === 'url' || !!project.value?.url,
)

const showCosField = computed(() =>
  project.value?.source === 'cos' || !!project.value?.cosPrefix,
)

watch(() => props.open, (isOpen) => {
  if (isOpen && project.value) {
    editName.value = project.value.name
    editUrl.value = project.value.url || ''
    editCosPrefix.value = project.value.cosPrefix || ''
    editDescription.value = project.value.description || ''
    activeTab.value = 'general'
  }
})

const hasChanges = computed(() => {
  if (!project.value)
    return false
  return (
    editName.value.trim() !== project.value.name
    || (editUrl.value.trim() || '') !== (project.value.url || '')
    || (editCosPrefix.value.trim() || '') !== (project.value.cosPrefix || '')
    || (editDescription.value.trim() || '') !== (project.value.description || '')
  )
})

const canSave = computed(() => !!editName.value.trim() && hasChanges.value)

async function copyProjectId() {
  if (!project.value?.projectId)
    return
  await navigator.clipboard.writeText(project.value.projectId)
  showToast({
    message: t('projectSettings.projectIdCopied'),
    duration: 1200,
    position: 'top',
    color: 'medium',
  })
}

async function handleSave() {
  if (!project.value || !editName.value.trim())
    return

  studioStore.updateProject(project.value.projectId, {
    name: editName.value.trim(),
    url: editUrl.value.trim() || undefined,
    cosPrefix: editCosPrefix.value.trim() || undefined,
    description: editDescription.value.trim() || undefined,
  })

  showToast({
    message: t('projectSettings.saved'),
    duration: 1500,
    position: 'top',
    color: 'success',
  })
  emit('close')
}

async function updateCover(action: () => Promise<void>) {
  if (isUpdatingCover.value)
    return
  isUpdatingCover.value = true
  try {
    await action()
  }
  catch {
    showToast({ message: t('common.error'), duration: 2500, color: 'danger' })
  }
  finally {
    isUpdatingCover.value = false
  }
}

function handleCoverUpload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file)
    void updateCover(() => uploadCover(file))
}

function handleCoverRemove() {
  void updateCover(removeCover)
}

function handleOpenSharePage() {
  if (!project.value)
    return
  emit('close')
  router.push(`/share/${encodeURIComponent(project.value.projectId)}`)
}

async function handleDelete() {
  if (!project.value)
    return

  const projectToRemove = project.value
  await showAlert({
    header: t('projectSettings.deleteTitle'),
    message: t('projectSettings.deleteMessage', { name: projectToRemove.name }),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.delete'),
        role: 'destructive',
        handler: async () => {
          const idx = studioStore.projects.findIndex(p => p.projectId === projectToRemove.projectId)
          if (idx !== -1)
            studioStore.removeProject(idx)
          await studioStore.switchProject(null)
          emit('close')
          router.push('/')
        },
      },
    ],
  })
}
</script>

<template>
  <SModal
    :open="open"
    size="sheet"
    :title="t('projectSettings.title')"
    @update:open="val => !val && emit('close')"
  >
    <SHeader>
      <SToolbar :title="t('projectSettings.title')">
        <template #start>
          <SButton variant="icon" size="sm" :aria-label="t('common.close')" @click="emit('close')">
            <div class="i-carbon-close" />
          </SButton>
        </template>
        <template #end>
          <SButton
            variant="primary"
            size="sm"
            :disabled="!canSave"
            @click="handleSave"
          >
            {{ t('projectSettings.save') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent class="settings-content">
      <TabsRoot v-model="activeTab" class="tabs-root">
        <TabsList class="tabs-list">
          <TabsTrigger value="general" class="tabs-trigger">
            <div class="i-carbon-settings tabs-trigger-icon" />
            <span>{{ t('projectSettings.segGeneral') }}</span>
          </TabsTrigger>
          <TabsTrigger value="sync" class="tabs-trigger">
            <div class="i-carbon-cloud tabs-trigger-icon" />
            <span>{{ t('projectSettings.segSync') }}</span>
          </TabsTrigger>
          <TabsTrigger value="info" class="tabs-trigger">
            <div class="i-carbon-information tabs-trigger-icon" />
            <span>{{ t('projectSettings.segInfo') }}</span>
          </TabsTrigger>
        </TabsList>

        <!-- ── General ── -->
        <TabsContent value="general" class="tabs-panel">
          <section class="card">
            <h3 class="card-title">
              {{ t('projectSettings.general') }}
            </h3>

            <div class="field field--clickable" role="button" tabindex="0" @click="copyProjectId" @keydown.enter="copyProjectId">
              <label class="field-label">{{ t('projectSettings.projectId') }}</label>
              <div class="field-row">
                <span class="field-value field-value--mono field-value--muted">{{ project?.projectId }}</span>
                <div class="i-carbon-copy field-action-icon" />
              </div>
            </div>

            <div class="field">
              <label class="field-label" for="ps-name">{{ t('projectSettings.name') }}</label>
              <input
                id="ps-name"
                v-model="editName"
                class="field-input"
                type="text"
                :placeholder="t('projects.projectNamePlaceholder')"
              >
            </div>

            <div class="field field--last">
              <label class="field-label">{{ t('projectSettings.source') }}</label>
              <span class="field-value field-value--muted">{{ sourceLabel }}</span>
            </div>
          </section>

          <!-- Description -->
          <section class="card">
            <h3 class="card-title">
              {{ t('projectSettings.description') || 'Description' }}
            </h3>
            <div class="field field--last">
              <textarea
                v-model="editDescription"
                class="field-input field-textarea"
                rows="3"
                :placeholder="t('projectSettings.descriptionPlaceholder') || 'Short description for project cards...'"
              />
            </div>
          </section>

          <!-- Cover Image -->
          <section class="card">
            <h3 class="card-title">
              {{ t('projectSettings.cover') }}
            </h3>
            <div v-if="currentCover" class="cover-preview">
              <img :src="currentCover" :alt="t('projectSettings.cover')" class="cover-preview__img">
              <button type="button" class="cover-preview__remove" :disabled="isUpdatingCover" @click="handleCoverRemove">
                <div class="i-carbon-close" />
              </button>
            </div>
            <div class="field">
              <button type="button" class="btn-upload" :disabled="isUpdatingCover" @click="coverFileInput?.click()">
                <div class="i-carbon-image" />
                {{ t('projectSettings.coverUpload') }}
              </button>
              <input
                ref="coverFileInput"
                type="file"
                accept="image/*"
                style="display: none"
                @change="handleCoverUpload"
              >
            </div>
          </section>
        </TabsContent>

        <!-- ── Sync ── -->
        <TabsContent value="sync" class="tabs-panel">
          <section class="card">
            <h3 class="card-title">
              {{ t('projectSettings.connectionSettings') }}
            </h3>

            <div v-if="showUrlField" class="field">
              <label class="field-label" for="ps-url">{{ t('projectSettings.url') }}</label>
              <input
                id="ps-url"
                v-model="editUrl"
                class="field-input"
                type="url"
                placeholder="https://..."
              >
            </div>

            <div v-if="showCosField" class="field">
              <label class="field-label" for="ps-cos">{{ t('projectSettings.cosPrefix') }}</label>
              <input
                id="ps-cos"
                v-model="editCosPrefix"
                class="field-input"
                type="text"
                placeholder="my-project/"
              >
            </div>

            <p v-if="!showUrlField && !showCosField" class="empty-state">
              {{ t('projectSettings.noSyncConfig') }}
            </p>
          </section>

          <p class="hint">
            {{ t('projectSettings.syncHint') }}
          </p>
        </TabsContent>

        <!-- ── Info / Danger ── -->
        <TabsContent value="info" class="tabs-panel">
          <section class="card">
            <h3 class="card-title">
              {{ t('projectSettings.info') }}
            </h3>

            <div class="field">
              <label class="field-label">{{ t('projectSettings.source') }}</label>
              <span class="field-value field-value--muted">{{ sourceLabel }}</span>
            </div>

            <div class="field field--clickable field--last" role="button" tabindex="0" @click="copyProjectId" @keydown.enter="copyProjectId">
              <label class="field-label">{{ t('projectSettings.projectId') }}</label>
              <div class="field-row">
                <span class="field-value field-value--mono field-value--muted">{{ project?.projectId }}</span>
                <div class="i-carbon-copy field-action-icon" />
              </div>
            </div>
          </section>

          <section v-if="project" class="card">
            <h3 class="card-title">
              {{ t('projectSettings.share') }}
            </h3>
            <button type="button" class="btn-upload" @click="handleOpenSharePage">
              <div class="i-carbon-share" />
              {{ t('projectSettings.openSharePage') }}
            </button>
            <p class="hint hint--inline">
              {{ t('projectSettings.shareHint') }}
            </p>
          </section>

          <section class="card card--danger">
            <h3 class="card-title card-title--danger">
              {{ t('projectSettings.dangerZone') }}
            </h3>

            <button type="button" class="btn-danger" @click="handleDelete">
              <div class="i-carbon-trash-can" />
              {{ t('projectSettings.removeProject') }}
            </button>

            <p class="hint hint--inline">
              {{ t('projectSettings.removeHint') }}
            </p>
          </section>
        </TabsContent>
      </TabsRoot>
    </SContent>
  </SModal>
</template>

<style scoped>
/* ── Content ── */
.settings-content {
  background: var(--adv-surface-page);
}

/* ── Tabs ── */
.tabs-root {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.tabs-list {
  display: flex;
  gap: 2px;
  padding: 0 16px;
  background: var(--adv-surface-card);
  border-bottom: 1px solid var(--adv-border-subtle);
}

.tabs-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border: none;
  background: none;
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  color: var(--adv-text-tertiary);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition:
    color 0.15s,
    border-color 0.15s;
  white-space: nowrap;
}

.tabs-trigger:hover {
  color: var(--adv-text-primary);
}

.tabs-trigger[data-state='active'] {
  color: var(--adv-primary);
  border-bottom-color: var(--adv-primary);
}

.tabs-trigger-icon {
  font-size: var(--adv-font-body);
}

/* ── Panel ── */
.tabs-panel {
  padding: 20px 16px 40px;
}

/* ── Card ── */
.card {
  background: var(--adv-surface-card);
  border-radius: var(--adv-radius-md);
  padding: 16px;
  margin-bottom: 16px;
}

.card--danger {
  background: rgba(235, 68, 90, 0.03);
  border: 1px solid rgba(235, 68, 90, 0.15);
}

.card-title {
  font-size: var(--adv-font-caption);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--adv-text-tertiary);
  margin: 0 0 16px;
}

.card-title--danger {
  color: var(--adv-danger);
}

/* ── Field ── */
.field {
  margin-bottom: 18px;
}

.field--last {
  margin-bottom: 0;
}

.field--clickable {
  cursor: pointer;
  border-radius: var(--adv-radius-sm);
  margin: 0 -8px 18px;
  padding: 8px;
  transition: background 0.15s;
}

.field--clickable:hover {
  background: var(--adv-surface-elevated);
}

.field--clickable.field--last {
  margin-bottom: -8px;
}

.field-label {
  display: block;
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  color: var(--adv-text-tertiary);
  margin-bottom: 6px;
  line-height: 1;
}

.field-input {
  display: block;
  width: 100%;
  padding: 10px 12px;
  border-radius: var(--adv-radius-sm);
  border: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-card);
  font-size: var(--adv-font-body);
  line-height: 1.4;
  color: var(--adv-text-primary);
  outline: none;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
  box-sizing: border-box;
}

.field-input:focus {
  border-color: var(--adv-primary);
  box-shadow: 0 0 0 3px rgba(var(--adv-primary-rgb), 0.12);
}

.field-input::placeholder {
  color: var(--adv-text-tertiary);
}

.field-value {
  font-size: var(--adv-font-body);
  color: var(--adv-text-primary);
  line-height: 1.5;
}

.field-value--muted {
  color: var(--adv-text-tertiary);
}

.field-value--mono {
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, monospace;
  font-size: var(--adv-font-body-sm);
  word-break: break-all;
}

.field-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.field-action-icon {
  flex-shrink: 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  margin-top: 2px;
  margin-left: auto;
}

/* ── Danger button ── */
.btn-danger {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 10px 16px;
  border-radius: var(--adv-radius-sm);
  border: 1px solid var(--adv-danger);
  background: transparent;
  color: var(--adv-danger);
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s;
  box-sizing: border-box;
}

.btn-danger:hover {
  background: rgba(235, 68, 90, 0.06);
}

/* ── Hints ── */
.hint {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  line-height: 1.6;
  margin: 0;
  padding: 0 4px;
}

.hint--inline {
  margin-top: 12px;
}

.empty-state {
  text-align: center;
  color: var(--adv-text-tertiary);
  font-size: var(--adv-font-body-sm);
  padding: 16px 0 0;
  margin: 0;
}

/* ── Textarea ── */
.field-textarea {
  resize: vertical;
  min-height: 60px;
  font-family: inherit;
  line-height: 1.5;
}

/* ── Cover Preview ── */
.cover-preview {
  position: relative;
  margin-bottom: 12px;
  border-radius: var(--adv-radius-md);
  overflow: hidden;
  max-height: 180px;
}

.cover-preview__img {
  width: 100%;
  height: auto;
  max-height: 180px;
  object-fit: cover;
  display: block;
  border-radius: var(--adv-radius-md);
}

.cover-preview__remove {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background: rgba(0, 0, 0, 0.5);
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: var(--adv-font-body-sm);
  transition: background 0.15s;
}

.cover-preview__remove:hover {
  background: rgba(235, 68, 90, 0.8);
}

/* ── Upload Button ── */
.btn-upload {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 10px 16px;
  border-radius: var(--adv-radius-sm);
  border: 1px dashed var(--adv-border-subtle);
  background: transparent;
  color: var(--adv-primary);
  font-size: var(--adv-font-body-sm);
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
  box-sizing: border-box;
}

.btn-upload:hover {
  background: rgba(var(--adv-primary-rgb), 0.05);
  border-color: var(--adv-primary);
}

/* ── AI Cover Generate ── */
.ai-cover-prompt {
  margin-bottom: 8px;
}

.btn-ai-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 10px 16px;
  border-radius: var(--adv-radius-sm);
  border: none;
  background: var(--adv-gradient-primary);
  color: #fff;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
  transition:
    opacity 0.15s,
    transform 0.15s;
  box-sizing: border-box;
}

.btn-ai-cover:hover:not(:disabled) {
  opacity: 0.92;
}

.btn-ai-cover:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-ai-cover:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-ai-cover__spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
