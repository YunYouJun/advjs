<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

export interface SegmentedOption {
  value: string
  label: string
  id: string
  controls: string
}

const props = defineProps<{
  modelValue: string
  label: string
  options: SegmentedOption[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const root = useTemplateRef<HTMLElement>('root')
const thumb = ref<{ left: number, width: number }>()
let observer: ResizeObserver | undefined

function measure() {
  const el = root.value
  if (!el)
    return
  const active = el.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
  if (!active) {
    thumb.value = undefined
    return
  }
  thumb.value = {
    left: active.offsetLeft,
    width: active.offsetWidth,
  }
}

onMounted(() => {
  measure()
  if (root.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(root.value)
  }
})

onBeforeUnmount(() => observer?.disconnect())

watch(() => [props.modelValue, props.options], measure, { flush: 'post', deep: true })

function onKeydown(event: KeyboardEvent, index: number) {
  const last = props.options.length - 1
  if (last < 0)
    return
  const nextIndex = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  }[event.key]
  if (nextIndex === undefined)
    return
  event.preventDefault()
  const target = props.options[nextIndex]
  if (!target)
    return
  emit('update:modelValue', target.value)
  root.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus()
}
</script>

<template>
  <div ref="root" class="h-seg" :class="{ 'has-thumb': !!thumb }" role="tablist" :aria-label="label">
    <span
      v-if="thumb"
      class="h-seg-thumb"
      :style="{ width: `${thumb.width}px`, transform: `translateX(${thumb.left}px)` }"
      aria-hidden="true"
    />
    <button
      v-for="(option, i) in options"
      :id="option.id"
      :key="option.value"
      type="button"
      role="tab"
      :aria-selected="modelValue === option.value"
      :aria-controls="option.controls"
      :tabindex="modelValue === option.value ? 0 : -1"
      @click="emit('update:modelValue', option.value)"
      @keydown="onKeydown($event, i)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
