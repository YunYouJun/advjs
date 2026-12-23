<!--
  ImportSourcePage — Phase M10 source-to-project wizard shell.

  The shell's single responsibility is wiring: it combines
    • useProjectImport (pure state machine)
    • TemplatePickerCard (Step 1)
    • SourceInputForm     (Step 2)
    • ProgressTree        (left pane of Step 3)
    • GenerationPreviewPane (right pane of Step 3)
    • ImportCompletionActions (after done)
  and talks to the studioStore + fs layer to persist on confirm.

  Responsive layout:
    • Desktop (≥ 768px): side-by-side progress + preview
    • Mobile (< 768px): stacked — progress pinned, preview scrolls below

  UX standard (see docs/archive/studio/ai-contest-2026.md §4.1):
    1. First character name visible within < 10s of clicking Generate
    2. Progress tree shows 4 steps + per-step children as they arrive
    3. Cancel button always present while generating
    4. Errors are inline, with retry — prior state is kept intact
    5. Preview renders markdown (MarkdownMessage), not raw JSON
    6. Completion action cards guide next step (Play / Edit / Export)
    7. Draft mode relabels the confirm button
-->
<script setup lang="ts">
import type { ProjectSlugConflictStrategy } from '../../composables/useProjectImport'
import type { SourceType } from '../../utils/sourceParser'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import LayoutPage from '../../components/common/LayoutPage.vue'
import GenerationPreviewPane from '../../components/import/GenerationPreviewPane.vue'
import ImportCompletionActions from '../../components/import/ImportCompletionActions.vue'
import ProgressTree from '../../components/import/ProgressTree.vue'
import SourceInputForm from '../../components/import/SourceInputForm.vue'
import TemplatePickerCard from '../../components/import/TemplatePickerCard.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SContent from '../../components/ui/SContent.vue'
import SFormField from '../../components/ui/SFormField.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SModal from '../../components/ui/SModal.vue'
import SRadioGroup from '../../components/ui/SRadioGroup.vue'
import SSpinner from '../../components/ui/SSpinner.vue'
import { useProjectContent } from '../../composables/useProjectContent'
import { resolveProjectDirectoryConflict, useProjectImport } from '../../composables/useProjectImport'
import { useResponsive } from '../../composables/useResponsive'
import { showAlert } from '../../composables/useStudioOverlay'
import { useAiSettingsStore } from '../../stores/useAiSettingsStore'
import { useStudioStore } from '../../stores/useStudioStore'
import { openProjectDirectory } from '../../utils/fs'
import { BrowserFsAdapter } from '../../utils/fs/BrowserFsAdapter'
import { buildImportUrl } from '../../utils/ogMeta'
import { shareProjectAsImage } from '../../utils/shareUtils'
import { toSlug } from '../../utils/slug'
import { listTemplates, suggestTemplateFor } from '../../utils/templates/loadTemplate'
import { showToast } from '../../utils/toast'

const { t } = useI18n()
const router = useRouter()
const studioStore = useStudioStore()
const aiSettings = useAiSettingsStore()
const { isDesktop } = useResponsive()

// ---------- Mobile preview bottom sheet ------------------------------------
const showMobilePreview = ref(false)

// ---------- Composable (state machine) --------------------------------------
const imp = useProjectImport()

// ---------- Step tracking ----------------------------------------------------
// 1=pick-template, 2=provide-source, 3=generate-preview
const currentWizardStep = ref<1 | 2 | 3>(1)

// ---------- Step 1: template ------------------------------------------------
const templates = listTemplates()
// "life-story" is the main contest attraction — highlight it as recommended.
const RECOMMENDED_TEMPLATE_ID = 'life-story'
const selectedTemplateId = ref<string | null>(RECOMMENDED_TEMPLATE_ID)
const selectedTemplate = computed(
  () => templates.find(t => t.id === selectedTemplateId.value) ?? null,
)

