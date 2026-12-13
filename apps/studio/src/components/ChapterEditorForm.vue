<script setup lang="ts">
import type { ChapterFormData } from '@advjs/parser'
import { storeToRefs } from 'pinia'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useProjectContent } from '../composables/useProjectContent'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'
import AiToolsPopover from './AiToolsPopover.vue'
import ChapterDraftModal from './ChapterDraftModal.vue'
import ConsistencyCheckModal from './ConsistencyCheckModal.vue'
import PlotSuggestionModal from './PlotSuggestionModal.vue'
import RoleplaySimulationModal from './RoleplaySimulationModal.vue'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SFormField from './ui/SFormField.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import STextarea from './ui/STextarea.vue'

const { t } = useI18n()
const managedStore = useManagedAgentStore()
const { isConfigured: managedAiAvailable } = storeToRefs(managedStore)
const { characters } = useProjectContent()
const model = defineModel<ChapterFormData>({ required: true })

const showDraftModal = ref(false)
const showPlotModal = ref(false)
const showRoleplayModal = ref(false)
const showConsistencyModal = ref(false)

function updateField<K extends keyof ChapterFormData>(field: K, value: ChapterFormData[K]) {
  model.value = { ...model.value, [field]: value }
}
</script>

<template>
  <div class="chapter-editor-form">
    <SListHeader>
      {{ t('contentEditor.basicInfo') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('contentEditor.chapterFilename')">
          <SInput
            class="form-control"
            :model-value="model.filename"
            :placeholder="t('contentEditor.chapterFilenamePlaceholder')"
            @update:model-value="updateField('filename', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.chapterTitle')">
          <SInput
            class="form-control"
            :model-value="model.title"
            :placeholder="t('contentEditor.chapterTitlePlaceholder')"
            @update:model-value="updateField('title', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.plotSummary')">
          <STextarea
            :model-value="model.plotSummary || ''"
            :placeholder="t('contentEditor.plotSummaryPlaceholder')"
            :auto-grow="true"
            :rows="2"
            @update:model-value="updateField('plotSummary', $event)"
          />
        </SFormField>
      </div>
    </SList>

    <SListHeader class="chapter-content-header">
      <span>{{ t('contentEditor.chapterContent') }}</span>
      <!-- Mobile: collapsed popover (< 768px) -->
      <div v-if="managedAiAvailable" class="chapter-content-actions chapter-content-actions--mobile">
        <SButton id="ai-tools-trigger" size="sm" variant="ghost">
          <SIcon :icon="studioIcons.sparkles" />
          {{ t('aiAuthoring.toolsMenu') }}
          <SIcon :icon="studioIcons.chevronDown" />
        </SButton>
        <AiToolsPopover
          trigger="ai-tools-trigger"
          @pick-plot="showPlotModal = true"
          @pick-roleplay="showRoleplayModal = true"
          @pick-draft="showDraftModal = true"
          @pick-consistency="showConsistencyModal = true"
        />
      </div>

      <!-- Desktop: 4 inline buttons (≥ 768px) -->
      <div v-if="managedAiAvailable" class="chapter-content-actions chapter-content-actions--desktop">
        <SButton size="sm" variant="ghost" @click="showPlotModal = true">
          <SIcon :icon="studioIcons.bulb" />
          {{ t('aiAuthoring.plot.suggest') }}
        </SButton>
        <SButton size="sm" variant="ghost" @click="showRoleplayModal = true">
          <SIcon :icon="studioIcons.people" />
          {{ t('aiAuthoring.roleplay.run') }}
        </SButton>
        <SButton size="sm" variant="ghost" @click="showDraftModal = true">
          <SIcon :icon="studioIcons.sparkles" />
          {{ t('aiAuthoring.chapter.draft') }}
        </SButton>
        <SButton size="sm" variant="ghost" @click="showConsistencyModal = true">
          <SIcon :icon="studioIcons.shieldCheckmark" />
          {{ t('aiAuthoring.consistency.run') }}
        </SButton>
      </div>
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('contentEditor.advMdContent')">
          <STextarea
            :model-value="model.content"
            :placeholder="t('contentEditor.advMdContentPlaceholder')"
            :auto-grow="true"
            :rows="10"
            class="chapter-content-textarea"
            @update:model-value="updateField('content', $event)"
          />
        </SFormField>
      </div>
    </SList>

    <ChapterDraftModal
      :is-open="showDraftModal"
      :chapter="model"
      @close="showDraftModal = false"
    />

    <PlotSuggestionModal
      :is-open="showPlotModal"
      :chapter="model"
      @close="showPlotModal = false"
    />

    <RoleplaySimulationModal
      :is-open="showRoleplayModal"
      :characters="characters"
      @close="showRoleplayModal = false"
    />

    <ConsistencyCheckModal
      :is-open="showConsistencyModal"
      :chapter="model"
      @close="showConsistencyModal = false"
    />
  </div>
</template>

<style scoped>
.chapter-editor-form {
  padding-bottom: var(--adv-space-lg);
}

.form-row {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.form-control {
  flex: 1;
  width: 100%;
}

.chapter-content-textarea {
  font-family: var(--adv-font-mono);
  font-size: 0.875em;
}

.chapter-content-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.chapter-content-actions {
  gap: var(--adv-space-xs);
  flex-wrap: wrap;
  justify-content: flex-end;
  text-transform: none;
  letter-spacing: normal;
}

.chapter-content-actions--desktop {
  display: none;
}

.chapter-content-actions--mobile {
  display: flex;
}

@media (min-width: 768px) {
  .chapter-content-actions--desktop {
    display: flex;
  }

  .chapter-content-actions--mobile {
    display: none;
  }
}
</style>
