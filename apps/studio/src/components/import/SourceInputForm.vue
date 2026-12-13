<!--
  Source material input form for Step 2 of the import wizard.

  Decoupled responsibilities:
    • collects { sourceType, sourceText, projectName, sourceBlob? }
    • shows live token estimate + segment count (useful preview for users)
    • file drag / upload support → reads text via FileReader
    • PDF / Image / Audio modes with dedicated drop zones
    • URL mode with input field

  Does NOT call parseSource itself — that's the page's job — to keep this
  component reusable in contexts where you might want just the input UI
  without the pipeline hookup.
-->
<script setup lang="ts">
import type { SourceType } from '../../utils/sourceParser'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { estimateTokens } from '../../utils/tokenEstimate'
import { studioIcons } from '../ui/icons'
import SFormField from '../ui/SFormField.vue'
import SIcon from '../ui/SIcon.vue'
import SInput from '../ui/SInput.vue'
import SSegment from '../ui/SSegment.vue'
import STextarea from '../ui/STextarea.vue'

export interface SourceInputModel {
  sourceType: SourceType
  sourceText: string
  projectName: string
  sourceBlob?: Blob
}

const props = defineProps<{
  modelValue: SourceInputModel
}>()

const emit = defineEmits<{
  'update:modelValue': [value: SourceInputModel]
}>()

const { t } = useI18n()

const PDF_EXT_RE = /\.pdf$/i
const FILE_EXT_RE = /\.\w+$/

const fileInput = ref<HTMLInputElement | null>(null)
const pdfFileInput = ref<HTMLInputElement | null>(null)
const imageFileInput = ref<HTMLInputElement | null>(null)
const audioFileInput = ref<HTMLInputElement | null>(null)

const pdfFileName = ref('')
const imagePreviewUrl = ref('')
const audioFileName = ref('')

const sourceTypeItems = computed(() => [
  { key: 'text', label: t('importSource.sourceTypeText') },
  { key: 'markdown', label: t('importSource.sourceTypeMarkdown') },
  { key: 'chat-log', label: t('importSource.sourceTypeChatLog') },
  { key: 'pdf', label: t('importSource.sourceTypePdf') },
  { key: 'url', label: t('importSource.sourceTypeUrl') },
  { key: 'image', label: t('importSource.sourceTypeImage') },
  { key: 'audio', label: t('importSource.sourceTypeAudio') },
])

// ----- Two-way bindings ------------------------------------------------------

function update(patch: Partial<SourceInputModel>) {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

const sourceType = computed({
  get: () => props.modelValue.sourceType,
  set: (v: SourceType) => {
    // Clear blob when switching away from file-based types
    update({ sourceType: v, sourceBlob: undefined })
    pdfFileName.value = ''
    imagePreviewUrl.value = ''
    audioFileName.value = ''
  },
})
const sourceText = computed({
  get: () => props.modelValue.sourceText,
  set: (v: string) => update({ sourceText: v }),
})
const projectName = computed({
  get: () => props.modelValue.projectName,
  set: (v: string) => update({ projectName: v }),
})

// ----- Token / segment preview -----------------------------------------------
const isTextBasedSource = computed(() =>
  ['text', 'markdown', 'chat-log', 'url'].includes(sourceType.value),
)
const tokensEstimate = computed(() =>
  isTextBasedSource.value ? estimateTokens(sourceText.value) : 0,
)
const segmentsEstimate = computed(() => Math.max(1, Math.ceil(tokensEstimate.value / 1000)))

// ----- File upload handlers --------------------------------------------------
async function handleTextFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  try {
    const text = await file.text()
    update({ sourceText: text })
    if (file.name.endsWith('.md') || file.name.endsWith('.markdown'))
      update({ sourceType: 'markdown', sourceText: text })
  }
  finally {
    input.value = ''
  }
}

function handlePdfFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  pdfFileName.value = file.name
  update({
    sourceText: `[PDF: ${file.name}]`,
    sourceBlob: file,
  })
  if (!props.modelValue.projectName) {
    update({ projectName: file.name.replace(PDF_EXT_RE, '') })
  }
  input.value = ''
}

function handlePdfDrop(ev: DragEvent) {
  const file = ev.dataTransfer?.files[0]
  if (file?.type === 'application/pdf') {
    pdfFileName.value = file.name
    update({
      sourceText: `[PDF: ${file.name}]`,
      sourceBlob: file,
    })
    if (!props.modelValue.projectName)
      update({ projectName: file.name.replace(PDF_EXT_RE, '') })
  }
}

function handleImageFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  imagePreviewUrl.value = URL.createObjectURL(file)
  update({
    sourceText: `[Image: ${file.name}]`,
    sourceBlob: file,
  })
  if (!props.modelValue.projectName)
    update({ projectName: file.name.replace(FILE_EXT_RE, '') })
  input.value = ''
}

function handleImageDrop(ev: DragEvent) {
  const file = ev.dataTransfer?.files[0]
  if (file?.type.startsWith('image/')) {
    imagePreviewUrl.value = URL.createObjectURL(file)
    update({
      sourceText: `[Image: ${file.name}]`,
      sourceBlob: file,
    })
    if (!props.modelValue.projectName)
      update({ projectName: file.name.replace(FILE_EXT_RE, '') })
  }
}

function handleAudioFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  audioFileName.value = file.name
  update({
    sourceText: `[Audio: ${file.name}]`,
    sourceBlob: file,
  })
  if (!props.modelValue.projectName)
    update({ projectName: file.name.replace(FILE_EXT_RE, '') })
  input.value = ''
}

function handleAudioDrop(ev: DragEvent) {
  const file = ev.dataTransfer?.files[0]
  if (file?.type.startsWith('audio/')) {
    audioFileName.value = file.name
    update({
      sourceText: `[Audio: ${file.name}]`,
      sourceBlob: file,
    })
    if (!props.modelValue.projectName)
      update({ projectName: file.name.replace(FILE_EXT_RE, '') })
  }
}
</script>

<template>
  <div class="source-input">
    <!-- Source type segment -->
    <SFormField :label="t('importSource.sourceType')" class="source-input__type">
      <div class="source-input__segment-scroll">
        <SSegment
          :model-value="sourceType"
          :items="sourceTypeItems"
          @update:model-value="sourceType = $event as SourceType"
        />
      </div>
    </SFormField>

    <!-- Project name -->
    <SFormField :label="t('importSource.projectName')">
      <SInput
        v-model="projectName"
        :placeholder="t('importSource.projectNamePlaceholder')"
        clearable
        class="source-input__control"
      />
    </SFormField>

    <!-- PDF file upload -->
    <div v-if="sourceType === 'pdf'" class="source-input__drop-wrapper">
      <button
        type="button"
        class="source-input__drop-zone"
        :aria-label="t('importSource.uploadPdfLabel')"
        @dragover.prevent
        @drop.prevent="handlePdfDrop"
        @click="pdfFileInput?.click()"
      >
        <SIcon :icon="studioIcons.documentText" class="source-input__drop-icon" />
        <span>{{ pdfFileName || t('importSource.dropPdfHint') }}</span>
      </button>
      <input
        ref="pdfFileInput"
        type="file"
        accept=".pdf"
        class="source-input__file-input"
        :aria-label="t('importSource.uploadPdfLabel')"
        @change="handlePdfFileChange"
      >
    </div>

    <!-- URL input -->
    <SFormField v-else-if="sourceType === 'url'" :label="t('importSource.urlInput')">
      <SInput
        v-model="sourceText"
        type="url"
        :placeholder="t('importSource.urlPlaceholder')"
        clearable
        class="source-input__control"
      />
    </SFormField>

    <!-- Image file upload -->
    <div v-else-if="sourceType === 'image'" class="source-input__drop-wrapper">
      <button
        type="button"
        class="source-input__drop-zone"
        :aria-label="t('importSource.uploadImageLabel')"
        @dragover.prevent
        @drop.prevent="handleImageDrop"
        @click="imageFileInput?.click()"
      >
        <img v-if="imagePreviewUrl" :src="imagePreviewUrl" class="source-input__image-preview" alt="">
        <template v-else>
          <SIcon :icon="studioIcons.image" class="source-input__drop-icon" />
          <span>{{ t('importSource.dropImageHint') }}</span>
        </template>
      </button>
      <input
        ref="imageFileInput"
        type="file"
        accept="image/*"
        class="source-input__file-input"
        :aria-label="t('importSource.uploadImageLabel')"
        @change="handleImageFileChange"
      >
    </div>

    <!-- Audio file upload -->
    <div v-else-if="sourceType === 'audio'" class="source-input__drop-wrapper">
      <button
        type="button"
        class="source-input__drop-zone"
        :aria-label="t('importSource.uploadAudioLabel')"
        @dragover.prevent
        @drop.prevent="handleAudioDrop"
        @click="audioFileInput?.click()"
      >
        <SIcon :icon="studioIcons.mic" class="source-input__drop-icon" />
        <span>{{ audioFileName || t('importSource.dropAudioHint') }}</span>
      </button>
      <input
        ref="audioFileInput"
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
        class="source-input__file-input"
        :aria-label="t('importSource.uploadAudioLabel')"
        @change="handleAudioFileChange"
      >
    </div>

    <!-- Source text (text / markdown / chat-log) -->
    <template v-else>
      <SFormField :label="t('importSource.sourceInput')" class="source-input__text-item">
        <STextarea
          v-model="sourceText"
          :placeholder="t('importSource.sourcePlaceholder')"
          auto-grow
          :rows="8"
          class="source-input__textarea"
        />
      </SFormField>

      <!-- Upload + stats row -->
      <div class="source-input__actions">
        <button type="button" class="source-input__upload" @click="fileInput?.click()">
          <SIcon :icon="studioIcons.cloudUpload" />
          <span>{{ t('importSource.uploadFile') }}</span>
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".txt,.md,.markdown,.log"
          class="source-input__file-input"
          @change="handleTextFileChange"
        >

        <span v-if="sourceText" class="source-input__stats">
          <SIcon :icon="studioIcons.documentText" />
          <span>{{ t('importSource.tokensEstimated', { tokens: tokensEstimate.toLocaleString() }) }}</span>
          <span class="source-input__stats-sep">&middot;</span>
          <span>{{ t('importSource.segments', { count: segmentsEstimate }) }}</span>
        </span>
      </div>
    </template>

    <p class="source-input__hint">
      {{ t('importSource.sourceInputHint') }}
    </p>
  </div>