// ---------- Step 2: source input ---------------------------------------------
const sourceInput = ref<{
  sourceType: SourceType
  sourceText: string
  projectName: string
  sourceBlob?: Blob
}>({
  sourceType: 'text',
  sourceText: '',
  projectName: '',
})

const conflictStrategy = ref<ProjectSlugConflictStrategy>('rename')

const conflictStrategyOptions = computed(() => [
  { value: 'skip', label: t('importSource.strategySkip') },
  { value: 'rename', label: t('importSource.strategyRename') },
  { value: 'overwrite', label: t('importSource.strategyOverwrite') },
])

function handleConflictStrategyChange(value: string) {
  conflictStrategy.value = value as ProjectSlugConflictStrategy
}

const isBlobBasedSource = computed(() => ['pdf', 'image', 'audio'].includes(sourceInput.value.sourceType))
const hasSourceContent = computed(() => isBlobBasedSource.value
  ? !!sourceInput.value.sourceBlob
  : sourceInput.value.sourceText.trim().length > 20,
)
const canAdvanceToStep2 = computed(() => !!selectedTemplate.value)
const canAdvanceToStep3 = computed(
  () => !!selectedTemplate.value && !!sourceInput.value.projectName.trim() && hasSourceContent.value,
)

// ---------- Derived: slug + AI readiness -------------------------------------
const projectSlug = computed(() => toSlug(sourceInput.value.projectName))
const isAiReady = computed(() => aiSettings.isConfigured)

// ---------- Error state ------------------------------------------------------
// Local message for validation errors (vs imp.error which is pipeline-scoped).
const localError = ref<string | null>(null)

function clearLocalError() {
  localError.value = null
}

/**
 * Map a pipeline error into a user-actionable sentence. Handles the four
 * common failure modes (auth / rate-limit / network / parse) with specific
 * remediation advice instead of leaking the raw LLM stack trace to judges.
 */
const classifiedError = computed<string | null>(() => {
  const raw = imp.error.value
  if (!raw)
    return null
  // Unknown errors come through as plain message strings. We can't inspect
  // their type, so pattern-match against the message.
  const msg = raw.message
  if (msg.includes('JSON invalid') || msg.includes('did not return valid'))
    return t('importSource.errorKind.parse')
  if (msg.includes('Invalid API key') || msg.includes('API key'))
    return t('importSource.errorKind.auth')
  if (msg.includes('Rate limit'))
    return t('importSource.errorKind.rate_limit')
  if (msg.includes('not found') || msg.includes('Model not found'))
    return t('importSource.errorKind.not_found')
  if (msg.toLowerCase().includes('timed out') || msg.toLowerCase().includes('timeout'))
    return t('importSource.errorKind.timeout')
  if (msg.toLowerCase().includes('network') || msg.includes('fetch'))
    return t('importSource.errorKind.network')
  if (msg.includes('HTTP '))
    return t('importSource.errorKind.api_error', { message: msg })
  return t('importSource.errorKind.unknown', { message: msg })
})

// ---------- Step transitions ------------------------------------------------
function goBack() {
  clearLocalError()
  if (currentWizardStep.value > 1)
    currentWizardStep.value = (currentWizardStep.value - 1) as 1 | 2 | 3
  else
    router.back()
}

function advance() {
  clearLocalError()
  if (currentWizardStep.value === 1) {
    if (!selectedTemplate.value) {
      localError.value = t('importSource.errorNoTemplate')
      return
    }
    currentWizardStep.value = 2
  }
  else if (currentWizardStep.value === 2) {
    if (!hasSourceContent.value) {
      localError.value = t('importSource.errorEmptySource')
      return
    }
    if (!sourceInput.value.projectName.trim()) {
      localError.value = t('importSource.errorNoProjectName')
      return
    }
    if (!projectSlug.value) {
      localError.value = t('projects.slugRequired')
      return
    }
    currentWizardStep.value = 3
    // Kick off generation immediately on entering step 3.
    void runGeneration()
  }
}

