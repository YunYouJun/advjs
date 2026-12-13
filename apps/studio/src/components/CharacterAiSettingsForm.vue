<script setup lang="ts">
import type { CharacterAiOverride } from '../utils/resolveAiConfig'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AI_PROVIDERS, useAiSettingsStore } from '../stores/useAiSettingsStore'
import { listTtsProviders } from '../utils/ttsClient'
import SButton from './ui/SButton.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SListItem from './ui/SListItem.vue'
import SSelect from './ui/SSelect.vue'
import SToggle from './ui/SToggle.vue'

const props = defineProps<{
  characterId: string
  characterName: string
  override?: CharacterAiOverride
}>()

const emit = defineEmits<{
  save: [config: CharacterAiOverride | undefined]
}>()

const GLOBAL_OPTION = '__global__'

const { t } = useI18n()
const aiSettings = useAiSettingsStore()

const useCustom = ref(!!props.override)
const providerId = ref(props.override?.providerId ?? '')
const model = ref(props.override?.model ?? '')
const temperature = ref(props.override?.temperature ?? aiSettings.config.temperature)
const maxTokens = ref(props.override?.maxTokens ?? aiSettings.config.maxTokens)

// TTS override fields
const ttsProvider = ref(props.override?.ttsProvider ?? '')
const ttsVoice = ref(props.override?.ttsVoice ?? '')
const ttsModel = ref(props.override?.ttsModel ?? '')
const ttsSpeed = ref(props.override?.ttsSpeed ?? aiSettings.config.ttsSpeed)

// Reset form when override prop changes
watch(() => props.override, (val) => {
  useCustom.value = !!val
  providerId.value = val?.providerId ?? ''
  model.value = val?.model ?? ''
  temperature.value = val?.temperature ?? aiSettings.config.temperature
  maxTokens.value = val?.maxTokens ?? aiSettings.config.maxTokens
  ttsProvider.value = val?.ttsProvider ?? ''
  ttsVoice.value = val?.ttsVoice ?? ''
  ttsModel.value = val?.ttsModel ?? ''
  ttsSpeed.value = val?.ttsSpeed ?? aiSettings.config.ttsSpeed
})

const selectableProviders = computed(() => {
  return AI_PROVIDERS.filter(p => p.id !== 'custom')
})

const availableModels = computed(() => {
  const pid = providerId.value || aiSettings.config.providerId
  const provider = AI_PROVIDERS.find(p => p.id === pid)
  return provider?.models ?? []
})

const providerOptions = computed(() => [
  { value: GLOBAL_OPTION, label: t('world.aiUseGlobal', { value: aiSettings.currentProvider.name }) },
  ...selectableProviders.value.map(provider => ({ value: provider.id, label: provider.name })),
])

const modelOptions = computed(() => [
  { value: GLOBAL_OPTION, label: t('world.aiUseGlobal', { value: aiSettings.effectiveModel }) },
  ...availableModels.value.map(m => ({ value: m, label: m })),
])

const effectiveProvider = computed(() => {
  return providerId.value || aiSettings.config.providerId
})

const effectiveModel = computed(() => {
  return model.value || aiSettings.effectiveModel
})

// TTS computed
const ttsProviders = computed(() => listTtsProviders())

const effectiveTtsProvider = computed(() => {
  const pid = ttsProvider.value || aiSettings.config.ttsProvider
  return ttsProviders.value.find(p => p.id === pid)
})

const availableTtsVoices = computed(() => {
  return effectiveTtsProvider.value?.voices ?? []
})

const availableTtsModels = computed(() => {
  return effectiveTtsProvider.value?.models ?? []
})

const ttsProviderOptions = computed(() => [
  { value: GLOBAL_OPTION, label: t('world.aiUseGlobal', { value: aiSettings.config.ttsProvider }) },
  ...ttsProviders.value.map(tp => ({ value: tp.id, label: tp.name })),
])

const ttsVoiceOptions = computed(() => [
  { value: GLOBAL_OPTION, label: t('world.aiUseGlobal', { value: aiSettings.config.ttsVoice || '-' }) },
  ...availableTtsVoices.value.map(voice => ({ value: voice, label: voice })),
])

const ttsModelOptions = computed(() => [
  { value: GLOBAL_OPTION, label: t('world.aiUseGlobal', { value: aiSettings.config.ttsModel || '-' }) },
  ...availableTtsModels.value.map(m => ({ value: m, label: m })),
])

const effectiveTtsVoiceLabel = computed(() => {
  return ttsVoice.value || aiSettings.config.ttsVoice || '-'
})

function onMaxTokensUpdate(val: string) {
  const parsed = Number(val)
  if (Number.isFinite(parsed))
    maxTokens.value = parsed
}

