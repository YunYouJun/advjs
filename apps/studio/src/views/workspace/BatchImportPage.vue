<script setup lang="ts">
import type { SceneFormData } from '@advjs/parser'
import type { AdvCharacter } from '@advjs/types'
import { stringifyCharacterMd, stringifySceneMd } from '@advjs/parser'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import LayoutPage from '../../components/common/LayoutPage.vue'
import { studioIcons } from '../../components/ui/icons'
import SButton from '../../components/ui/SButton.vue'
import SChip from '../../components/ui/SChip.vue'
import SIcon from '../../components/ui/SIcon.vue'
import SInput from '../../components/ui/SInput.vue'
import SList from '../../components/ui/SList.vue'
import SRadioGroup from '../../components/ui/SRadioGroup.vue'
import SSegment from '../../components/ui/SSegment.vue'
import { useProjectContent } from '../../composables/useProjectContent'
import { showAlert } from '../../composables/useStudioOverlay'
import { parseCSV, validateCharacterCSVHeaders } from '../../utils/csvParser'
import { showToast } from '../../utils/toast'

const WHITESPACE_RE = /\s+/g
const NON_WORD_RE = /[^\w-]/g

function nameToId(name: string): string {
  return name.toLowerCase().replace(WHITESPACE_RE, '-').replace(NON_WORD_RE, '')
}

const { t } = useI18n()
const { characters, scenes, reload, getFs } = useProjectContent()

// --- State ---
const importType = ref<'character' | 'scene'>('character')
const importFormat = ref<'csv' | 'json'>('csv')
const rawContent = ref('')
const fileName = ref('')
const parsedCharacters = ref<AdvCharacter[]>([])
const parsedScenes = ref<SceneFormData[]>([])
const parseError = ref('')
const conflictStrategy = ref<'skip' | 'overwrite' | 'rename'>('skip')
const isImporting = ref(false)
const importResults = ref<{ name: string, status: 'created' | 'skipped' | 'overwritten' | 'renamed' | 'error', error?: string }[]>([])

const importTypeItems = computed(() => [
  { key: 'character', label: t('batchImport.typeCharacter') },
  { key: 'scene', label: t('batchImport.typeScene') },
])

const importFormatItems = [
  { key: 'csv', label: 'CSV' },
  { key: 'json', label: 'JSON' },
]

const conflictStrategyOptions = computed(() => [
  { value: 'skip', label: t('batchImport.strategySkip') },
  { value: 'overwrite', label: t('batchImport.strategyOverwrite') },
  { value: 'rename', label: t('batchImport.strategyRename') },
])

function handleImportTypeChange(value: string) {
  importType.value = value as 'character' | 'scene'
  parseContent()
}

function handleImportFormatChange(value: string) {
  importFormat.value = value as 'csv' | 'json'
  parseContent()
}

function handleConflictStrategyChange(value: string) {
  conflictStrategy.value = value as 'skip' | 'overwrite' | 'rename'
}

// --- Batch tag editing ---
const batchTagInput = ref('')
const selectedIndices = ref<Set<number>>(new Set())
const selectAll = ref(false)

function toggleSelectAll() {
  selectAll.value = !selectAll.value
  if (selectAll.value) {
    const total = importType.value === 'character' ? parsedCharacters.value.length : parsedScenes.value.length
    selectedIndices.value = new Set(Array.from({ length: total }, (_, i) => i))
  }
  else {
    selectedIndices.value = new Set()
  }
}

function toggleSelect(idx: number) {
  const s = new Set(selectedIndices.value)
  if (s.has(idx))
    s.delete(idx)
  else
    s.add(idx)
  selectedIndices.value = s
}

function applyBatchTags() {
  const newTags = batchTagInput.value.split(';').map(t => t.trim()).filter(Boolean)
  if (newTags.length === 0)
    return

  if (importType.value === 'character') {
    for (const idx of selectedIndices.value) {
      const char = parsedCharacters.value[idx]
      if (char) {
        const existing = new Set(char.tags || [])
        for (const tag of newTags) existing.add(tag)
        char.tags = [...existing]
      }
    }
  }
  else {
    for (const idx of selectedIndices.value) {
      const scene = parsedScenes.value[idx]
      if (scene) {
        const existing = new Set(scene.tags || [])
        for (const tag of newTags) existing.add(tag)
        scene.tags = [...existing]
      }
    }
  }

  batchTagInput.value = ''
  showToast(t('batchImport.tagsApplied', { count: selectedIndices.value.size }), 'success')
}