// ---------- Generation -------------------------------------------------------
async function runGeneration() {
  if (!isAiReady.value) {
    localError.value = t('importSource.errorNoAiConfig')
    return
  }
  if (!selectedTemplate.value)
    return

  try {
    // Build AI config for source types that need it (image OCR, audio ASR)
    const needsAiForParse = ['image', 'audio'].includes(sourceInput.value.sourceType)
    const aiConfigForParse = needsAiForParse
      ? {
          baseURL: aiSettings.effectiveBaseURL,
          apiKey: aiSettings.config.apiKey,
          model: sourceInput.value.sourceType === 'audio'
            ? (aiSettings.config.asrModel || 'whisper-1')
            : aiSettings.effectiveModel,
        }
      : undefined

    // Step 2a: parse source
    const source = await imp.startParse({
      type: sourceInput.value.sourceType,
      content: sourceInput.value.sourceBlob || sourceInput.value.sourceText,
      aiConfig: aiConfigForParse,
    })

    // Step 2b: run pipeline
    await imp.startGenerate({
      source,
      template: selectedTemplate.value,
      projectName: sourceInput.value.projectName,
      projectSlug: projectSlug.value,
    })
  }
  catch (err: any) {
    // AbortError is already handled (status → idle), not a user-facing error.
    // Any other failure is already reflected in imp.error via the state
    // machine; we intentionally swallow here so the UI stays on Step 3 with
    // the inline error + retry button instead of bubbling an unhandled
    // rejection out of the component.
    if (err?.name !== 'AbortError') {
      // no-op — see above
    }
  }
}

function handleCancel() {
  imp.abort()
}

function handleRetry() {
  // If there are completed steps, use retryCurrentStep (keeps completed work).
  // Otherwise fall back to full reset + re-run.
  const hasCompletedSteps = imp.visibleProgressNodes.value.some(n => n.status === 'complete')
  if (hasCompletedSteps) {
    void retryFromFailedStep()
  }
  else {
    imp.reset()
    void runGeneration()
  }
}

async function retryFromFailedStep() {
  try {
    await imp.retryCurrentStep()
  }
  catch (err: any) {
    if (err?.name !== 'AbortError') {
      // no-op — error state already set by composable
    }
  }
}

function handleRetryStep(_key: string) {
  // ProgressTree emits retry with the step key — use the same smart retry.
  handleRetry()
}

// ---------- Confirm write ----------------------------------------------------
const isConfirming = ref(false)

async function handleConfirm() {
  if (!imp.canConfirm.value)
    return

  isConfirming.value = true
  try {
    // 1. Ask the user for a parent directory to place the new project in.
    let parentDir: FileSystemDirectoryHandle
    try {
      parentDir = await openProjectDirectory()
    }
    catch (err: any) {
      // User cancelled the picker.
      if (err?.name === 'AbortError')
        return
      throw err
    }

    // 2. Create/resolve the child dir for this project (slug as folder name).
    const target = await resolveProjectDirectoryConflict(
      parentDir,
      projectSlug.value,
      conflictStrategy.value,
    )
    if (target.status === 'skipped') {
      await showAlert({
        header: t('importSource.writeSkippedTitle'),
        message: t('importSource.writeSkippedMessage', { slug: target.slug }),
        buttons: [t('common.ok')],
      })
      return
    }

    const projectDir = target.dirHandle!
    const fs = new BrowserFsAdapter(projectDir)

    // 3. Write files through the composable.
    await imp.confirmWrite({ fs })

    // 4. Switch studio project so the user sees it immediately.
    await studioStore.switchProject({
      projectId: target.slug,
      name: sourceInput.value.projectName,
      dirHandle: projectDir,
      source: 'local',
      lastOpened: Date.now(),
    })
    await useProjectContent().reload()

    await showToast(
      target.status === 'renamed'
        ? t('importSource.writeSuccessRenamed', { slug: target.slug })
        : t('importSource.writeSuccess'),
      'success',
    )
  }
  catch (err: any) {
    await showToast(t('importSource.errorWrite', { message: err?.message ?? String(err) }), 'danger')
  }
  finally {
    isConfirming.value = false
  }
}

