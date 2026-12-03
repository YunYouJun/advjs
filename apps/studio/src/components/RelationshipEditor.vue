<script setup lang="ts">
import type { AdvCharacter, AdvCharacterRelationship } from '@advjs/types'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListItem from './ui/SListItem.vue'
import SSelect from './ui/SSelect.vue'

const props = defineProps<{
  /** Available characters in the project (for targetId selection) */
  characters?: AdvCharacter[]
  /** Current character being edited (to exclude from the list) */
  currentCharacterId?: string
}>()

const { t } = useI18n()
const model = defineModel<AdvCharacterRelationship[]>({ default: () => [] })

/** Characters available for selection (excluding the current one) */
const selectableCharacters = computed(() => {
  if (!props.characters)
    return []
  return props.characters.filter(c => c.id !== props.currentCharacterId)
})

function addRelationship() {
  model.value = [...model.value, { targetId: '', type: '', description: '' }]
}

function removeRelationship(index: number) {
  model.value = model.value.filter((_, i) => i !== index)
}

function updateField(index: number, field: keyof AdvCharacterRelationship, value: string) {
  const updated = [...model.value]
  updated[index] = { ...updated[index], [field]: value }
  model.value = updated
}

/** Get display label for a character id */
function getCharacterLabel(id: string): string {
  const char = props.characters?.find(c => c.id === id)
  return char ? `${char.name} (${char.id})` : id
}

function getCharacterOptions(currentTargetId: string) {
  const options = selectableCharacters.value.map(char => ({
    value: char.id,
    label: `${char.name} (${char.id})`,
  }))
  if (currentTargetId && !selectableCharacters.value.some(c => c.id === currentTargetId)) {
    options.push({
      value: currentTargetId,
      label: getCharacterLabel(currentTargetId),
    })
  }
  return options
}
</script>

<template>
  <div class="relationship-editor">
    <SList v-if="model.length > 0" class="relationship-editor__list">
      <SListItem v-for="(rel, index) in model" :key="index" :interactive="false" class="relationship-editor__item">
        <div class="relationship-editor__row">
          <div class="relationship-editor__fields">
            <!-- targetId: select from character library or free-text input -->
            <SSelect
              v-if="selectableCharacters.length > 0"
              size="sm"
              :model-value="rel.targetId || undefined"
              :options="getCharacterOptions(rel.targetId)"
              :placeholder="t('contentEditor.relTargetId')"
              class="relationship-editor__field"
              @update:model-value="updateField(index, 'targetId', $event)"
            />
            <SInput
              v-else
              size="sm"
              :model-value="rel.targetId"
              :placeholder="t('contentEditor.relTargetId')"
              class="relationship-editor__field"
              @update:model-value="updateField(index, 'targetId', $event)"
            />

            <SInput
              size="sm"
              :model-value="rel.type"
              :placeholder="t('contentEditor.relType')"
              class="relationship-editor__field"
              @update:model-value="updateField(index, 'type', $event)"
            />
            <SInput
              size="sm"
              :model-value="rel.description"
              :placeholder="t('contentEditor.relDescription')"
              class="relationship-editor__field"
              @update:model-value="updateField(index, 'description', $event)"
            />
          </div>
          <SButton
            variant="ghost"
            size="sm"
            class="relationship-editor__remove"
            :aria-label="t('common.delete')"
            @click="removeRelationship(index)"
          >
            <SIcon :icon="studioIcons.close" />
          </SButton>
        </div>
      </SListItem>
    </SList>
    <SButton variant="outline" size="sm" @click="addRelationship">
      <SIcon :icon="studioIcons.add" />
      <span>{{ t('contentEditor.addRelationship') }}</span>
    </SButton>
  </div>
</template>

<style scoped>
.relationship-editor__list {
  padding: 0;
  margin-bottom: var(--adv-space-xs);
  background: transparent;
}

.relationship-editor__item {
  padding-left: 0;
  padding-right: 0;
}

.relationship-editor__row {
  display: flex;
  align-items: flex-start;
  gap: var(--adv-space-xs);
  width: 100%;
}

.relationship-editor__fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: var(--adv-space-xs) 0;
}

.relationship-editor__field {
  width: 100%;
  font-size: var(--adv-font-body-sm);
}

.relationship-editor__remove {
  color: var(--adv-danger);
  flex-shrink: 0;
}

.relationship-editor__remove:hover:not(:disabled) {
  background: var(--adv-danger-light);
  color: var(--adv-danger);
}
</style>
