<script setup lang="ts">
import type { StudioGameSettings } from '../utils/projectRuntimeFiles'
import { createMarkdownOffsetMapper, normalizeMarkdownSource } from '@advjs/parser'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import LayoutPage from '../components/common/LayoutPage.vue'
import RuntimeAuthoringPanel from '../components/RuntimeAuthoringPanel.vue'
import { studioIcons } from '../components/ui/icons'
import SBackButton from '../components/ui/SBackButton.vue'
import SButton from '../components/ui/SButton.vue'
import SIcon from '../components/ui/SIcon.vue'
import { useCloudSync } from '../composables/useCloudSync'
import { useProjectContent } from '../composables/useProjectContent'
import { useProjectDescription } from '../composables/useProjectDescription'
import { showToast } from '../composables/useStudioOverlay'
import { useTextDocument } from '../composables/useTextDocument'
import { useUndoHistory } from '../composables/useUndoHistory'
import { useSettingsStore } from '../stores/useSettingsStore'
import { useStudioStore } from '../stores/useStudioStore'
import { downloadFromCloud } from '../utils/cloudSync'
import { downloadAsFile } from '../utils/fs'
import { isStudioContentConflict } from '../utils/projectContentMutation'
import { loadStudioGameSettings } from '../utils/projectRuntimeFiles'

const BLOCK_LEVEL_RE = /^(?:## |[-*] |> |---|【)/

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const studioStore = useStudioStore()
const settingsStore = useSettingsStore()
const projectContent = useProjectContent()
const { glossaryMd } = useProjectDescription()
const textDocument = useTextDocument(projectContent.getFs, () => studioStore.currentProject?.projectId)
const content = ref('')
const isSaving = ref(false)
const initialContent = ref('')
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const runtimeSettings = ref<StudioGameSettings>({})
const mobileAuthoringView = ref<'editor' | 'preview'>('editor')

const { undo, redo, canUndo, canRedo } = useUndoHistory(content)

function handleKeydown(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key === 'z' && !e.shiftKey) {
    e.preventDefault()
    if (canUndo.value)
      undo()
  }
  else if (mod && e.key === 'z' && e.shiftKey) {
    e.preventDefault()
    if (canRedo.value)
      redo()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

/** Insert text at cursor position in textarea */
async function insertAtCursor(text: string) {
  const el = textareaRef.value
  if (!el)
    return
  const start = el.selectionStart
  const end = el.selectionEnd
  // The DOM indexes its LF value, even before the first edit of a CRLF file.
  const before = el.value.slice(0, start)
  const after = el.value.slice(end)

  // If inserting at start of line or empty, just insert
  // For block-level items (heading, list, quote, hr, scene), ensure we're at start of line
  const needsNewline = before.at(-1) !== '\n' && BLOCK_LEVEL_RE.test(text) && normalizeMarkdownSource(before).length > 0
  const prefix = needsNewline ? '\n' : ''

  content.value = before + prefix + text + after

  // Restore the caret as soon as Vue updates the value. Waiting for a frame
  // can overwrite a new selection made immediately after the insertion.
  const cursorPos = start + prefix.length + text.length
  await nextTick()
  if (textareaRef.value !== el)
    return
  el.focus()
  el.setSelectionRange(cursorPos, cursorPos)
}

const toolbarItems = [
  { label: 'H2', insert: '## ', title: 'editor.insertHeading' },
  { label: '@', insert: '@', title: 'editor.insertCharacter' },
  { label: '•', insert: '- ', title: 'editor.insertList' },
  { label: 'B', insert: '**', title: 'editor.insertBold' },
  { label: '>', insert: '> ', title: 'editor.insertQuote' },
  { label: '—', insert: '---\n', title: 'editor.insertDivider' },
  { label: '【】', insert: '【，，】', title: 'editor.insertScene' },
]

/** True when the file simply doesn't exist yet (not a read error) */
const fileNotFound = ref(false)

const {
  isDirty: cloudDirty,
  isSaving: cloudSaving,
  lastSaved: cloudLastSaved,
  autoSave: cloudAutoSave,
  saveNow: cloudSaveNow,
  isCosConfigured,
} = useCloudSync()

const filePath = computed(() => {
  return (route.query.file as string) || ''
})

const fileName = computed(() => {
  return filePath.value.split('/').pop() || 'Untitled'
})
const isAdvScript = computed(() => filePath.value.endsWith('.adv.md'))

/**
 * Whether auto-save should be active for current context.
 */
const isAutoSaveActive = computed(() => {
  const project = studioStore.currentProject
  if (!project)
    return false
  // Auto-save works for COS projects, or local projects when COS is configured
  return (project.source === 'cos' || isCosConfigured()) && settingsStore.cos.autoSave
})

/**
 * Save status indicator text.
 */
const saveStatusText = computed(() => {
  if (cloudSaving.value)
    return t('editor.saving')
  if (cloudLastSaved.value && !cloudDirty.value)
    return t('editor.autoSaved')
  if (cloudDirty.value)
    return t('editor.unsaved')
  return ''
})

/**
 * Save status color class.
 */
const saveStatusClass = computed(() => {
  if (cloudSaving.value)
    return 'save-status--saving'
  if (cloudLastSaved.value && !cloudDirty.value)
    return 'save-status--saved'
  if (cloudDirty.value)
    return 'save-status--unsaved'
  return ''
})

/** Detect whether an error means "file not found" */
function isNotFoundError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'NotFoundError')
    return true
  if (err instanceof Error && (err.message.includes('not found') || err.message.includes('NoSuchKey') || err.message.includes('404')))
    return true
  return false
}

