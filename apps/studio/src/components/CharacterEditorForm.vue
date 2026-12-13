<script setup lang="ts">
import type { AdvCharacter, AdvCharacterRelationship } from '@advjs/types'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { showToast } from '../composables/useStudioOverlay'
import { getCharacterInitials, getValidAvatarUrl } from '../utils/chatUtils'
import VoiceProfileFields from './audio/VoiceProfileFields.vue'
import CharacterAttributesPanel from './CharacterAttributesPanel.vue'
import RelationshipEditor from './RelationshipEditor.vue'
import TagsInput from './TagsInput.vue'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SFormField from './ui/SFormField.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SListItem from './ui/SListItem.vue'
import SSelect from './ui/SSelect.vue'
import STextarea from './ui/STextarea.vue'

defineProps<{
  characters?: AdvCharacter[]
  voiceDesignBusy?: boolean
}>()
const emit = defineEmits<{ voiceDesign: [] }>()

const AUTO_LANGUAGE = '__auto__'

const { t } = useI18n()
const model = defineModel<AdvCharacter>({ required: true })

const languageOptions = computed(() => [
  { value: AUTO_LANGUAGE, label: t('contentEditor.languageAuto') },
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
])

function updateField<K extends keyof AdvCharacter>(field: K, value: AdvCharacter[K]) {
  model.value = { ...model.value, [field]: value }
}

// --- Avatar ---
const avatarInputRef = ref<HTMLInputElement>()

const avatarPreviewUrl = computed(() => getValidAvatarUrl(model.value.avatar))

const avatarInitials = computed(() => getCharacterInitials(model.value.name || model.value.id))

function triggerAvatarUpload() {
  avatarInputRef.value?.click()
}

const MAX_IMAGE_SIZE = 5 * 1024 * 1024 // 5MB

function handleAvatarFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  if (file.size > MAX_IMAGE_SIZE) {
    showToast({
      message: t('contentEditor.imageTooLarge'),
      duration: 2500,
      position: 'top',
      color: 'warning',
    })
    input.value = ''
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    updateField('avatar', reader.result as string)
  }
  reader.readAsDataURL(file)
  input.value = ''
}

function removeAvatar() {
  const updated = { ...model.value }
  delete updated.avatar
  model.value = updated
}

// --- Tachie ---
const showAddTachie = ref(false)
const newTachieName = ref('')
const newTachieDesc = ref('')
const tachieInputRef = ref<HTMLInputElement>()
const pendingTachieFile = ref<{ name: string, dataUri: string } | null>(null)

const tachieEntries = computed(() => {
  const tachies = model.value.tachies
  if (!tachies)
    return []
  return Object.entries(tachies).map(([name, tachie]) => ({ name, ...tachie }))
})

function triggerTachieUpload() {
  tachieInputRef.value?.click()
}

function handleTachieFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  if (file.size > MAX_IMAGE_SIZE) {
    showToast({
      message: t('contentEditor.imageTooLarge'),
      duration: 2500,
      position: 'top',
      color: 'warning',
    })
    input.value = ''
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    pendingTachieFile.value = { name: file.name, dataUri: reader.result as string }
  }
  reader.readAsDataURL(file)
  input.value = ''
}

function addTachie() {
  const name = newTachieName.value.trim()
  if (!name || !pendingTachieFile.value)
    return
  const tachies = { ...(model.value.tachies || {}) }
  tachies[name] = {
    src: pendingTachieFile.value.dataUri,
    description: newTachieDesc.value.trim() || undefined,
  }
  updateField('tachies', tachies)
  newTachieName.value = ''
  newTachieDesc.value = ''
  pendingTachieFile.value = null
  showAddTachie.value = false
}

function removeTachie(name: string) {
  const tachies = { ...(model.value.tachies || {}) }
  delete tachies[name]
  const updated = { ...model.value }
  if (Object.keys(tachies).length > 0)
    updated.tachies = tachies
  else
    delete updated.tachies
  model.value = updated
}

