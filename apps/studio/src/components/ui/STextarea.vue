<script setup lang="ts">
import { computed, inject, nextTick, onMounted, ref, useAttrs, watch } from 'vue'
import { STUDIO_FORM_FIELD_KEY } from './formFieldContext'

const props = withDefaults(defineProps<{
  modelValue?: string
  placeholder?: string
  disabled?: boolean
  readonly?: boolean
  rows?: number
  maxlength?: number
  autoGrow?: boolean
  id?: string
}>(), {
  modelValue: '',
  placeholder: '',
  disabled: false,
  readonly: false,
  rows: 3,
  maxlength: undefined,
  autoGrow: false,
  id: undefined,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const attrs = useAttrs()
const formField = inject(STUDIO_FORM_FIELD_KEY, null)
const resolvedId = computed(() => props.id ?? (typeof attrs.id === 'string' ? attrs.id : formField?.controlId))

const textareaRef = ref<HTMLTextAreaElement | null>(null)

function resize() {
  if (!props.autoGrow || !textareaRef.value)
    return
  textareaRef.value.style.height = 'auto'
  textareaRef.value.style.height = `${textareaRef.value.scrollHeight}px`
}

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
  resize()
}

watch(() => props.modelValue, () => {
  void nextTick(resize)
})

onMounted(resize)

defineExpose({ textareaRef })
</script>

<template>
  <textarea
    :id="resolvedId"
    ref="textareaRef"
    class="s-textarea"
    :class="{ 's-textarea--autogrow': autoGrow }"
    :value="modelValue"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :rows="rows"
    :maxlength="maxlength"
    @input="onInput"
  />
</template>

<style scoped>
.s-textarea {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: var(--adv-space-sm);
  border: 1.5px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-sm);
  background: var(--adv-surface-card);
  color: var(--adv-text-primary);
  font-family: inherit;
  font-size: var(--adv-font-body);
  line-height: 1.5;
  resize: vertical;
  transition:
    border-color var(--adv-duration-fast) var(--adv-ease-default),
    box-shadow var(--adv-duration-fast) var(--adv-ease-default);
}

.s-textarea:focus {
  outline: none;
  border-color: var(--adv-primary);
  box-shadow: 0 0 0 3px rgba(var(--adv-primary-rgb), 0.12);
}

.s-textarea::placeholder {
  color: var(--adv-text-tertiary);
}

.s-textarea:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.s-textarea--autogrow {
  resize: none;
  overflow-y: hidden;
}
</style>
