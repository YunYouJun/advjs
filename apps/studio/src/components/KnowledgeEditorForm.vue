<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import SFormField from './ui/SFormField.vue'
import SInput from './ui/SInput.vue'
import SList from './ui/SList.vue'
import SListHeader from './ui/SListHeader.vue'
import SSelect from './ui/SSelect.vue'
import STextarea from './ui/STextarea.vue'

const props = defineProps<{
  title?: string
  domain?: string
  content?: string
  domains: string[]
  isEdit?: boolean
}>()

const emit = defineEmits<{
  update: [data: { title: string, domain: string, content: string }]
}>()

const { t } = useI18n()

const localTitle = ref(props.title || '')
const localDomain = ref(props.domain || 'general')
const localContent = ref(props.content || '')
const customDomain = ref('')

const domainOptions = computed(() => [
  { value: 'general', label: t('knowledge.domainGeneral') },
  ...props.domains
    .filter(dd => dd && dd !== 'general')
    .map(d => ({ value: d, label: d })),
  { value: '__custom__', label: t('knowledge.domainCustom') },
])

watch([localTitle, localDomain, localContent, customDomain], () => {
  const effectiveDomain = localDomain.value === '__custom__' ? customDomain.value : localDomain.value
  emit('update', {
    title: localTitle.value,
    domain: effectiveDomain || 'general',
    content: localContent.value,
  })
})

// Sync from props when editing
watch(() => props.title, v => localTitle.value = v || '')
watch(() => props.domain, v => localDomain.value = v || 'general')
watch(() => props.content, v => localContent.value = v || '')
</script>

<template>
  <SList inset>
    <SListHeader>
      {{ t('knowledge.basicInfo') }}
    </SListHeader>

    <!-- Title -->
    <div class="form-row">
      <SFormField :label="t('knowledge.title')">
        <SInput
          v-model="localTitle"
          class="form-control"
          :placeholder="t('knowledge.titlePlaceholder')"
        />
      </SFormField>
    </div>

    <!-- Domain -->
    <div class="form-row">
      <SFormField :label="t('knowledge.domain')">
        <SSelect
          v-model="localDomain"
          class="form-control"
          :options="domainOptions"
        />
      </SFormField>
    </div>

    <!-- Custom domain input -->
    <div v-if="localDomain === '__custom__'" class="form-row">
      <SFormField :label="t('knowledge.domainNew')">
        <SInput
          v-model="customDomain"
          class="form-control"
          :placeholder="t('knowledge.domainNewPlaceholder')"
        />
      </SFormField>
    </div>
  </SList>

  <SList inset>
    <SListHeader>
      {{ t('knowledge.content') }}
    </SListHeader>

    <div class="form-row">
      <STextarea
        v-model="localContent"
        :placeholder="t('knowledge.contentPlaceholder')"
        :rows="12"
        :auto-grow="true"
        class="knowledge-textarea"
      />
    </div>
  </SList>
</template>

<style scoped>
.form-row {
  padding: var(--adv-space-sm) var(--adv-space-md);
}

.form-control {
  flex: 1;
  width: 100%;
}

.knowledge-textarea {
  font-family: var(--adv-font-mono);
  font-size: var(--adv-font-body-sm);
}
</style>