// Image generation is intentionally external until a managed image capability exists.
async function copyImagePrompt() {
  const appearance = model.value.appearance || model.value.name || ''
  if (!appearance) {
    showToast({
      message: t('contentEditor.fillAppearanceFirst'),
      duration: 2000,
      position: 'top',
      color: 'warning',
    })
    return
  }

  const prompt = `character portrait of ${model.value.name}: ${appearance}, anime style, high quality, detailed`
  await navigator.clipboard.writeText(prompt)
  showToast({
    message: t('contentEditor.imagePromptCopied'),
    duration: 1500,
    position: 'top',
    color: 'success',
  })
}
</script>

<template>
  <div class="cef">
    <!-- ═══ Hero: Avatar + Name ═══ -->
    <div class="cef-hero">
      <button class="cef-avatar" type="button" :aria-label="t('contentEditor.uploadAvatar')" @click="triggerAvatarUpload">
        <img v-if="avatarPreviewUrl" :src="avatarPreviewUrl" class="cef-avatar__img" alt="">
        <span v-else class="cef-avatar__initials">{{ avatarInitials }}</span>
        <!-- Camera badge -->
        <div class="cef-avatar__badge">
          <SIcon :icon="studioIcons.image" />
        </div>
      </button>

      <div class="cef-hero__actions">
        <SButton variant="outline" size="sm" class="cef-btn" @click="triggerAvatarUpload">
          <SIcon :icon="studioIcons.image" />
          {{ t('contentEditor.uploadAvatar') }}
        </SButton>
        <SButton variant="outline" size="sm" class="cef-btn cef-btn--ai" @click="copyImagePrompt">
          <SIcon :icon="studioIcons.sparkles" />
          {{ t('contentEditor.aiImagePrompt') }}
        </SButton>
        <SButton v-if="model.avatar" variant="ghost" size="sm" class="cef-btn--remove" :aria-label="t('common.delete')" @click="removeAvatar">
          <SIcon :icon="studioIcons.closeCircle" />
        </SButton>
      </div>
      <input ref="avatarInputRef" type="file" accept="image/*" hidden @change="handleAvatarFile">
    </div>

    <!-- ═══ Section: Identity ═══ -->
    <div class="cef-section">
      <SListHeader class="cef-section__header">
        <span>{{ t('contentEditor.basicInfo') }}</span>
      </SListHeader>
      <SList class="cef-list">
        <SListItem :interactive="false">
          <SFormField
            class="cef-field"
            :label="t('contentEditor.characterId')"
            :hint="t('contentEditor.characterIdHelper')"
          >
            <SInput
              :model-value="model.id"
              :placeholder="t('contentEditor.characterIdPlaceholder')"
              @update:model-value="updateField('id', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.characterName')">
            <SInput
              :model-value="model.name"
              :placeholder="t('contentEditor.characterNamePlaceholder')"
              @update:model-value="updateField('name', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.aliases')">
            <TagsInput
              :model-value="model.aliases || []"
              :placeholder="t('contentEditor.aliasesPlaceholder')"
              @update:model-value="updateField('aliases', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.faction')">
            <SInput
              :model-value="model.faction || ''"
              :placeholder="t('contentEditor.factionPlaceholder')"
              @update:model-value="updateField('faction', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.tags')">
            <TagsInput
              :model-value="model.tags || []"
              :placeholder="t('contentEditor.tagsPlaceholder')"
              @update:model-value="updateField('tags', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.language')">
            <SSelect
              :model-value="model.language || AUTO_LANGUAGE"
              :options="languageOptions"
              :placeholder="t('contentEditor.languageAuto')"
              @update:model-value="updateField('language', ($event === AUTO_LANGUAGE ? undefined : $event) as any)"
            />
          </SFormField>
        </SListItem>
      </SList>
    </div>

    <!-- ═══ Section: Descriptions ═══ -->
    <div class="cef-section">
      <SListHeader class="cef-section__header">
        <span>{{ t('contentEditor.description') }}</span>
      </SListHeader>
      <SList class="cef-list">
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.appearance')">
            <STextarea
              :model-value="model.appearance || ''"
              :placeholder="t('contentEditor.appearancePlaceholder')"
              :auto-grow="true"
              :rows="3"
              @update:model-value="updateField('appearance', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.personality')">
            <STextarea
              :model-value="model.personality || ''"
              :placeholder="t('contentEditor.personalityPlaceholder')"
              :auto-grow="true"
              :rows="3"
              @update:model-value="updateField('personality', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.background')">
            <STextarea
              :model-value="model.background || ''"
              :placeholder="t('contentEditor.backgroundPlaceholder')"
              :auto-grow="true"
              :rows="3"
              @update:model-value="updateField('background', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.concept')">
            <STextarea
              :model-value="model.concept || ''"
              :placeholder="t('contentEditor.conceptPlaceholder')"
              :auto-grow="true"
              :rows="2"
              @update:model-value="updateField('concept', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.speechStyle')">
            <STextarea
              :model-value="model.speechStyle || ''"
              :placeholder="t('contentEditor.speechStylePlaceholder')"
              :auto-grow="true"
              :rows="2"
              @update:model-value="updateField('speechStyle', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.knowledgeDomain')">
            <SInput
              :model-value="model.knowledgeDomain || ''"
              :placeholder="t('contentEditor.knowledgeDomainPlaceholder')"
              @update:model-value="updateField('knowledgeDomain', $event)"
            />
          </SFormField>
        </SListItem>
        <SListItem :interactive="false">
          <SFormField class="cef-field" :label="t('contentEditor.expertisePrompt')">
            <STextarea
              :model-value="model.expertisePrompt || ''"
              :placeholder="t('contentEditor.expertisePromptPlaceholder')"
              :auto-grow="true"
              :rows="3"
              @update:model-value="updateField('expertisePrompt', $event)"
            />
          </SFormField>
        </SListItem>
      </SList>
    </div>

    <!-- ═══ Section: Structured Attributes (optional) ═══ -->
    <CharacterAttributesPanel v-model="model" />

    <!-- ═══ Section: Sprites / Tachies ═══ -->
    <div class="cef-section">
      <SListHeader class="cef-section__header">
        <span>{{ t('contentEditor.tachies') }}</span>
        <SButton variant="icon" size="sm" :aria-label="t('contentEditor.addTachie')" @click="showAddTachie = !showAddTachie">
          <SIcon :icon="studioIcons.add" />
        </SButton>
      </SListHeader>

      <!-- Tachie grid -->
      <TransitionGroup v-if="tachieEntries.length" name="cef-card" tag="div" class="cef-tachie-grid">
        <div v-for="tachie in tachieEntries" :key="tachie.name" class="cef-tachie">
          <div class="cef-tachie__preview">
            <img
              v-if="tachie.src.startsWith('data:') || tachie.src.startsWith('http') || tachie.src.startsWith('blob:')"
              :src="tachie.src"
              :alt="tachie.name"
              loading="lazy"
            >
            <SIcon v-else :icon="studioIcons.image" class="cef-tachie__placeholder-icon" />
          </div>
          <div class="cef-tachie__meta">
            <span class="cef-tachie__name">{{ tachie.name }}</span>
            <span v-if="tachie.description" class="cef-tachie__desc">{{ tachie.description }}</span>
          </div>
          <button type="button" class="cef-tachie__delete" :aria-label="`Delete ${tachie.name}`" @click="removeTachie(tachie.name)">
            <SIcon :icon="studioIcons.trash" />
          </button>
        </div>
      </TransitionGroup>

      <!-- Empty state -->
      <div v-else class="cef-tachie-empty">
        <SIcon :icon="studioIcons.image" class="cef-tachie-empty__icon" />
        <p class="cef-tachie-empty__text">
          {{ t('contentEditor.noTachies') }}
        </p>
      </div>

      <!-- Add tachie panel (animated) -->
      <Transition name="cef-slide">
        <div v-if="showAddTachie" class="cef-tachie-add">
          <SList class="cef-list">
            <SListItem :interactive="false">
              <SFormField class="cef-field" :label="t('contentEditor.tachieName')">
                <SInput
                  v-model="newTachieName"
                  :placeholder="t('contentEditor.tachieNamePlaceholder')"
                />
              </SFormField>
            </SListItem>
            <SListItem :interactive="false">
              <SFormField class="cef-field" :label="t('contentEditor.tachieDesc')">
                <SInput
                  v-model="newTachieDesc"
                  :placeholder="t('contentEditor.tachieDescPlaceholder')"
                />
              </SFormField>
            </SListItem>
          </SList>

          <!-- Preview of pending image -->
          <div v-if="pendingTachieFile" class="cef-tachie-add__preview">
            <img :src="pendingTachieFile.dataUri" :alt="pendingTachieFile.name">
          </div>

          <div class="cef-tachie-add__bar">
            <SButton variant="outline" size="sm" class="cef-btn" @click="triggerTachieUpload">
              <SIcon :icon="studioIcons.image" />
              {{ pendingTachieFile ? pendingTachieFile.name : t('contentEditor.selectImage') }}
            </SButton>
            <SButton variant="primary" size="sm" :disabled="!newTachieName.trim() || !pendingTachieFile" @click="addTachie">
              <SIcon :icon="studioIcons.add" />
              {{ t('contentEditor.addTachie') }}
            </SButton>
          </div>
          <input ref="tachieInputRef" type="file" accept="image/*" hidden @change="handleTachieFile">
        </div>
      </Transition>
    </div>

    <!-- ═══ Section: Voice Profile ═══ -->
    <div class="cef-section">
      <SListHeader class="cef-section__header">
        <span>{{ t('audioProfiles.characterTitle') }}</span>
      </SListHeader>
      <div class="cef-relationships">
        <SButton size="lg" variant="outline" :disabled="voiceDesignBusy || !model.id || !model.name" @click="emit('voiceDesign')">
          {{ t('voiceWorkflow.saveAndDesign') }}
        </SButton>
        <VoiceProfileFields :model-value="model.voiceProfile" @update:model-value="updateField('voiceProfile', $event)" />
      </div>
    </div>

    <!-- ═══ Section: Relationships ═══ -->
    <div class="cef-section">
      <SListHeader class="cef-section__header">
        <span>{{ t('contentEditor.relationships') }}</span>
      </SListHeader>
      <div class="cef-relationships">
        <RelationshipEditor
          :model-value="model.relationships || []"
          :characters="characters"
          :current-character-id="model.id"
          @update:model-value="updateField('relationships', $event as AdvCharacterRelationship[])"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── Layout ── */