function handleSave() {
  if (!useCustom.value) {
    emit('save', undefined)
    return
  }

  const config: CharacterAiOverride = {}

  // Only include fields that differ from global
  if (providerId.value && providerId.value !== aiSettings.config.providerId)
    config.providerId = providerId.value

  if (model.value && model.value !== aiSettings.effectiveModel)
    config.model = model.value

  if (temperature.value !== aiSettings.config.temperature)
    config.temperature = temperature.value

  if (maxTokens.value !== aiSettings.config.maxTokens)
    config.maxTokens = maxTokens.value

  // TTS override fields — only include if different from global
  if (ttsProvider.value && ttsProvider.value !== aiSettings.config.ttsProvider)
    config.ttsProvider = ttsProvider.value

  if (ttsVoice.value && ttsVoice.value !== aiSettings.config.ttsVoice)
    config.ttsVoice = ttsVoice.value

  if (ttsModel.value && ttsModel.value !== aiSettings.config.ttsModel)
    config.ttsModel = ttsModel.value

  if (ttsSpeed.value !== aiSettings.config.ttsSpeed)
    config.ttsSpeed = ttsSpeed.value

  // If all fields match global, treat as no override
  if (Object.keys(config).length === 0) {
    emit('save', undefined)
    return
  }

  emit('save', config)
}

function handleToggle(val: boolean) {
  useCustom.value = val
  if (!val)
    handleSave()
}
</script>

<template>
  <div class="char-ai-settings">
    <SList :inset="true">
      <SListHeader>
        <span>{{ t('world.aiSettings') }}</span>
      </SListHeader>

      <!-- Toggle custom settings -->
      <SListItem :interactive="false">
        <div class="char-ai-settings__row">
          <span class="char-ai-settings__row-label">{{ t('world.aiCustomSettings') }}</span>
          <SToggle
            :model-value="useCustom"
            :aria-label="t('world.aiCustomSettings')"
            @update:model-value="handleToggle"
          />
        </div>
      </SListItem>

      <template v-if="useCustom">
        <!-- Provider -->
        <SListItem :interactive="false">
          <div class="char-ai-settings__row">
            <span class="char-ai-settings__row-label">{{ t('world.aiProvider') }}</span>
            <SSelect
              size="sm"
              class="char-ai-settings__control"
              :model-value="providerId || GLOBAL_OPTION"
              :options="providerOptions"
              :placeholder="t('world.aiUseGlobal', { value: aiSettings.currentProvider.name })"
              @update:model-value="providerId = $event === GLOBAL_OPTION ? '' : $event"
            />
          </div>
        </SListItem>

        <!-- Model -->
        <SListItem :interactive="false">
          <div class="char-ai-settings__row">
            <span class="char-ai-settings__row-label">{{ t('world.aiModel') }}</span>
            <SSelect
              size="sm"
              class="char-ai-settings__control"
              :model-value="model || GLOBAL_OPTION"
              :options="modelOptions"
              :placeholder="t('world.aiUseGlobal', { value: aiSettings.effectiveModel })"
              @update:model-value="model = $event === GLOBAL_OPTION ? '' : $event"
            />
          </div>
        </SListItem>

        <!-- Temperature -->
        <SListItem :interactive="false">
          <div class="char-ai-settings__range-row">
            <div class="char-ai-settings__range-header">
              <span class="char-ai-settings__row-label">{{ t('world.aiTemperature') }}</span>
              <span class="char-ai-settings__range-value">{{ temperature.toFixed(1) }}</span>
            </div>
            <input
              type="range"
              class="char-ai-settings__range"
              :value="temperature"
              :min="0"
              :max="2"
              :step="0.1"
              :aria-label="t('world.aiTemperature')"
              @input="temperature = Number(($event.target as HTMLInputElement).value)"
            >
          </div>
        </SListItem>

        <!-- Max Tokens -->
        <SListItem :interactive="false">
          <div class="char-ai-settings__row">
            <span class="char-ai-settings__row-label">{{ t('world.aiMaxTokens') }}</span>
            <SInput
              size="sm"
              type="number"
              class="char-ai-settings__number"
              :model-value="maxTokens"
              :placeholder="String(aiSettings.config.maxTokens)"
              @update:model-value="onMaxTokensUpdate"
            />
          </div>
        </SListItem>
      </template>
    </SList>

    <!-- TTS Voice Settings (only when custom is on) -->
    <SList v-if="useCustom" :inset="true">
      <SListHeader>
        <span>{{ t('world.ttsVoiceSettings') }}</span>
      </SListHeader>

      <!-- TTS Provider -->
      <SListItem :interactive="false">
        <div class="char-ai-settings__row">
          <span class="char-ai-settings__row-label">{{ t('world.ttsProviderLabel') }}</span>
          <SSelect
            size="sm"
            class="char-ai-settings__control"
            :model-value="ttsProvider || GLOBAL_OPTION"
            :options="ttsProviderOptions"
            :placeholder="t('world.aiUseGlobal', { value: aiSettings.config.ttsProvider })"
            @update:model-value="ttsProvider = $event === GLOBAL_OPTION ? '' : $event"
          />
        </div>
      </SListItem>

      <!-- TTS Voice -->
      <SListItem v-if="availableTtsVoices.length > 0" :interactive="false">
        <div class="char-ai-settings__row">
          <span class="char-ai-settings__row-label">{{ t('world.ttsVoiceLabel') }}</span>
          <SSelect
            size="sm"
            class="char-ai-settings__control"
            :model-value="ttsVoice || GLOBAL_OPTION"
            :options="ttsVoiceOptions"
            :placeholder="t('world.aiUseGlobal', { value: aiSettings.config.ttsVoice || '-' })"
            @update:model-value="ttsVoice = $event === GLOBAL_OPTION ? '' : $event"
          />
        </div>
      </SListItem>

      <!-- TTS Model -->
      <SListItem v-if="availableTtsModels.length > 0" :interactive="false">
        <div class="char-ai-settings__row">
          <span class="char-ai-settings__row-label">{{ t('world.ttsModelLabel') }}</span>
          <SSelect
            size="sm"
            class="char-ai-settings__control"
            :model-value="ttsModel || GLOBAL_OPTION"
            :options="ttsModelOptions"
            :placeholder="t('world.aiUseGlobal', { value: aiSettings.config.ttsModel || '-' })"
            @update:model-value="ttsModel = $event === GLOBAL_OPTION ? '' : $event"
          />
        </div>
      </SListItem>

      <!-- TTS Speed -->
      <SListItem :interactive="false">
        <div class="char-ai-settings__range-row">
          <div class="char-ai-settings__range-header">
            <span class="char-ai-settings__row-label">{{ t('world.ttsSpeedLabel') }}</span>
            <span class="char-ai-settings__range-value">{{ ttsSpeed.toFixed(1) }}x</span>
          </div>
          <input
            type="range"
            class="char-ai-settings__range"
            :value="ttsSpeed"
            :min="0.5"
            :max="2"
            :step="0.1"
            :aria-label="t('world.ttsSpeedLabel')"
            @input="ttsSpeed = Number(($event.target as HTMLInputElement).value)"
          >
        </div>
      </SListItem>
    </SList>

    <!-- Summary -->
    <div v-if="useCustom" class="char-ai-settings__summary">
      <span class="char-ai-settings__label">{{ t('world.aiEffective') }}:</span>
      <span class="char-ai-settings__value">{{ effectiveProvider }} / {{ effectiveModel }} / T={{ temperature.toFixed(1) }}</span>
    </div>
    <div v-if="useCustom && (ttsProvider || ttsVoice)" class="char-ai-settings__summary">
      <span class="char-ai-settings__label">{{ t('world.ttsVoiceSettings') }}:</span>
      <span class="char-ai-settings__value">{{ effectiveTtsProvider?.name ?? '-' }} / {{ effectiveTtsVoiceLabel }} / {{ ttsSpeed.toFixed(1) }}x</span>
    </div>

    <!-- Save button (only when custom is on) -->
    <div v-if="useCustom" class="char-ai-settings__actions">
      <SButton block @click="handleSave">
        {{ t('common.save') }}
      </SButton>
    </div>
  </div>