let loadToken = 0
async function loadFile(path: string) {
  const token = ++loadToken
  textDocument.reset()
  if (!path)
    return

  let project = studioStore.currentProject
  if (!project) {
    await studioStore.autoRestoreLastProject()
    project = studioStore.currentProject
  }
  if (!project)
    return

  fileNotFound.value = false
  try {
    await nextTick()
    await projectContent.whenReady()
    if (token !== loadToken || project !== studioStore.currentProject)
      return
    if (project.source === 'cos') {
      content.value = await downloadFromCloud(settingsStore.cos, path)
    }
    else {
      const saved = await textDocument.read(path)
      if (saved === null) {
        fileNotFound.value = true
        return
      }
      content.value = saved
    }
    if (token !== loadToken)
      return
    initialContent.value = content.value

    const fs = projectContent.getFs()
    runtimeSettings.value = fs ? await loadStudioGameSettings(fs) : {}
    await nextTick()
    focusSourcePosition(
      Number(route.query.line) || 1,
      Number(route.query.column) || 1,
    )
  }
  catch (err) {
    if (token !== loadToken)
      return
    if (isNotFoundError(err)) {
      fileNotFound.value = true
    }
    else {
      content.value = ''
      showToast({
        message: t('editor.readFailed', { file: filePath.value }),
        duration: 2000,
        position: 'bottom',
        color: 'danger',
      })
    }
  }
}

watch(filePath, path => void loadFile(path), { immediate: true })

// Watch content changes for auto-save
watch(content, (newVal) => {
  if (!isAutoSaveActive.value)
    return
  if (newVal === initialContent.value)
    return

  const project = studioStore.currentProject
  if (!project)
    return

  // For COS projects, auto-save directly to the file key
  if (project.source === 'cos' && filePath.value) {
    cloudAutoSave(filePath.value, newVal)
  }
  // For local projects with COS configured, auto-save to COS with project prefix
  else if (project.source === 'local' && isCosConfigured() && filePath.value) {
    const prefix = project.cosPrefix || `${project.name}/`
    cloudAutoSave(prefix + filePath.value, newVal)
  }
})

onUnmounted(() => {
  textDocument.reset()
})

/** Create an empty file and enter the editor */
function createEmpty() {
  content.value = ''
  initialContent.value = ''
  fileNotFound.value = false
}

function focusSourcePosition(line: number, column: number) {
  const textarea = textareaRef.value
  if (!textarea)
    return
  // Browser selection indices refer to the textarea's LF value, even for a CRLF file.
  const position = createMarkdownOffsetMapper(textarea.value)(line, column)
  textarea.focus()
  textarea.setSelectionRange(position, position)
}

async function selectRuntimeSource(file: string, line: number, column: number) {
  if (file === filePath.value) {
    mobileAuthoringView.value = 'editor'
    await nextTick()
    focusSourcePosition(line, column)
    return
  }
  await router.push({
    path: '/editor',
    query: { file, line: String(line), column: String(column) },
  })
}

watch(
  [() => route.query.line, () => route.query.column],
  async ([line, column]) => {
    if (!line)
      return
    mobileAuthoringView.value = 'editor'
    await nextTick()
    focusSourcePosition(Number(line) || 1, Number(column) || 1)
  },
)