.cef {
  padding-bottom: env(safe-area-inset-bottom, var(--adv-space-lg));
}

.cef-section {
  margin-bottom: var(--adv-space-sm);
}

.cef-section__header {
  color: var(--adv-text-primary);
  font-weight: 700;
  font-size: var(--adv-font-body-sm);
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.cef-list {
  background: transparent;
}

.cef-field {
  width: 100%;
}

.cef-field :deep(.s-form-field__control > *) {
  flex: 1;
  min-width: 0;
  width: 100%;
}

.cef-relationships {
  padding: 0 var(--adv-space-md);
}

/* ── Buttons ── */
.cef-btn {
  border-radius: var(--adv-radius-md);
  font-weight: 500;
  min-height: 36px;
}

.cef-btn--ai {
  color: var(--adv-primary);
  border-color: rgba(59, 130, 246, 0.3);
}

.cef-btn--remove {
  color: var(--adv-danger);
  min-width: 44px;
  min-height: 44px;
}

.cef-btn--remove:hover:not(:disabled) {
  background: var(--adv-danger-light);
  color: var(--adv-danger);
}

/* ── Hero: Avatar + Actions ── */
.cef-hero {
  display: flex;
  align-items: center;
  gap: var(--adv-space-md);
  padding: var(--adv-space-lg) var(--adv-space-md);
  background: var(--adv-gradient-surface, linear-gradient(to bottom, var(--adv-surface-card), transparent));
  border-bottom: 1px solid var(--adv-border-subtle);
}

.cef-avatar {
  position: relative;
  width: 88px;
  height: 88px;
  border-radius: 50%;
  overflow: hidden;
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.15), rgba(99, 102, 241, 0.1));
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  border: 3px solid var(--adv-border-subtle);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
  -webkit-tap-highlight-color: transparent;
  padding: 0;
  outline: none;
}