async function batchDeleteSelected() {
  if (selectedIndices.value.size === 0)
    return

  await showAlert({
    header: t('batchImport.batchDeleteTitle'),
    message: t('batchImport.batchDeleteMessage', { count: selectedIndices.value.size }),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('common.delete'),
        role: 'destructive',
        handler: () => {
          const indices = [...selectedIndices.value].sort((a, b) => b - a)
          if (importType.value === 'character') {
            for (const idx of indices)
              parsedCharacters.value.splice(idx, 1)
          }
          else {
            for (const idx of indices)
              parsedScenes.value.splice(idx, 1)
          }
          selectedIndices.value = new Set()
          selectAll.value = false
        },
      },
    ],
  })
}

// --- Computed ---
const existingCharIds = computed(() => new Set(characters.value.map(c => c.id)))
const existingSceneIds = computed(() => new Set(scenes.value.map(s => s.id).filter(Boolean)))

const parsedItems = computed(() => {
  if (importType.value === 'character') {
    return parsedCharacters.value.map((char) => {
      const conflict = existingCharIds.value.has(char.id)
      return { id: char.id, name: char.name, tags: char.tags, conflict }
    })
  }
  else {
    return parsedScenes.value.map((scene) => {
      const conflict = existingSceneIds.value.has(scene.id)
      return { id: scene.id, name: scene.name || scene.id, tags: scene.tags, conflict }
    })
  }
})

const conflictCount = computed(() => parsedItems.value.filter(s => s.conflict).length)
const canImport = computed(() => parsedItems.value.length > 0 && !parseError.value)

// --- File input ---
async function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return

  fileName.value = file.name
  rawContent.value = await file.text()

  if (file.name.endsWith('.json'))
    importFormat.value = 'json'
  else if (file.name.endsWith('.csv'))
    importFormat.value = 'csv'

  parseContent()
}

function parseContent() {
  parseError.value = ''
  parsedCharacters.value = []
  parsedScenes.value = []
  selectedIndices.value = new Set()
  selectAll.value = false

  if (!rawContent.value.trim()) {
    parseError.value = t('batchImport.noContent')
    return
  }

  try {
    if (importFormat.value === 'csv') {
      if (importType.value === 'character')
        parseCSVCharacters()
      else
        parseCSVScenes()
    }
    else {
      if (importType.value === 'character')
        parseJSONCharacters()
      else
        parseJSONScenes()
    }
  }
  catch (e) {
    parseError.value = e instanceof Error ? e.message : String(e)
  }
}

function parseCSVCharacters() {
  const records = parseCSV(rawContent.value)
  if (records.length === 0) {
    parseError.value = t('batchImport.emptyFile')
    return
  }

  const headers = Object.keys(records[0])
  const validation = validateCharacterCSVHeaders(headers)
  if (!validation.valid) {
    parseError.value = t('batchImport.missingHeaders', { headers: validation.missingRequired.join(', ') })
    return
  }

  const chars: AdvCharacter[] = []
  for (const row of records) {
    const name = row.name?.trim()
    if (!name)
      continue

    const id = row.id?.trim() || nameToId(name)
    const char: AdvCharacter = { id, name }

    if (row.tags)
      char.tags = row.tags.split(';').map(t => t.trim()).filter(Boolean)
    if (row.aliases)
      char.aliases = row.aliases.split(';').map(a => a.trim()).filter(Boolean)
    if (row.personality)
      char.personality = row.personality
    if (row.appearance)
      char.appearance = row.appearance
    if (row.background)
      char.background = row.background
    if (row.concept)
      char.concept = row.concept
    if (row.speechStyle)
      char.speechStyle = row.speechStyle
    if (row.faction)
      char.faction = row.faction

    chars.push(char)
  }

  parsedCharacters.value = chars
}