</template>

<style scoped>
.char-ai-settings {
  padding: var(--adv-space-sm) 0;
}

.char-ai-settings__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-md);
  width: 100%;
}

.char-ai-settings__row-label {
  font-size: var(--adv-font-body);
  color: var(--adv-text-primary);
  flex-shrink: 0;
}

.char-ai-settings__control {
  min-width: 150px;
  max-width: 240px;
}

.char-ai-settings__number {
  width: 120px;
}

.char-ai-settings__range-row {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-xs);
  width: 100%;
}

.char-ai-settings__range-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-sm);
}

.char-ai-settings__range-value {
  font-size: var(--adv-font-body-sm);
  font-family: var(--adv-font-mono);
  color: var(--adv-text-secondary);
}

.char-ai-settings__range {
  width: 100%;
  accent-color: var(--adv-primary);
  cursor: pointer;
}

.char-ai-settings__summary {
  padding: var(--adv-space-sm) var(--adv-space-lg);
  font-size: var(--adv-font-caption, 12px);
  color: var(--adv-text-secondary);
  display: flex;
  gap: var(--adv-space-xs);
  flex-wrap: wrap;
}

.char-ai-settings__label {
  font-weight: 600;
}

.char-ai-settings__value {
  font-family: var(--adv-font-mono);
  color: var(--adv-text-tertiary);
}

.char-ai-settings__actions {
  padding: var(--adv-space-sm) var(--adv-space-lg);
}
</style>