.cef-avatar:focus-visible {
  border-color: var(--adv-primary);
  box-shadow: 0 0 0 3px rgba(var(--adv-primary-rgb), 0.3);
}

.cef-avatar:active {
  transform: scale(0.96);
}

.cef-avatar__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cef-avatar__initials {
  font-size: var(--adv-font-display);
  font-weight: 800;
  color: var(--adv-primary);
  text-transform: uppercase;
  letter-spacing: -0.02em;
}

.cef-avatar__badge {
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--adv-primary);
  color: var(--adv-on-primary, #ffffff);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--adv-font-body-sm);
  border: 2px solid var(--adv-surface-card);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
}

.cef-avatar__loading {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
}

.cef-hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.cef-tachie-empty__text {
  margin: 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
}

/* ── Tachie Grid ── */
.cef-tachie-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--adv-space-sm);
  padding: var(--adv-space-xs) var(--adv-space-md);
}

.cef-tachie {
  position: relative;
  border-radius: var(--adv-radius-lg);
  border: 1px solid var(--adv-border-subtle);
  overflow: hidden;
  background: var(--adv-surface-card);
  transition:
    box-shadow 0.2s ease,
    transform 0.15s ease;
}

.cef-tachie:active {
  transform: scale(0.97);
}

.cef-tachie__preview {
  width: 100%;
  aspect-ratio: 3 / 4;
  background: var(--adv-surface-elevated);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.cef-tachie__preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cef-tachie__placeholder-icon {
  font-size: var(--adv-font-display);
  color: var(--adv-text-tertiary);
  opacity: 0.5;
}

.cef-tachie__meta {
  padding: 8px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cef-tachie__name {
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-primary);
  line-height: 1.3;
}

.cef-tachie__desc {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 44×44 touch target */
.cef-tachie__delete {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: none;
  padding: 0;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(4px);
  color: white;
  font-size: var(--adv-font-subtitle);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
  -webkit-tap-highlight-color: transparent;
}

.cef-tachie:hover .cef-tachie__delete,
.cef-tachie:focus-within .cef-tachie__delete {
  opacity: 1;
}

/* Always show on touch devices */
@media (hover: none) {
  .cef-tachie__delete {
    opacity: 0.8;
  }
}

/* Tachie empty state */
.cef-tachie-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--adv-space-sm);
  padding: var(--adv-space-xl) var(--adv-space-md);
  color: var(--adv-text-tertiary);
}