function parseCSVScenes() {
  const records = parseCSV(rawContent.value)
  if (records.length === 0) {
    parseError.value = t('batchImport.emptyFile')
    return
  }

  const headers = Object.keys(records[0])
  if (!headers.includes('name') && !headers.includes('id')) {
    parseError.value = t('batchImport.missingHeaders', { headers: 'name or id' })
    return
  }

  const items: SceneFormData[] = []
  for (const row of records) {
    const name = (row.name || row.id || '').trim()
    if (!name)
      continue

    const id = row.id?.trim() || nameToId(name)
    const scene: SceneFormData = { id, name }

    if (row.description)
      scene.description = row.description
    if (row.imagePrompt)
      scene.imagePrompt = row.imagePrompt
    if (row.type && (row.type === 'image' || row.type === 'model'))
      scene.type = row.type
    if (row.tags)
      scene.tags = row.tags.split(';').map(t => t.trim()).filter(Boolean)
    if (row.linkedLocation)
      scene.linkedLocation = row.linkedLocation
    if (row.src)
      scene.src = row.src

    items.push(scene)
  }

  parsedScenes.value = items
}

function parseJSONCharacters() {
  const data = JSON.parse(rawContent.value)
  const arr = Array.isArray(data) ? data : [data]

  const chars: AdvCharacter[] = []
  for (const item of arr) {
    if (!item.name) {
      parseError.value = t('batchImport.missingName')
      return
    }
    const id = item.id || nameToId(item.name)
    chars.push({ ...item, id })
  }

  parsedCharacters.value = chars
}

function parseJSONScenes() {
  const data = JSON.parse(rawContent.value)
  const arr = Array.isArray(data) ? data : [data]

  const items: SceneFormData[] = []
  for (const item of arr) {
    if (!item.name && !item.id) {
      parseError.value = t('batchImport.missingName')
      return
    }
    const id = item.id || nameToId(item.name)
    items.push({ ...item, id, name: item.name || id })
  }

  parsedScenes.value = items
}

// --- Import ---
async function doImport() {
  const fs = getFs()
  if (!fs) {
    showToast(t('batchImport.noProject'), 'warning')
    return
  }

  isImporting.value = true
  importResults.value = []

  try {
    if (importType.value === 'character')
      await importCharacters(fs)
    else
      await importScenes(fs)

    await reload()
    showToast(t('batchImport.importComplete'), 'success')
  }
  finally {
    isImporting.value = false
  }
}

