<script setup lang="ts">
import type { CreativePartnerId } from '@advjs/agent/creative-team-compat'
import { shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import SButton from '../ui/SButton.vue'
import SContent from '../ui/SContent.vue'
import SHeader from '../ui/SHeader.vue'
import SModal from '../ui/SModal.vue'
import SToolbar from '../ui/SToolbar.vue'
import CreativeTeamWorkspace from './CreativeTeamWorkspace.vue'

const props = defineProps<{ isOpen: boolean, initialPartner?: CreativePartnerId }>()
const emit = defineEmits<{ close: [], navigate: [] }>()
const { t } = useI18n()
const route = useRoute()
const closing = shallowRef(false)
watch(() => props.isOpen, (open) => {
  if (open)
    closing.value = false
})
watch(() => route.fullPath, () => {
  if (props.isOpen)
    emit('navigate')
})

function handleClose() {
  if (closing.value)
    return
  closing.value = true
  emit('close')
}
</script>

<template>
  <SModal
    :open="isOpen && !closing"
    :title="t('creativeTeam.title')"
    size="lg"
    @update:open="(open: boolean) => { if (!open) handleClose() }"
  >
    <SHeader bordered>
      <SToolbar :title="t('creativeTeam.title')">
        <template #end>
          <SButton variant="ghost" size="sm" @click="handleClose">
            {{ t('creativeTeam.backToEditor') }}
          </SButton>
        </template>
      </SToolbar>
    </SHeader>
    <SContent>
      <CreativeTeamWorkspace :initial-partner="initialPartner" />
    </SContent>
  </SModal>
</template>
