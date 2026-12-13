<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useManagedAuthoring } from '../composables/useManagedAuthoring'
import { showToast } from '../utils/toast'
import SButton from './ui/SButton.vue'
import SContent from './ui/SContent.vue'
import SFormField from './ui/SFormField.vue'
import SHeader from './ui/SHeader.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListItem from './ui/SListItem.vue'
import SModal from './ui/SModal.vue'
import SSpinner from './ui/SSpinner.vue'
import STextarea from './ui/STextarea.vue'
import SToolbar from './ui/SToolbar.vue'

const props = defineProps<{
  isOpen: boolean
  characters: AdvCharacter[]
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const managed = useManagedAuthoring()

const goal = ref('')
const rounds = ref(6)
const selectedIds = ref<Set<string>>(new Set())

const selectedCharacters = computed<AdvCharacter[]>(() =>
  props.characters.filter(c => selectedIds.value.has(c.id)),
)
const canRun = computed(() =>
  managed.canStartTask.value
  && !managed.isSubmitting.value
  && selectedCharacters.value.length >= 1
  && goal.value.trim().length > 0,
)

watch(() => props.isOpen, (open) => {
  if (open) {
    goal.value = ''
    rounds.value = 6
    selectedIds.value = new Set(props.characters.slice(0, 2).map(c => c.id))
    managed.clearError()
  }
})

function onRoundsUpdate(val: string) {
  const parsed = Number(val)
  if (val !== '' && Number.isFinite(parsed))
    rounds.value = Math.min(20, Math.max(1, Math.round(parsed)))
}

function toggle(id: string) {
  if (managed.isSubmitting.value)
    return
  if (selectedIds.value.has(id))
    selectedIds.value.delete(id)
  else
    selectedIds.value.add(id)
  selectedIds.value = new Set(selectedIds.value)
}

async function run() {
  if (!canRun.value)
    return
  try {
    await managed.start('simulate-roleplay', {
      characterIds: selectedCharacters.value.map(character => character.id),
      goal: goal.value.trim(),
      rounds: rounds.value,
    })
    await showToast(t('managedAuthoring.submitted'), 'success')
    emit('close')
  }
  catch {
    // Stable error is rendered below. Result remains available in the task rail.
  }
}
</script>

<template>
  <SModal
    :open="isOpen"
    :title="t('aiAuthoring.roleplay.modalTitle')"
    @close="emit('close')"
  >
    <SHeader bordered>
      <SToolbar :title="t('aiAuthoring.roleplay.modalTitle')" centered>
        <template #start>
          <SButton variant="ghost" size="sm" @click="emit('close')">
            {{ t('common.cancel') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent>
      <div class="rpm-fields">
        <SFormField class="rpm-field" :label="t('aiAuthoring.roleplay.goalLabel')">
          <STextarea
            v-model="goal"
            :placeholder="t('aiAuthoring.roleplay.goalPlaceholder')"
            :auto-grow="true"
            :rows="2"
            :disabled="managed.isSubmitting.value"
          />
        </SFormField>
        <SFormField class="rpm-field" :label="t('aiAuthoring.roleplay.roundsLabel')">
          <SInput
            type="number"
            :model-value="rounds"
            :disabled="managed.isSubmitting.value"
            @update:model-value="onRoundsUpdate"
          />
        </SFormField>
      </div>

      <div class="rpm-section-head">
        <p class="rpm-section-title">
          {{ t('aiAuthoring.roleplay.selectCharacters') }}
          <span class="rpm-section-count">
            ({{ selectedIds.size }}/{{ characters.length }})
          </span>
        </p>
      </div>

      <SList v-if="characters.length > 0">
        <SListItem
          v-for="char in characters"
          :key="char.id"
          @click="toggle(char.id)"
        >
          <div class="rpm-char-row">
            <input
              type="checkbox"
              class="rpm-checkbox"
              :checked="selectedIds.has(char.id)"
              :disabled="managed.isSubmitting.value"
              @click.stop
              @change="toggle(char.id)"
            >
            <span class="rpm-char-name">{{ char.name }}</span>
          </div>
        </SListItem>
      </SList>

      <div class="rpm-actions">
        <SButton
          :disabled="!canRun"
          block
          @click="run"
        >
          <SSpinner v-if="managed.isSubmitting.value" size="sm" />
          {{ t('aiAuthoring.roleplay.run') }}
        </SButton>
        <p v-if="managed.errorCode.value" class="managed-note managed-note--danger">
          {{ t(`managedAuthoring.errors.${managed.errorCode.value}`) }}
        </p>
        <p v-else class="managed-note">
          {{ t('managedAuthoring.nonPatchResult') }}
        </p>
      </div>
    </SContent>
  </SModal>
</template>

<style scoped>
.rpm-fields {
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
  padding: var(--adv-space-md);
  border-bottom: 1px solid var(--adv-border-subtle);
}

.rpm-field :deep(.s-form-field__control > *) {
  flex: 1;
  min-width: 0;
  width: 100%;
}

.rpm-section-head {
  padding: var(--adv-space-md) var(--adv-space-md) var(--adv-space-xs);
}

.rpm-section-title {
  margin: 0;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.rpm-section-count {
  color: var(--adv-text-tertiary);
  font-weight: 400;
  margin-left: 4px;
}

.rpm-char-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-sm);
  width: 100%;
}

.rpm-checkbox {
  width: 18px;
  height: 18px;
  accent-color: var(--adv-primary);
  cursor: pointer;
}

.rpm-char-name {
  font-size: var(--adv-font-body);
  color: var(--adv-text-primary);
}

.rpm-actions {
  padding: var(--adv-space-md);
}

.managed-note {
  display: block;
  margin: var(--adv-space-sm) 0 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  line-height: 1.5;
}

.managed-note--danger {
  color: var(--adv-danger);
}
</style>