async function save() {
  if (isSaving.value)
    return
  isSaving.value = true
  const savedContent = content.value
  const savedPath = filePath.value

  try {
    const project = studioStore.currentProject

    if (project?.source === 'cos' && filePath.value) {
      // Save to COS (immediate, bypasses debounce)
      await cloudSaveNow(filePath.value, content.value)
      initialContent.value = content.value
      showToast({
        message: t('editor.saved'),
        duration: 1000,
        position: 'top',
        color: 'success',
      })
    }
    else if (project && filePath.value) {
      // Write back to file system
      const fs = projectContent.getFs()
      if (fs) {
        await textDocument.save(savedPath, savedContent)
      }
      else {
        throw new Error('ADV_STUDIO_CONTENT_SCOPE_CHANGED')
      }
      initialContent.value = savedContent

      // Also upload to COS if configured and autoSave is on
      if (isCosConfigured() && settingsStore.cos.autoSave) {
        const prefix = project.cosPrefix || `${project.name}/`
        await cloudSaveNow(prefix + savedPath, savedContent)
      }

      showToast({
        message: t('editor.saved'),
        duration: 1000,
        position: 'top',
        color: 'success',
      })
    }
    else {
      // Fallback: download as file
      downloadAsFile(content.value, fileName.value)

      showToast({
        message: t('editor.downloaded'),
        duration: 1500,
        position: 'top',
      })
    }
  }
  catch (error) {
    showToast({
      message: t(isStudioContentConflict(error) ? 'editor.sourceChanged' : 'editor.saveFailed'),
      duration: 2000,
      position: 'top',
      color: 'danger',
    })
  }
  finally {
    isSaving.value = false
  }
}
</script>

<template>
  <LayoutPage :title="fileName" :scroll-y="false">
    <template #start>
      <SBackButton :text="t('editor.back')" default-href="/tabs/play" />
    </template>
    <template #end>
      <span v-if="saveStatusText && !fileNotFound" class="save-status" :class="saveStatusClass">
        {{ saveStatusText }}
      </span>
      <SButton v-if="!fileNotFound" variant="ghost" size="sm" :disabled="isSaving" @click="save">
        {{ isSaving ? t('editor.saving') : t('editor.save') }}
      </SButton>
    </template>

    <!-- File not found: creation guide -->
    <div v-if="fileNotFound" class="create-guide">
      <div class="create-guide__header">
        <div class="create-guide__icon">
          <SIcon :icon="studioIcons.create" />
        </div>
        <h2 class="create-guide__title">
          {{ t('editor.fileNotFound') }}
        </h2>
        <p class="create-guide__desc">
          {{ t('editor.fileNotFoundDesc') }}
        </p>
        <div class="create-guide__filename">
          {{ filePath }}
        </div>
      </div>

      <!-- Actions -->
      <div class="create-guide__actions">
        <SButton variant="outline" block @click="createEmpty">
          <SIcon :icon="studioIcons.create" />
          {{ t('editor.createEmpty') }}
        </SButton>
      </div>
    </div>

    <!-- Normal editor -->
    <div
      v-else
      class="editor-container"
      :class="{ 'editor-container--split': isAdvScript }"
      :data-mobile-view="mobileAuthoringView"
    >
      <!-- Quick-insert toolbar -->
      <div class="editor-toolbar">
        <button
          type="button"
          class="editor-toolbar__btn"
          :title="t('editor.undo')"
          :disabled="!canUndo"
          @click="undo()"
        >
          <SIcon :icon="studioIcons.arrowUndo" class="editor-toolbar__icon" />
        </button>
        <button
          type="button"
          class="editor-toolbar__btn"
          :title="t('editor.redo')"
          :disabled="!canRedo"
          @click="redo()"
        >
          <SIcon :icon="studioIcons.arrowRedo" class="editor-toolbar__icon" />
        </button>
        <span class="editor-toolbar__divider" />
        <button
          v-for="item in toolbarItems"
          :key="item.label"
          type="button"
          class="editor-toolbar__btn"
          :title="t(item.title)"
          @click="insertAtCursor(item.insert)"
        >
          {{ item.label }}
        </button>
      </div>

      <div v-if="isAdvScript" class="editor-mobile-tabs" role="group" :aria-label="t('runtimeAuthoring.mobileView')">
        <button
          type="button"
          :aria-pressed="mobileAuthoringView === 'editor'"
          @click="mobileAuthoringView = 'editor'"
        >
          {{ t('runtimeAuthoring.editor') }}
        </button>
        <button
          type="button"
          :aria-pressed="mobileAuthoringView === 'preview'"
          @click="mobileAuthoringView = 'preview'"
        >
          {{ t('runtimeAuthoring.preview') }}
        </button>
      </div>

      <div class="editor-main">
        <textarea
          ref="textareaRef"
          v-model="content"
          class="editor-textarea"
          :placeholder="t('editor.editPlaceholder', { file: fileName })"
          spellcheck="false"
        />
        <RuntimeAuthoringPanel
          v-if="isAdvScript"
          :key="studioStore.currentProject?.projectId"
          class="editor-preview"
          :content="content"
          :file="filePath"
          :chapters="projectContent.chapters.value"
          :glossary="glossaryMd"
          :settings="runtimeSettings"
          :scenes="projectContent.scenes.value"
          :characters="projectContent.characters.value"
          :audios="projectContent.audios.value"
          @select-source="selectRuntimeSource"
          @insert-snippet="insertAtCursor"
        />
      </div>
    </div>
  </LayoutPage>
