<script setup lang="ts">
import type { LocationFormData } from '@advjs/parser'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import TagsInput from './TagsInput.vue'
import SFormField from './ui/SFormField.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SSelect from './ui/SSelect.vue'
import STextarea from './ui/STextarea.vue'

const { t } = useI18n()
const model = defineModel<LocationFormData>({ required: true })

const locationTypeOptions = computed(() => [
  { value: 'indoor', label: t('locations.typeIndoor') },
  { value: 'outdoor', label: t('locations.typeOutdoor') },
  { value: 'virtual', label: t('locations.typeVirtual') },
  { value: 'other', label: t('locations.typeOther') },
])

function updateField<K extends keyof LocationFormData>(field: K, value: LocationFormData[K]) {
  model.value = { ...model.value, [field]: value }
}
</script>

<template>
  <div class="location-editor-form">
    <SListHeader>
      {{ t('contentEditor.basicInfo') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('locations.locationId')">
          <SInput
            class="form-control"
            :model-value="model.id"
            :placeholder="t('locations.locationIdPlaceholder')"
            @update:model-value="updateField('id', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('locations.locationName')">
          <SInput
            class="form-control"
            :model-value="model.name || ''"
            :placeholder="t('locations.locationNamePlaceholder')"
            @update:model-value="updateField('name', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('locations.locationType')">
          <SSelect
            class="form-control"
            :model-value="model.type || 'other'"
            :options="locationTypeOptions"
            @update:model-value="updateField('type', ($event || 'other') as LocationFormData['type'])"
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
    </SList>

    <SListHeader>
      {{ t('contentEditor.description') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('locations.locationDescription')">
          <STextarea
            :model-value="model.description || ''"
            :placeholder="t('locations.locationDescriptionPlaceholder')"
            :auto-grow="true"
            :rows="3"
            @update:model-value="updateField('description', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('locations.defaultImagePrompt')">
          <STextarea
            :model-value="model.defaultImagePrompt || ''"
            :placeholder="t('locations.defaultImagePromptPlaceholder')"
            :auto-grow="true"
            :rows="2"
            @update:model-value="updateField('defaultImagePrompt', $event)"
          />
        </SFormField>
      </div>
    </SList>

    <SListHeader>
      {{ t('locations.linkedInfo') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('locations.linkedScenes')">
          <TagsInput
            class="form-control"
            :model-value="model.linkedScenes || []"
            :placeholder="t('locations.linkedScenesPlaceholder')"
            @update:model-value="updateField('linkedScenes', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('locations.linkedCharacters')">
          <TagsInput
            class="form-control"
            :model-value="model.linkedCharacters || []"
            :placeholder="t('locations.linkedCharactersPlaceholder')"
            @update:model-value="updateField('linkedCharacters', $event)"
          />
        </SFormField>
      </div>
    </SList>
  </div>
</template>

<style scoped>
.location-editor-form {
  padding-bottom: var(--adv-space-lg);
}

.form-row {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.form-control {
  flex: 1;
  width: 100%;
}
</style>
