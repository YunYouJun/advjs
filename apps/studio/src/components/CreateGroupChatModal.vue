<script setup lang="ts">
import type { AdvCharacter } from '@advjs/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useGroupChatStore } from '../stores/useGroupChatStore'
import SButton from './ui/SButton.vue'
import SContent from './ui/SContent.vue'
import SFormField from './ui/SFormField.vue'
import SHeader from './ui/SHeader.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListItem from './ui/SListItem.vue'
import SModal from './ui/SModal.vue'
import SToolbar from './ui/SToolbar.vue'

const props = defineProps<{
  isOpen: boolean
  characters: AdvCharacter[]
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const router = useRouter()
const groupChatStore = useGroupChatStore()

const roomName = ref('')
const selectedIds = ref<Set<string>>(new Set())

const canCreate = computed(() => selectedIds.value.size >= 2)
const maxParticipants = 6

// Reset when modal opens
watch(() => props.isOpen, (open) => {
  if (open) {
    roomName.value = ''
    selectedIds.value = new Set()
  }
})

function toggleCharacter(id: string) {
  if (selectedIds.value.has(id)) {
    selectedIds.value.delete(id)
  }
  else if (selectedIds.value.size < maxParticipants) {
    selectedIds.value.add(id)
  }
  // Force reactivity
  selectedIds.value = new Set(selectedIds.value)
}

function handleCreate() {
  if (!canCreate.value)
    return

  const ids = Array.from(selectedIds.value)
  const name = roomName.value.trim() || generateDefaultName(ids)
  const roomId = groupChatStore.createRoom(name, ids)

  emit('close')
  router.push(`/tabs/world/group/${roomId}`)
}

function generateDefaultName(ids: string[]): string {
  const names = ids
    .map(id => props.characters.find(c => c.id === id)?.name || id)
    .slice(0, 3)
  const suffix = ids.length > 3 ? ` +${ids.length - 3}` : ''
  return names.join('、') + suffix
}
</script>

<template>
  <SModal
    :open="isOpen"
    :title="t('world.createGroupChat')"
    @close="emit('close')"
  >
    <SHeader bordered>
      <SToolbar :title="t('world.createGroupChat')" centered>
        <template #start>
          <SButton variant="ghost" size="sm" @click="emit('close')">
            {{ t('common.cancel') }}
          </SButton>
        </template>
        <template #end>
          <SButton variant="primary" size="sm" :disabled="!canCreate" @click="handleCreate">
            {{ t('common.ok') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent>
      <div class="cgcm-name">
        <SFormField class="cgcm-field" :label="t('world.groupChatName')">
          <SInput
            v-model="roomName"
            :placeholder="t('world.groupChatNamePlaceholder')"
          />
        </SFormField>
      </div>

      <div class="cgcm-section-head">
        <p class="cgcm-section-title">
          {{ t('world.selectCharacters') }}
        </p>
        <p v-if="!canCreate && selectedIds.size > 0" class="cgcm-section-hint">
          {{ t('world.minParticipants') }}
        </p>
      </div>

      <SList>
        <SListItem v-for="char in characters" :key="char.id" @click="toggleCharacter(char.id)">
          <div class="cgcm-char-row">
            <input
              type="checkbox"
              class="cgcm-checkbox"
              :checked="selectedIds.has(char.id)"
              :disabled="!selectedIds.has(char.id) && selectedIds.size >= maxParticipants"
              @click.stop
              @change="toggleCharacter(char.id)"
            >
            <span class="cgcm-char-name">{{ char.name }}</span>
          </div>
        </SListItem>
      </SList>
    </SContent>
  </SModal>
</template>

<style scoped>
.cgcm-name {
  padding: var(--adv-space-md);
  border-bottom: 1px solid var(--adv-border-subtle);
}

.cgcm-field :deep(.s-form-field__control > *) {
  flex: 1;
  min-width: 0;
  width: 100%;
}

.cgcm-section-head {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.cgcm-section-title {
  margin: 0;
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  color: var(--adv-text-secondary);
}

.cgcm-section-hint {
  margin: var(--adv-space-xs) 0 0;
  font-size: var(--adv-font-caption);
  color: var(--adv-text-tertiary);
}

.cgcm-char-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--adv-space-sm);
  width: 100%;
}

.cgcm-checkbox {
  width: 18px;
  height: 18px;
  accent-color: var(--adv-primary);
  cursor: pointer;
}

.cgcm-char-name {
  font-size: var(--adv-font-body);
  color: var(--adv-text-primary);
}
</style>