</template>

<style scoped>
.editor-container {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.editor-container--split .editor-main {
  display: flex;
  flex-direction: row;
}

.editor-container--split .editor-textarea {
  flex: 1;
  min-width: 0;
}

.editor-container--split .editor-preview {
  flex: 1;
  min-width: 0;
  max-width: 50%;
}

.editor-mobile-tabs {
  display: none;
}

.editor-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.editor-toolbar {
  display: flex;
  gap: 4px;
  padding: 6px var(--adv-space-md);
  border-bottom: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-card);
  overflow-x: auto;
  flex-shrink: 0;
  -webkit-overflow-scrolling: touch;
}

.editor-toolbar::-webkit-scrollbar {
  display: none;
}

.editor-toolbar__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--adv-radius-sm);
  border: 1px solid var(--adv-border-subtle);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  -webkit-tap-highlight-color: transparent;
  transition:
    background 0.15s ease,
    border-color 0.15s ease;
}

.editor-toolbar__btn:hover {
  background: rgba(99, 102, 241, 0.08);
  border-color: rgba(99, 102, 241, 0.3);
}

.editor-toolbar__btn:active {
  transform: scale(0.95);
}

.editor-toolbar__btn--active {
  background: rgba(var(--adv-primary-rgb), 0.15);
  border-color: rgba(var(--adv-primary-rgb), 0.4);
  color: var(--adv-primary);
}

.editor-toolbar__btn:disabled {
  opacity: 0.35;
  cursor: default;
  pointer-events: none;
}

.editor-toolbar__icon {
  font-size: var(--adv-font-body);
}

.editor-toolbar__divider {
  width: 1px;
  height: 20px;
  background: var(--adv-border-subtle);
  flex-shrink: 0;
  margin: 0 2px;
}

.editor-textarea {
  width: 100%;
  flex: 1;
  border: none;
  outline: none;
  resize: none;
  padding: var(--adv-space-md);
  padding-bottom: calc(var(--adv-space-md) + env(safe-area-inset-bottom, 0px));
  font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
  font-size: var(--adv-font-body-sm);
  line-height: 1.6;
  background: var(--adv-surface-card, #fff);
  color: var(--adv-text-primary, #000);
  box-sizing: border-box;
  transition: background-color var(--adv-duration-slow) var(--adv-ease-default);
}

@media (width <= 767px) {
  .editor-mobile-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 0.35rem;
    border-bottom: 1px solid var(--adv-border-subtle);
    background: var(--adv-surface-card);
  }

  .editor-mobile-tabs button {
    padding: 0.45rem;
    border: 0;
    border-radius: var(--adv-radius-sm);
    background: transparent;
    color: var(--adv-text-secondary);
  }

  .editor-mobile-tabs button[aria-pressed='true'] {
    background: rgba(var(--adv-primary-rgb), 0.12);
    color: var(--adv-primary);
  }

  .editor-container--split .editor-main {
    flex-direction: column;
  }

  .editor-container--split .editor-textarea,
  .editor-container--split .editor-preview {
    width: 100%;
    max-width: none;
  }

  .editor-container--split[data-mobile-view='editor'] .editor-preview,
  .editor-container--split[data-mobile-view='preview'] .editor-textarea {
    display: none;
  }
}

.save-status {
  font-size: var(--adv-font-caption);
  padding-right: var(--adv-space-xs);
  display: flex;
  align-items: center;
  gap: 4px;
}

.save-status::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.save-status--saving::before {
  background: var(--adv-warning);
}

.save-status--saved::before {
  background: var(--adv-success);
}

.save-status--unsaved::before {
  background: var(--adv-danger);
}

/* ── Create guide ── */
.create-guide {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-lg);
  padding: var(--adv-space-xl) var(--adv-space-lg);
  max-width: 560px;
  margin: 0 auto;
}

.create-guide__header {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--adv-space-sm);
}

.create-guide__icon {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: rgba(var(--adv-primary-rgb), 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--adv-font-lg);
  color: var(--adv-primary);
}

.create-guide__title {
  font-size: var(--adv-font-heading);
  font-weight: 600;
  margin: 0;
}

.create-guide__desc {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  margin: 0;
  line-height: 1.5;
}

.create-guide__filename {
  font-family: 'SF Mono', 'Fira Code', monospace;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  background: var(--adv-surface-elevated);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-sm);
  padding: 4px 10px;
}

.create-guide__actions {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
}

.create-guide__ai {
  border-top: 1px solid var(--adv-border-subtle);
  padding-top: var(--adv-space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
}

.create-guide__ai-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-secondary);
}

.create-guide__ai-label-icon {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-primary);
}
</style>