// ---------- Completion actions ----------------------------------------------
function goPlay() {
  void router.push('/tabs/play')
}

function goEdit() {
  void router.push('/tabs/workspace')
}

function goShare() {
  const projectId = studioStore.currentProject?.projectId
  if (projectId)
    void router.push(`/share/${projectId}`)
}

/**
 * Generate a QR card PNG of the just-imported project and either share via the
 * Web Share API (mobile) or download it (desktop). Stays as a one-shot action;
 * we considered an in-page preview modal but chose to keep the completion
 * surface lightweight — modern-screenshot already produces a reliable image,
 * and on mobile the native share sheet renders a preview by itself.
 */
async function goSaveCard() {
  const project = studioStore.currentProject
  if (!project?.projectId) {
    await showToast(t('importSource.errorWrite', { message: 'no project' }), 'danger')
    return
  }
  try {
    const result = await shareProjectAsImage({
      name: project.name || sourceInput.value.projectName,
      description: project.description,
      cover: project.cover,
      qrUrl: buildImportUrl(project.projectId),
      stats: imp.stats.value,
    })
    await showToast(
      result.shared
        ? t('importSource.cardShared')
        : t('importSource.cardDownloaded'),
      'success',
    )
  }
  catch (err: any) {
    await showToast(
      t('importSource.cardFailed', { message: err?.message ?? String(err) }),
      'danger',
    )
  }
}

