<script setup lang="ts">
import type { AudioFormData } from '@advjs/parser'
import { useI18n } from 'vue-i18n'
import { useProjectContent } from '../composables/useProjectContent'
import TagsInput from './TagsInput.vue'
import { studioIcons } from './ui/icons'
import SFormField from './ui/SFormField.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import STextarea from './ui/STextarea.vue'

const { t } = useI18n()
const model = defineModel<AudioFormData>({ required: true })
const { scenes, chapters } = useProjectContent()

function updateField<K extends keyof AudioFormData>(field: K, value: AudioFormData[K]) {
  model.value = { ...model.value, [field]: value }
}

function toggleLinkedItem(field: 'linkedScenes' | 'linkedChapters', value: string) {
  const current = model.value[field] || []
  const next = current.includes(value)
    ? current.filter(item => item !== value)
    : [...current, value]
  updateField(field, next)
}
</script>

<template>
  <div class="audio-editor-form">
    <SListHeader>
      {{ t('contentEditor.basicInfo') }}
    </SListHeader>
    <SList>
      <div class="form-row">
        <SFormField :label="t('audio.name')">
          <SInput
            class="form-control"
            :model-value="model.name"
            :placeholder="t('audio.namePlaceholder')"
            @update:model-value="updateField('name', $event)"
          />
        </SFormField>
      </div>
      <div class="form-row">
        <SFormField :label="t('contentEditor.description')">
          <STextarea
            :model-value="model.description || ''"
            :placeholder="t('audio.descriptionPlaceholder')"
            :auto-grow="true"
            :rows="2"
            @update:model-value="updateField('description', $event)"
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
      {{ t('audio.linkedContent') }}
    </SListHeader>
    <SList>
      <div v-if="scenes.length > 0" class="form-row">
        <SFormField :label="t('audio.linkedScenes')">
          <div class="multi-select" role="group" :aria-label="t('audio.linkedScenes')">
            <button
              v-for="scene in scenes"
              :key="scene.file"
              type="button"
              class="multi-select__option"
              :class="{ 'multi-select__option--selected': (model.linkedScenes || []).includes(scene.id || scene.name) }"
              :aria-pressed="(model.linkedScenes || []).includes(scene.id || scene.name)"
              @click="toggleLinkedItem('linkedScenes', scene.id || scene.name)"
            >
              <SIcon
                v-if="(model.linkedScenes || []).includes(scene.id || scene.name)"
                :icon="studioIcons.checkmark"
                class="multi-select__check"
              />
              <span>{{ scene.name }}</span>
            </button>
          </div>
        </SFormField>
      </div>
      <div v-if="chapters.length > 0" class="form-row">
        <SFormField :label="t('audio.linkedChapters')">
          <div class="multi-select" role="group" :aria-label="t('audio.linkedChapters')">
            <button
              v-for="chapter in chapters"
              :key="chapter.file"
              type="button"
              class="multi-select__option"
              :class="{ 'multi-select__option--selected': (model.linkedChapters || []).includes(chapter.file) }"
              :aria-pressed="(model.linkedChapters || []).includes(chapter.file)"
              @click="toggleLinkedItem('linkedChapters', chapter.file)"
            >
              <SIcon
                v-if="(model.linkedChapters || []).includes(chapter.file)"
                :icon="studioIcons.checkmark"
                class="multi-select__check"
              />
              <span>{{ chapter.name }}</span>
            </button>
          </div>
        </SFormField>
      </div>
    </SList>
  </div>
</template>

<style scoped>
.audio-editor-form {
  padding-bottom: var(--adv-space-lg);
}

.form-row {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.form-control {
  flex: 1;
  width: 100%;
}

.multi-select {
  display: flex;
  flex-wrap: wrap;
  gap: var(--adv-space-xs);
  width: 100%;
}

.multi-select__option {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-full);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
  font-family: inherit;
  font-size: var(--adv-font-body-sm);
  cursor: pointer;
  transition:
    background var(--adv-duration-fast) var(--adv-ease-default),
    border-color var(--adv-duration-fast) var(--adv-ease-default),
    color var(--adv-duration-fast) var(--adv-ease-default);
}

.multi-select__option--selected {
  background: var(--adv-primary-light);
  border-color: var(--adv-primary);
  color: var(--adv-primary);
  font-weight: 600;
}

.multi-select__check {
  font-size: var(--adv-font-body-sm);
}
</style>