async function importCharacters(fs: any) {
  const occupiedIds = new Set(existingCharIds.value)

  for (const item of parsedItems.value) {
    const idx = parsedItems.value.indexOf(item)
    const character = parsedCharacters.value[idx]
    try {
      let finalId = character.id
      let status: 'created' | 'skipped' | 'overwritten' | 'renamed' = 'created'

      if (item.conflict) {
        if (conflictStrategy.value === 'skip') {
          importResults.value.push({ name: character.name, status: 'skipped' })
          continue
        }
        else if (conflictStrategy.value === 'rename') {
          let suffix = 2
          while (occupiedIds.has(`${character.id}-${suffix}`))
            suffix++
          finalId = `${character.id}-${suffix}`
          status = 'renamed'
        }
        else {
          status = 'overwritten'
        }
      }

      const charToWrite = { ...character, id: finalId }
      const content = stringifyCharacterMd(charToWrite)
      const filePath = `adv/characters/${finalId}.character.md`
      await fs.writeFile(filePath, content)

      occupiedIds.add(finalId)
      importResults.value.push({ name: character.name, status })
    }
    catch (err) {
      importResults.value.push({
        name: character.name,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
}

async function importScenes(fs: any) {
  const occupiedIds = new Set(existingSceneIds.value)

  for (let i = 0; i < parsedScenes.value.length; i++) {
    const scene = parsedScenes.value[i]
    const item = parsedItems.value[i]
    try {
      let finalId = scene.id
      let status: 'created' | 'skipped' | 'overwritten' | 'renamed' = 'created'

      if (item.conflict) {
        if (conflictStrategy.value === 'skip') {
          importResults.value.push({ name: scene.name || scene.id, status: 'skipped' })
          continue
        }
        else if (conflictStrategy.value === 'rename') {
          let suffix = 2
          while (occupiedIds.has(`${scene.id}-${suffix}`))
            suffix++
          finalId = `${scene.id}-${suffix}`
          status = 'renamed'
        }
        else {
          status = 'overwritten'
        }
      }

      const sceneToWrite = { ...scene, id: finalId }
      const content = stringifySceneMd(sceneToWrite)
      const filePath = `adv/scenes/${finalId}.md`
      await fs.writeFile(filePath, content)

      occupiedIds.add(finalId)
      importResults.value.push({ name: scene.name || scene.id, status })
    }
    catch (err) {
      importResults.value.push({
        name: scene.name || scene.id,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
}

function reset() {
  rawContent.value = ''
  fileName.value = ''
  parsedCharacters.value = []
  parsedScenes.value = []
  parseError.value = ''
  importResults.value = []
  selectedIndices.value = new Set()
  selectAll.value = false
  batchTagInput.value = ''
}
</script>

<template>
  <LayoutPage :title="t('batchImport.title')" show-back-button default-href="/tabs/workspace/characters">
    <!-- Import type selector -->
    <div class="batch-section">
      <SSegment
        :model-value="importType"
        :items="importTypeItems"
        class="batch-segment"
        @update:model-value="handleImportTypeChange"
      />
    </div>

    <!-- Format selector -->
    <div class="batch-section batch-section--horizontal">
      <SSegment
        :model-value="importFormat"
        :items="importFormatItems"
        class="batch-segment"
        @update:model-value="handleImportFormatChange"
      />
    </div>

    <!-- File upload area -->
    <div class="batch-section">
      <label class="upload-area">
        <input
          type="file"
          :accept="importFormat === 'csv' ? '.csv' : '.json'"
          style="display: none"
          @change="handleFileSelect"
        >
        <SIcon :icon="studioIcons.cloudUpload" :size="36" class="upload-area__icon" />
        <p v-if="!fileName" class="upload-area__text upload-area__text--muted">
          {{ t('batchImport.selectFile') }}
        </p>
        <p v-else class="upload-area__text">
          <SIcon :icon="studioIcons.documentText" /> {{ fileName }}
        </p>
      </label>
    </div>

    <!-- Parse error -->
    <div v-if="parseError" class="batch-section">
      <p class="parse-error" role="alert">
        <SIcon :icon="studioIcons.alertCircle" />
        <span>{{ parseError }}</span>
      </p>
    </div>

    <!-- Preview list -->
    <div v-if="parsedItems.length > 0" class="batch-section batch-section--horizontal">
      <h3 class="batch-heading">
        <span>{{ t('batchImport.preview') }} ({{ parsedItems.length }})</span>
        <SChip v-if="conflictCount > 0" variant="gold">
          {{ t('batchImport.conflicts', { count: conflictCount }) }}
        </SChip>
      </h3>

      <!-- Batch operations bar -->
      <div class="batch-ops">
        <label class="batch-ops__select-all">
          <input type="checkbox" :checked="selectAll" @change="toggleSelectAll">
          {{ t('batchImport.selectAll') }}
        </label>
        <div v-if="selectedIndices.size > 0" class="batch-ops__actions">
          <div class="batch-ops__tag-input">
            <SInput
              v-model="batchTagInput"
              :placeholder="t('batchImport.batchTagPlaceholder')"
              size="sm"
              class="batch-tag-field"
            />
            <SButton size="sm" variant="outline" :disabled="!batchTagInput.trim()" @click="applyBatchTags">
              <SIcon :icon="studioIcons.pricetag" />
              {{ t('batchImport.applyTags') }}
            </SButton>
          </div>
          <SButton size="sm" variant="danger" @click="batchDeleteSelected">
            <SIcon :icon="studioIcons.trash" />
            {{ t('batchImport.deleteSelected', { count: selectedIndices.size }) }}
          </SButton>
        </div>
      </div>

      <SList class="batch-list">
        <div v-for="(item, idx) in parsedItems" :key="idx" class="batch-row" role="listitem">
          <input
            type="checkbox"
            :checked="selectedIndices.has(idx)"
            @change="toggleSelect(idx)"
          >
          <SIcon
            :icon="item.conflict ? studioIcons.warning : studioIcons.checkmarkCircle"
            class="batch-row__status-icon"
            :class="item.conflict ? 'batch-row__status-icon--warning' : 'batch-row__status-icon--success'"
          />
          <div class="batch-row__body">
            <div class="batch-row__title">
              {{ item.name }}
            </div>
            <div class="batch-row__meta">
              ID: {{ item.id }}
            </div>
            <div v-if="item.tags?.length" class="batch-row__meta">
              {{ item.tags.join(', ') }}
            </div>
          </div>
          <SChip v-if="item.conflict" variant="gold">
            {{ t('batchImport.duplicate') }}
          </SChip>
        </div>
      </SList>
    </div>

    <!-- Conflict strategy -->
    <div v-if="conflictCount > 0" class="batch-section">
      <h4 class="batch-subheading">
        {{ t('batchImport.conflictStrategy') }}
      </h4>
      <SRadioGroup
        :model-value="conflictStrategy"
        :options="conflictStrategyOptions"
        @update:model-value="handleConflictStrategyChange"
      />
    </div>

    <!-- Import results -->
    <div v-if="importResults.length > 0" class="batch-section">
      <h4 class="batch-subheading">
        {{ t('batchImport.results') }}
      </h4>
      <SList class="batch-list">
        <div v-for="(result, idx) in importResults" :key="idx" class="batch-row" role="listitem">
          <SIcon
            :icon="result.status === 'error' ? studioIcons.alertCircle : studioIcons.checkmarkCircle"
            class="batch-row__status-icon"
            :class="result.status === 'error' ? 'batch-row__status-icon--danger' : result.status === 'skipped' ? 'batch-row__status-icon--muted' : 'batch-row__status-icon--success'"
          />
          <div class="batch-row__body">
            <div class="batch-row__title">
              {{ result.name }}
            </div>
            <div class="batch-row__meta">
              {{ t(`batchImport.status_${result.status}`) }}
            </div>
            <div v-if="result.error" class="batch-row__error">
              {{ result.error }}
            </div>
          </div>
        </div>
      </SList>
    </div>

    <!-- Action buttons -->
    <div class="batch-section batch-actions">
      <SButton
        block
        :disabled="!canImport || isImporting"
        :loading="isImporting"
        @click="doImport"
      >
        {{ isImporting ? t('batchImport.importing') : t('batchImport.importButton', { count: parsedItems.length }) }}
      </SButton>
      <SButton
        v-if="importResults.length > 0"
        block
        variant="outline"
        @click="reset"
      >
        {{ t('batchImport.reset') }}
      </SButton>
    </div>
  </LayoutPage>
</template>

<style scoped>
.batch-section {
  padding: var(--adv-space-md);
}

.batch-section--horizontal {
  padding: 0 var(--adv-space-md);
}

.batch-segment {
  display: flex;
  width: 100%;
}

.batch-heading {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  margin: var(--adv-space-sm) 0;
  font-size: var(--adv-font-subtitle);
  font-weight: 700;
  color: var(--adv-text-primary);
}

.batch-subheading {
  margin: 0 0 var(--adv-space-sm);
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.upload-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--adv-space-sm);
  min-height: 120px;
  border: 2px dashed var(--adv-border);
  border-radius: var(--adv-radius-md);
  cursor: pointer;
  padding: var(--adv-space-md);
  transition: border-color var(--adv-duration-fast) var(--adv-ease-default);
}

.upload-area:hover {
  border-color: var(--adv-primary);
}

.upload-area__icon {
  color: var(--adv-text-tertiary);
}

.upload-area__text {
  display: inline-flex;
  align-items: center;
  gap: var(--adv-space-xs);
  margin: 0;
  text-align: center;
  color: var(--adv-text-primary);
  font-size: var(--adv-font-body-sm);
}

.upload-area__text--muted {
  color: var(--adv-text-secondary);
}

.parse-error {
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
  margin: 0;
  color: var(--adv-danger);
  font-size: var(--adv-font-body-sm);
}

.batch-ops {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--adv-border-subtle);
}

.batch-ops__select-all {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--adv-font-body-sm);
  cursor: pointer;
}

.batch-ops__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.batch-ops__tag-input {
  display: flex;
  align-items: center;
  gap: 8px;
}

.batch-tag-field {
  flex: 1;
}

.batch-list {
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-md);
  overflow: hidden;
}

.batch-row {
  display: flex;
  align-items: center;
  gap: var(--adv-space-sm);
  padding: 12px 14px;
}

.batch-row__status-icon {
  flex-shrink: 0;
  font-size: var(--adv-font-icon-sm);
}

.batch-row__status-icon--warning {
  color: var(--adv-warning);
}

.batch-row__status-icon--success {
  color: var(--adv-success);
}

.batch-row__status-icon--danger {
  color: var(--adv-danger);
}

.batch-row__status-icon--muted {
  color: var(--adv-text-tertiary);
}

.batch-row__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.batch-row__title {
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.batch-row__meta {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
}

.batch-row__error {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-danger);
}

.batch-actions {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
}
</style>
