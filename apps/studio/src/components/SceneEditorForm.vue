<script setup lang="ts">
import type { SceneFormData } from '@advjs/parser'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useProjectContent } from '../composables/useProjectContent'
import TagsInput from './TagsInput.vue'
import SFormField from './ui/SFormField.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SSelect from './ui/SSelect.vue'
import STextarea from './ui/STextarea.vue'

const NONE_LOCATION = '__none__'

const { t } = useI18n()
const model = defineModel<SceneFormData>({ required: true })
const { locations } = useProjectContent()
const inheritedHint = ref(false)

const sceneTypeOptions = computed(() => [
  { value: 'image', label: t('contentEditor.sceneTypeImage') },
  { value: 'model', label: t('contentEditor.sceneTypeModel') },
])

const locationOptions = computed(() => [
  { value: NONE_LOCATION, label: t('common.none') },
  ...locations.value.map(loc => ({
    value: loc.id || loc.name,
    label: loc.name,
  })),
])

function updateField<K extends keyof SceneFormData>(field: K, value: SceneFormData[K]) {
  model.value = { ...model.value, [field]: value }
}

// Auto-fill imagePrompt from linked location's defaultImagePrompt
watch(() => model.value.linkedLocation, (locId) => {
  inheritedHint.value = false
  if (!locId || model.value.imagePrompt)
    return
  const loc = locations.value.find(l => (l.id || l.name) === locId)
  if (loc?.defaultImagePrompt) {
    model.value = { ...model.value, imagePrompt: loc.defaultImagePrompt }
    inheritedHint.value = true
  }
})
</script>

<template>
  <div class="scene-editor-form">
    <SListHeader>
      {{ t('contentEditor.basicInfo') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('contentEditor.sceneId')">
          <SInput
            class="form-control"
            :model-value="model.id"
            :placeholder="t('contentEditor.sceneIdPlaceholder')"
            @update:model-value="updateField('id', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.sceneName')">
          <SInput
            class="form-control"
            :model-value="model.name || ''"
            :placeholder="t('contentEditor.sceneNamePlaceholder')"
            @update:model-value="updateField('name', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.sceneType')">
          <SSelect
            class="form-control"
            :model-value="model.type || 'image'"
            :options="sceneTypeOptions"
            @update:model-value="updateField('type', ($event || 'image') as 'image' | 'model')"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.tags')">
          <TagsInput
            class="form-control"
            :model-value="model.tags || []"
            :placeholder="t('contentEditor.tagsPlaceholder')"
            @update:model-value="updateField('tags', $event)"
          />
        </SFormField>
      </div>
      <div v-if="locations.length > 0" class="form-row">
        <SFormField :label="t('contentEditor.linkedLocation')">
          <SSelect
            class="form-control"
            :model-value="model.linkedLocation || NONE_LOCATION"
            :options="locationOptions"
            :placeholder="t('contentEditor.linkedLocationPlaceholder')"
            @update:model-value="updateField('linkedLocation', $event === NONE_LOCATION ? undefined : $event)"
          />
        </SFormField>
      </div>
    </SList>

    <SListHeader>
      {{ t('contentEditor.description') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('contentEditor.sceneDescription')">
          <STextarea
            :model-value="model.description || ''"
            :placeholder="t('contentEditor.sceneDescriptionPlaceholder')"
            :auto-grow="true"
            :rows="3"
            @update:model-value="updateField('description', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.imagePrompt')">
          <STextarea
            :model-value="model.imagePrompt || ''"
            :placeholder="t('contentEditor.imagePromptPlaceholder')"
            :auto-grow="true"
            :rows="3"
            @update:model-value="updateField('imagePrompt', $event)"
          />
        </SFormField>
        <p v-if="inheritedHint" class="inherited-hint">
          {{ t('contentEditor.imagePromptInherited') }}
        </p>
      </div>
    </SList>
  </div>
</template>

<style scoped>
.scene-editor-form {
  padding-bottom: var(--adv-space-lg);
}

.form-row {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.form-control {
  flex: 1;
  width: 100%;
}

.inherited-hint {
  margin: var(--adv-space-xs) 0 0;
  font-size: var(--adv-font-caption, 12px);
  color: var(--adv-success);
}
</style>
