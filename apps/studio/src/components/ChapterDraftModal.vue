<script setup lang="ts">
import type { ChapterFormData } from '@advjs/parser'
import { toManagedChapterPath } from '@advjs/agent'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useManagedAuthoring } from '../composables/useManagedAuthoring'
import { useProjectContent } from '../composables/useProjectContent'
import { showToast } from '../utils/toast'
import SButton from './ui/SButton.vue'
import SContent from './ui/SContent.vue'
import SFormField from './ui/SFormField.vue'
import SHeader from './ui/SHeader.vue'
import SList from './ui/SList.vue'
import SListItem from './ui/SListItem.vue'
import SModal from './ui/SModal.vue'
import STextarea from './ui/STextarea.vue'
import SToolbar from './ui/SToolbar.vue'

const props = defineProps<{
  isOpen: boolean
  chapter: ChapterFormData
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const { characters } = useProjectContent()
const managed = useManagedAuthoring()

const hint = ref('')
const canGenerate = computed(() => managed.canStartTask.value && !managed.isSubmitting.value)

watch(() => props.isOpen, (open) => {
  if (open) {
    hint.value = ''
    managed.clearError()
  }
})

async function runGenerate() {
  if (!canGenerate.value)
    return
  try {
    await managed.start('generate-chapter-draft', {
      chapterPath: toManagedChapterPath(props.chapter.filename),
      ...(hint.value.trim() ? { hint: hint.value.trim() } : {}),
    })
    await showToast(t('managedAuthoring.submitted'), 'success')
    emit('close')
  }
  catch {
    // Stable error is rendered below. Cancellation remains available in the task rail.
  }
}
</script>

<template>
  <SModal
    :open="isOpen"
    :title="t('aiAuthoring.chapter.modalTitle')"
    size="md"
    @update:open="(next: boolean) => { if (!next) emit('close') }"
  >
    <SHeader bordered>
      <SToolbar :title="t('aiAuthoring.chapter.modalTitle')">
        <template #start>
          <SButton variant="ghost" size="sm" @click="emit('close')">
            {{ t('common.cancel') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent>
      <SList inset>
        <SListItem
          :interactive="false"
          :title="chapter.title || chapter.filename"
          :subtitle="chapter.plotSummary || undefined"
        />
      </SList>

      <SList v-if="characters.length > 0" inset>
        <SListItem
          :interactive="false"
          :title="t('aiAuthoring.chapter.selectCharacters')"
          :subtitle="t('managedAuthoring.savedCharacters', { count: characters.length })"
        />
      </SList>

      <div class="draft-field">
        <SFormField :label="t('aiAuthoring.chapter.hintLabel')">
          <STextarea
            v-model="hint"
            :placeholder="t('aiAuthoring.chapter.hintPlaceholder')"
            :auto-grow="true"
            :rows="2"
            :disabled="managed.isSubmitting.value"
          />
        </SFormField>
      </div>

      <div class="draft-actions">
        <SButton
          :disabled="!canGenerate"
          :loading="managed.isSubmitting.value"
          block
          @click="runGenerate"
        >
          {{ t('aiAuthoring.chapter.generate') }}
        </SButton>
        <p v-if="managed.errorCode.value" class="managed-note managed-note--danger">
          {{ t(`managedAuthoring.errors.${managed.errorCode.value}`) }}
        </p>
        <p v-else class="managed-note">
          {{ t('managedAuthoring.savedBaseline') }}
        </p>
      </div>
    </SContent>
  </SModal>
</template>

<style scoped>
.draft-field {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.draft-actions {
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
