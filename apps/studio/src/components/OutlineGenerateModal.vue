<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useManagedAuthoring } from '../composables/useManagedAuthoring'
import { useProjectContent } from '../composables/useProjectContent'
import { useProjectDescription } from '../composables/useProjectDescription'
import { showToast } from '../utils/toast'
import SButton from './ui/SButton.vue'
import SContent from './ui/SContent.vue'
import SFormField from './ui/SFormField.vue'
import SHeader from './ui/SHeader.vue'
import SList from './ui/SList.vue'
import SListItem from './ui/SListItem.vue'
import SModal from './ui/SModal.vue'
import SSpinner from './ui/SSpinner.vue'
import STextarea from './ui/STextarea.vue'
import SToolbar from './ui/SToolbar.vue'

const props = defineProps<{
  isOpen: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const { characters } = useProjectContent()
const { worldMd } = useProjectDescription()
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
    await managed.start('generate-outline', {
      ...(hint.value.trim() ? { hint: hint.value.trim() } : {}),
    })
    await showToast(t('managedAuthoring.submitted'), 'success')
    emit('close')
  }
  catch {
    // Stable error is rendered inside the modal. Runtime details stay in the task rail.
  }
}
</script>

<template>
  <SModal
    :open="isOpen"
    :title="t('aiAuthoring.outline.modalTitle')"
    size="md"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <SHeader bordered>
      <SToolbar :title="t('aiAuthoring.outline.modalTitle')">
        <template #start>
          <SButton variant="ghost" size="sm" @click="emit('close')">
            {{ t('common.cancel') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>

    <SContent>
      <SList>
        <SListItem :interactive="false">
          <h3 class="managed-modal__title">
            {{ t('aiAuthoring.outline.contextTitle') }}
          </h3>
          <p class="managed-modal__desc">
            {{ t('aiAuthoring.outline.contextWorld', { n: worldMd.length }) }}
            ·
            {{ t('aiAuthoring.outline.contextCharacters', { n: characters.length }) }}
          </p>
        </SListItem>
        <div class="managed-modal__field">
          <SFormField :label="t('aiAuthoring.outline.hintLabel')">
            <STextarea
              v-model="hint"
              :placeholder="t('aiAuthoring.outline.hintPlaceholder')"
              :auto-grow="true"
              :rows="2"
              :disabled="managed.isSubmitting.value"
            />
          </SFormField>
        </div>
      </SList>

      <div class="managed-modal__actions">
        <SButton
          variant="primary"
          block
          :disabled="!canGenerate"
          @click="runGenerate"
        >
          <SSpinner v-if="managed.isSubmitting.value" size="sm" />
          {{ t('aiAuthoring.outline.generate') }}
        </SButton>
        <p v-if="managed.errorCode.value" class="managed-note managed-note--danger">
          {{ t(`managedAuthoring.errors.${managed.errorCode.value}`) }}
        </p>
        <p v-else class="managed-note">
          {{ t('managedAuthoring.handoff') }}
        </p>
      </div>
    </SContent>
  </SModal>
</template>

<style scoped>
.managed-modal__title {
  margin: 0;
  font-size: var(--adv-font-body);
  font-weight: 600;
  color: var(--adv-text-primary);
}

.managed-modal__desc {
  margin: 0;
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
}

.managed-modal__field {
  padding: 12px 14px;
}

.managed-modal__actions {
  padding: var(--adv-space-md);
}

.managed-note {
  display: block;
  margin: var(--adv-space-sm) 0 0;
  color: var(--adv-text-secondary);
  font-size: var(--adv-font-body-sm);
  line-height: 1.5;
}

.managed-note--danger {
  color: var(--adv-danger);
}
</style>
