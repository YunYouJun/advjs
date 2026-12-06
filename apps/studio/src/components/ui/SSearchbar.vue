<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { studioIcons } from './icons'
import SIcon from './SIcon.vue'

const props = withDefaults(defineProps<{
  modelValue?: string
  placeholder?: string
  debounce?: number
  disabled?: boolean
}>(), {
  modelValue: '',
  placeholder: '',
  debounce: 0,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'clear': []
}>()

const localValue = ref(props.modelValue)
const inputRef = ref<HTMLInputElement | null>(null)
let timer: ReturnType<typeof setTimeout> | null = null

watch(() => props.modelValue, (val) => {
  if (val !== localValue.value)
    localValue.value = val
})

function flushEmit(val: string) {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  emit('update:modelValue', val)
}

function onInput(event: Event) {
  const val = (event.target as HTMLInputElement).value
  localValue.value = val
  if (props.debounce > 0) {
    if (timer)
      clearTimeout(timer)
    timer = setTimeout(emit, props.debounce, 'update:modelValue', val)
  }
  else {
    emit('update:modelValue', val)
  }
}

function clear() {
  localValue.value = ''
  flushEmit('')
  emit('clear')
  inputRef.value?.focus()
}

onBeforeUnmount(() => {
  if (timer)
    clearTimeout(timer)
})

defineExpose({ inputRef })
</script>

<template>
  <div class="s-searchbar" :class="{ 's-searchbar--disabled': disabled }">
    <SIcon :icon="studioIcons.search" class="s-searchbar__icon" />
    <input
      ref="inputRef"
      class="s-searchbar__input"
      type="search"
      :value="localValue"
      :placeholder="placeholder"
      :disabled="disabled"
      @input="onInput"
    >
    <button
      v-if="localValue && !disabled"
      type="button"
      class="s-searchbar__clear"
      aria-label="Clear search"
      @click="clear"
    >
      <SIcon :icon="studioIcons.closeCircleFilled" />
    </button>
  </div>
</template>

<style scoped>
.s-searchbar {
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
  height: 40px;
  padding: 0 var(--adv-space-sm);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-md);
  background: var(--adv-surface-elevated);
  color: var(--adv-text-primary);
  box-sizing: border-box;
  transition:
    border-color var(--adv-duration-fast) var(--adv-ease-default),
    background var(--adv-duration-fast) var(--adv-ease-default);
}

.s-searchbar:focus-within {
  background: var(--adv-surface-card);
  border-color: var(--adv-primary);
  box-shadow: 0 0 0 3px rgba(var(--adv-primary-rgb), 0.12);
}

.s-searchbar--disabled {
  opacity: 0.45;
  pointer-events: none;
}

.s-searchbar__icon {
  font-size: 16px;
  color: var(--adv-text-tertiary);
}

.s-searchbar__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: var(--adv-font-body);
}

.s-searchbar__input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
}

.s-searchbar__input::placeholder {
  color: var(--adv-text-tertiary);
}

.s-searchbar__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--adv-text-tertiary);
  font-size: 16px;
  cursor: pointer;
}

.s-searchbar__clear:hover {
  color: var(--adv-text-secondary);
}
</style>