</template>

<style scoped>
.source-input {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md, 12px);
}

.source-input__segment-scroll {
  width: 100%;
  overflow-x: auto;
  margin-top: 2px;
}

.source-input__control {
  width: 100%;
}

.source-input__textarea {
  font-size: 0.9rem;
  line-height: 1.6;
  min-height: 180px;
}

.source-input__actions {
  display: flex;
  align-items: center;
  gap: var(--adv-space-md, 12px);
  flex-wrap: wrap;
  padding: 0 var(--adv-space-sm, 8px);
}

.source-input__upload {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: var(--adv-radius-sm);
  background: color-mix(in srgb, var(--adv-primary) 10%, transparent);
  color: var(--adv-primary);
  border: 1px dashed color-mix(in srgb, var(--adv-primary) 40%, transparent);
  cursor: pointer;
  font-size: 0.85rem;
}
.source-input__upload:hover {
  background: color-mix(in srgb, var(--adv-primary) 18%, transparent);
}

.source-input__file-input {
  display: none;
}

.source-input__stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--adv-text-secondary);
  font-size: 0.8rem;
}

.source-input__stats-sep {
  opacity: 0.5;
}

.source-input__hint {
  margin: 0;
  color: var(--adv-text-secondary);
  font-size: 0.75rem;
  padding: 0 var(--adv-space-sm, 8px);
}

/* Drop zones for PDF / Image / Audio */
.source-input__drop-wrapper {
  padding: 0 var(--adv-space-sm, 8px);
}

.source-input__drop-zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--adv-space-sm, 8px);
  width: 100%;
  min-height: 160px;
  box-sizing: border-box;
  border: 2px dashed color-mix(in srgb, var(--adv-primary) 35%, transparent);
  border-radius: var(--adv-radius-md);
  background: color-mix(in srgb, var(--adv-primary) 5%, transparent);
  cursor: pointer;
  padding: var(--adv-space-lg, 24px);
  text-align: center;
  color: var(--adv-text-secondary);
  font: inherit;
  font-size: 0.9rem;
  transition:
    border-color 0.15s,
    background 0.15s;
}
.source-input__drop-zone:focus-visible {
  outline: 2px solid var(--adv-primary);
  outline-offset: 2px;
}

.source-input__drop-zone:hover {
  border-color: var(--adv-primary);
  background: color-mix(in srgb, var(--adv-primary) 10%, transparent);
}

.source-input__drop-icon {
  font-size: var(--adv-font-display);
  color: var(--adv-primary);
  opacity: 0.6;
}

.source-input__image-preview {
  max-width: 100%;
  max-height: 200px;
  border-radius: var(--adv-radius-sm);
  object-fit: contain;
}
</style>