.cef-tachie-empty__icon {
  font-size: var(--adv-font-display-lg);
  opacity: 0.3;
}

/* Add tachie panel */
.cef-tachie-add {
  margin: var(--adv-space-sm) var(--adv-space-md);
  border: 2px dashed var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg);
  padding: var(--adv-space-sm);
  background: var(--adv-surface-card);
}

.cef-tachie-add__preview {
  width: 80px;
  height: 107px;
  border-radius: var(--adv-radius-md);
  overflow: hidden;
  margin: var(--adv-space-sm) auto;
  border: 1px solid var(--adv-border-subtle);
}

.cef-tachie-add__preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cef-tachie-add__bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
  padding-top: var(--adv-space-sm);
}

/* ── Transitions ── */
.cef-fade-enter-active,
.cef-fade-leave-active {
  transition: opacity 0.2s ease;
}
.cef-fade-enter-from,
.cef-fade-leave-to {
  opacity: 0;
}

.cef-slide-enter-active {
  transition: all 0.25s ease-out;
}
.cef-slide-leave-active {
  transition: all 0.2s ease-in;
}
.cef-slide-enter-from {
  opacity: 0;
  transform: translateY(-8px);
  max-height: 0;
}
.cef-slide-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.cef-card-enter-active {
  transition: all 0.25s ease-out;
}
.cef-card-leave-active {
  transition: all 0.2s ease-in;
  position: absolute;
}
.cef-card-enter-from {
  opacity: 0;
  transform: scale(0.9);
}
.cef-card-leave-to {
  opacity: 0;
  transform: scale(0.9);
}
.cef-card-move {
  transition: transform 0.25s ease;
}

/* ── Responsive ── */
@media (max-width: 375px) {
  .cef-hero {
    flex-direction: column;
    text-align: center;
  }

  .cef-hero__actions {
    justify-content: center;
  }

  .cef-tachie-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

/* ── Reduced motion ── */
@media (prefers-reduced-motion: reduce) {
  .cef-avatar,
  .cef-tachie,
  .cef-tachie__delete {
    transition: none;
  }

  .cef-fade-enter-active,
  .cef-fade-leave-active,
  .cef-slide-enter-active,
  .cef-slide-leave-active,
  .cef-card-enter-active,
  .cef-card-leave-active,
  .cef-card-move {
    transition: none;
  }
}
</style>