async function goExport() {
  // Dynamic import — we already did the write, so the project lives in the
  // studio store; reuse the existing export flow.
  const { exportProject } = await import('../../composables/useProjectExport')
  const project = studioStore.currentProject
  if (!project?.dirHandle)
    return
  const fs = new BrowserFsAdapter(project.dirHandle)
  const blob = await exportProject(fs, project.name)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${project.projectId}.advpkg.zip`
  a.click()
  URL.revokeObjectURL(url)
}

// ---------- Progress tree view ---------------------------------------------
const progressNodes = computed(() => {
  const tree = imp.progressTree
  return [
    { ...tree.characters, label: t('importSource.stepCharacters') },
    { ...tree.chapters, label: t('importSource.stepChapters') },
    { ...tree.scenes, label: t('importSource.stepScenes') },
    { ...tree.knowledge, label: t('importSource.stepKnowledge') },
  ]
})

/**
 * Short caption rendered next to the spinner while generating — tells users
 * which step the model is working on, so they never stare at an ambiguous
 * spinner. Falls back to the generic "Generating…" string.
 */
const currentStepCaption = computed(() => {
  const step = imp.currentStep.value
  if (!step || step === 'done')
    return t('importSource.generating')
  const label = {
    characters: t('importSource.stepCharacters'),
    chapters: t('importSource.stepChapters'),
    scenes: t('importSource.stepScenes'),
    knowledge: t('importSource.stepKnowledge'),
  }[step]
  return `${label} · ${t('importSource.statusRunning')}`
})

// ---------- Auto-template-suggestion on source change -----------------------
// If the user hasn't manually picked a template, follow source-parser's hint.
watch(() => sourceInput.value.sourceType, (newType) => {
  if (!selectedTemplateId.value) {
    const suggested = suggestTemplateFor({ type: newType })
    if (suggested)
      selectedTemplateId.value = suggested.id
  }
})

// ---------- Cleanup ---------------------------------------------------------
onBeforeUnmount(() => {
  // Abort any in-flight generation if the user navigates away.
  if (imp.isBusy.value)
    imp.abort()
})

// ---------- a11y: announce step transitions ---------------------------------
const ariaLiveRegion = ref('')
watch(() => imp.currentStep.value, (step) => {
  if (!step)
    return
  const label = {
    characters: t('importSource.stepCharacters'),
    chapters: t('importSource.stepChapters'),
    scenes: t('importSource.stepScenes'),
    knowledge: t('importSource.stepKnowledge'),
    done: t('importSource.done'),
  }[step]
  ariaLiveRegion.value = `${label} — ${t('importSource.statusRunning')}`
})

// ---------- Kick off AI-not-configured prompt on first mount ----------------
onMounted(() => {
  if (!isAiReady.value)
    localError.value = t('importSource.errorNoAiConfig')
})
</script>

<template>
  <LayoutPage :title="t('importSource.title')" :subtitle="t('importSource.subtitle')" show-back-button default-href="/tabs/workspace">
    <!-- Step header (breadcrumbs) -->
    <header class="import-page__stepper" :aria-label="t('importSource.wizardStepsLabel')">
      <div
        v-for="step in [1, 2, 3] as const"
        :key="step"
        class="import-page__stepper-item"
        :class="{ 'is-active': step === currentWizardStep, 'is-done': step < currentWizardStep }"
      >
        <span class="import-page__stepper-number">{{ step }}</span>
        <span class="import-page__stepper-label">
          {{ step === 1 ? t('importSource.step1') : step === 2 ? t('importSource.step2') : t('importSource.step3') }}
        </span>
      </div>
    </header>

    <div v-if="localError" class="import-page__error">
      <SIcon :icon="studioIcons.alertCircle" class="import-page__error-icon" />
      <span>{{ localError }}</span>
      <SButton
        v-if="!isAiReady"
        size="sm"
        variant="ghost"
        @click="router.push('/tabs/me/settings/ai')"
      >
        {{ t('importSource.openAiSettings') }}
      </SButton>
    </div>

    <!-- Screen-reader live region -->
    <div class="import-page__sr-only" role="status" aria-live="polite">
      {{ ariaLiveRegion }}
    </div>

    <!-- Step 1: Template picker -->
    <section v-if="currentWizardStep === 1" class="import-page__step">
      <h2 class="import-page__section-title">
        {{ t('importSource.pickTemplate') }}
      </h2>
      <p class="import-page__section-hint">
        {{ t('importSource.pickTemplateHint') }}
      </p>
      <TemplatePickerCard
        v-model="selectedTemplateId"
        :templates="templates"
        :recommended-id="RECOMMENDED_TEMPLATE_ID"
      />
    </section>

    <!-- Step 2: Source input -->
    <section v-else-if="currentWizardStep === 2" class="import-page__step">
      <h2 class="import-page__section-title">
        {{ t('importSource.step2') }}
      </h2>
      <SourceInputForm v-model="sourceInput" />

      <section class="import-page__target-card" aria-labelledby="import-target-title">
        <h3 id="import-target-title" class="import-page__target-title">
          {{ t('importSource.targetFolder') }}
        </h3>
        <SFormField :label="t('projects.projectSlug')" class="import-page__target-slug">
          <input
            type="text"
            class="import-page__slug-input"
            :value="projectSlug"
            readonly
          >
        </SFormField>
        <div class="import-page__conflict">
          <div class="import-page__conflict-title">
            {{ t('importSource.conflictStrategy') }}
          </div>
          <SRadioGroup
            :model-value="conflictStrategy"
            :options="conflictStrategyOptions"
            @update:model-value="handleConflictStrategyChange"
          />
          <p class="import-page__conflict-hint">
            {{ t('importSource.conflictHint') }}
          </p>
        </div>
      </section>
    </section>

    <!-- Step 3: Generate + preview -->
    <section v-else class="import-page__step import-page__step--generate">
      <div class="import-page__generate-layout" :class="{ 'is-desktop': isDesktop }">
        <!-- Progress tree -->
        <div class="import-page__progress">
          <ProgressTree
            :nodes="progressNodes"
            :title="t('importSource.progressTitle')"
            :can-retry="true"
            @retry="handleRetryStep"
          />
          <div v-if="imp.error.value" class="import-page__generate-error">
            <SIcon :icon="studioIcons.alertCircle" class="import-page__generate-error-icon" />
            <div class="import-page__generate-error-body">
              <div class="import-page__generate-error-title">
                {{ classifiedError }}
              </div>
              <div class="import-page__generate-error-hint">
                {{ t('importSource.errorRecoveryHint') }}
              </div>
            </div>
            <SButton size="sm" variant="primary" class="import-page__retry-btn" @click="handleRetry">
              {{ t('importSource.retry') }}
            </SButton>
          </div>
          <div v-if="imp.isBusy.value" class="import-page__progress-bar">
            <div class="import-page__progress-track" role="progressbar" :aria-label="currentStepCaption">
              <div class="import-page__progress-indeterminate" />
            </div>
            <div class="import-page__progress-bar-footer">
              <SSpinner size="sm" />
              <span>{{ currentStepCaption }}</span>
              <SButton size="sm" variant="ghost" class="import-page__cancel-btn" @click="handleCancel">
                <SIcon :icon="studioIcons.closeCircle" />
                {{ t('importSource.cancel') }}
              </SButton>
            </div>
          </div>

          <!-- Mobile: button to open preview sheet -->
          <SButton
            v-if="!isDesktop && imp.previewFiles.value.length > 0"
            block
            variant="outline"
            class="import-page__mobile-preview-btn"
            @click="showMobilePreview = true"
          >
            <SIcon :icon="studioIcons.sparkles" />
            {{ t('importSource.previewTitle') }} ({{ imp.previewFiles.value.length }})
          </SButton>
        </div>

        <!-- Desktop: inline preview pane -->
        <div v-if="isDesktop" class="import-page__preview">
          <div v-if="imp.previewFiles.value.length > 0" class="import-page__preview-counter">
            <SIcon :icon="studioIcons.sparkles" class="import-page__preview-counter-icon" />
            <span>{{ t('importSource.fileCount', { count: imp.previewFiles.value.length }) }}</span>
          </div>
          <GenerationPreviewPane :files="imp.previewFiles.value" auto-follow />
        </div>
      </div>

      <!-- Mobile: bottom-sheet preview -->
      <SModal
        v-if="!isDesktop"
        :open="showMobilePreview"
        :title="t('importSource.previewTitle')"
        size="sheet"
        class="import-page__preview-modal"
        @update:open="showMobilePreview = $event"
        @did-dismiss="showMobilePreview = false"
      >
        <SContent>
          <div class="import-page__preview-sheet">
            <div class="import-page__preview-sheet-header">
              <h3>{{ t('importSource.previewTitle') }}</h3>
              <span class="import-page__preview-sheet-count">
                {{ t('importSource.fileCount', { count: imp.previewFiles.value.length }) }}
              </span>
            </div>
            <GenerationPreviewPane :files="imp.previewFiles.value" auto-follow />
          </div>
        </SContent>
      </SModal>

      <!-- Completion actions (after done) -->
      <ImportCompletionActions
        v-if="imp.status.value === 'done'"
        :stats="imp.stats.value"
        :draft-mode="imp.draftMode.value"
        :show-share="!!studioStore.currentProject?.projectId"
        :show-save-card="!!studioStore.currentProject?.projectId"
        :show-export="!!studioStore.currentProject?.dirHandle"
        @play="goPlay"
        @edit="goEdit"
        @share="goShare"
        @save-card="goSaveCard"
        @export="goExport"
      />
    </section>

    <!-- Footer navigation -->
    <template #footer>
      <div class="import-page__footer">
        <SButton variant="ghost" @click="goBack">
          <SIcon :icon="studioIcons.arrowBack" />
          {{ t('common.back') }}
        </SButton>

        <div class="import-page__footer-right">
          <!-- Step 1 → 2 -->
          <SButton
            v-if="currentWizardStep === 1"
            :disabled="!canAdvanceToStep2"
            @click="advance"
          >
            {{ t('common.next') }}
            <SIcon :icon="studioIcons.arrowForward" />
          </SButton>

          <!-- Step 2 → 3 -->
          <SButton
            v-else-if="currentWizardStep === 2"
            :disabled="!canAdvanceToStep3 || !isAiReady"
            @click="advance"
          >
            <SIcon :icon="studioIcons.sparkles" />
            {{ t('importSource.generate') }}
          </SButton>

          <!-- Step 3 confirm -->
          <SButton
            v-else
            :disabled="!imp.canConfirm.value || isConfirming"
            :loading="isConfirming"
            variant="primary"
            @click="handleConfirm"
          >
            {{ imp.draftMode.value ? t('importSource.confirmDraft') : t('importSource.confirm') }}
          </SButton>
        </div>
      </div>
    </template>
  </LayoutPage>
</template>

<style scoped>
/* ----- Stepper header ----- */
.import-page__stepper {
  display: flex;
  gap: var(--adv-space-sm, 8px);
  padding: var(--adv-space-md, 16px);
  border-bottom: 1px solid var(--adv-border-subtle);
  overflow-x: auto;
}
.import-page__stepper-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--adv-radius-lg);
  background: transparent;
  color: var(--adv-text-secondary);
  font-size: 0.85rem;
  flex-shrink: 0;
}
.import-page__stepper-item.is-active {
  background: color-mix(in srgb, var(--adv-primary) 12%, transparent);
  color: var(--adv-primary);
  font-weight: 600;
}
.import-page__stepper-item.is-done {
  color: var(--adv-success);
}
.import-page__stepper-number {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: currentColor;
  color: var(--adv-surface-page);
  font-size: 0.7rem;
  font-weight: 700;
}

/* ----- Local validation error ----- */
.import-page__error {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: var(--adv-space-md, 16px);
  padding: 10px 14px;
  border-radius: var(--adv-radius-sm);
  background: color-mix(in srgb, var(--adv-warning) 15%, transparent);
  color: var(--adv-warning-text);
  font-size: 0.85rem;
}
.import-page__error-icon {
  font-size: var(--adv-font-title);
  flex-shrink: 0;
}

/* ----- Section layout ----- */
.import-page__step {
  padding: var(--adv-space-md, 16px);
  max-width: 1200px;
  margin: 0 auto;
  width: 100%;
}
.import-page__step--generate {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md, 16px);
  padding-top: var(--adv-space-sm, 8px);
}

.import-page__section-title {
  margin: 0 0 6px;
  font-size: 1.15rem;
  font-weight: 600;
}
.import-page__section-hint {
  margin: 0 0 var(--adv-space-md, 16px);
  font-size: 0.85rem;
  color: var(--adv-text-secondary);
}

.import-page__target-card {
  margin-top: var(--adv-space-md, 16px);
  padding: var(--adv-space-md, 16px);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg, 12px);
  background: var(--adv-surface-card);
}

.import-page__target-title,
.import-page__conflict-title {
  margin: 0 0 var(--adv-space-sm, 8px);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--adv-text-secondary);
}

.import-page__target-slug {
  margin-bottom: var(--adv-space-sm, 8px);
}

.import-page__slug-input {
  flex: 1;
  width: 100%;
  height: 40px;
  padding: 0 var(--adv-space-sm);
  border: 1.5px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-sm);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
  font-family: var(--adv-font-mono);
  font-size: var(--adv-font-body-sm);
  box-sizing: border-box;
}

.import-page__conflict-hint {
  margin: 6px 0 0;
  font-size: 0.78rem;
  color: var(--adv-text-secondary);
}

/* ----- Step 3: generation layout ----- */
.import-page__generate-layout {
  display: grid;
  gap: var(--adv-space-md, 16px);
  min-height: 400px;
  grid-template-rows: auto 1fr;
  grid-template-columns: 1fr;
}
.import-page__generate-layout.is-desktop {
  grid-template-columns: 300px 1fr;
  grid-template-rows: 1fr;
  min-height: 500px;
}

.import-page__progress {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm, 8px);
  min-height: 0;
}

.import-page__progress-bar {
  padding: var(--adv-space-sm, 8px) var(--adv-space-md, 14px);
  background: var(--adv-surface-card);
  border-radius: var(--adv-radius-md, 10px);
  border: 1px solid var(--adv-border-subtle);
}
.import-page__progress-track {
  position: relative;
  width: 100%;
  height: 4px;
  overflow: hidden;
  border-radius: var(--adv-radius-full);
  background: var(--adv-primary-light);
}
.import-page__progress-indeterminate {
  position: absolute;
  inset: 0;
  width: 40%;
  border-radius: var(--adv-radius-full);
  background: var(--adv-primary);
  animation: import-indeterminate 1.2s ease-in-out infinite;
}
@keyframes import-indeterminate {
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(300%);
  }
}
.import-page__progress-bar-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 0.8rem;
  color: var(--adv-text-secondary);
}
.import-page__cancel-btn {
  margin-left: auto;
}

.import-page__generate-error {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  background: color-mix(in srgb, var(--adv-danger) 12%, transparent);
  border-radius: var(--adv-radius-sm);
  font-size: 0.85rem;
  color: var(--adv-danger);
}
.import-page__generate-error-icon {
  font-size: var(--adv-font-title);
  flex-shrink: 0;
  margin-top: 2px;
}
.import-page__generate-error-body {
  flex: 1;
  min-width: 0;
}
.import-page__generate-error-title {
  font-weight: 500;
  line-height: 1.4;
}
.import-page__generate-error-hint {
  margin-top: 4px;
  font-size: 0.78rem;
  opacity: 0.8;
  color: var(--adv-text-primary);
}
.import-page__retry-btn {
  margin-left: auto;
  flex-shrink: 0;
}

.import-page__preview {
  min-height: 400px;
  position: relative;
}

.import-page__preview-counter {
  position: absolute;
  top: 10px;
  right: 14px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: color-mix(in srgb, var(--adv-primary) 90%, transparent);
  color: white;
  border-radius: var(--adv-radius-md);
  font-size: 0.72rem;
  font-weight: 500;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
  animation: file-counter-pop 0.3s ease-out;
}
.import-page__preview-counter-icon {
  font-size: var(--adv-font-body-sm);
}
@keyframes file-counter-pop {
  from {
    opacity: 0;
    transform: scale(0.8);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

/* ----- Footer ----- */
.import-page__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--adv-space-sm, 8px) var(--adv-space-md, 16px);
  padding-bottom: calc(var(--adv-space-sm, 8px) + env(safe-area-inset-bottom, 0px));
  background: var(--adv-surface-card);
  border-top: 1px solid var(--adv-border-subtle);
}
.import-page__footer-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ----- Accessibility ----- */
.import-page__sr-only {
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}

/* ----- Mobile preview bottom-sheet ----- */
.import-page__mobile-preview-btn {
  margin-top: var(--adv-space-sm, 8px);
}

.import-page__preview-sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: var(--adv-space-md, 16px);
}
.import-page__preview-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--adv-space-sm, 8px);
}
.import-page__preview-sheet-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}
.import-page__preview-sheet-count {
  font-size: 0.75rem;
  color: var(--adv-text-secondary);
  background: color-mix(in srgb, var(--adv-primary) 12%, transparent);
  padding: 2px 8px;
  border-radius: var(--adv-radius-md);
}
</style>
