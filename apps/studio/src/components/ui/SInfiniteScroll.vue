<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import SSpinner from './SSpinner.vue'

const props = withDefaults(defineProps<{
  disabled?: boolean
  loadingText?: string
  rootMargin?: string
}>(), {
  disabled: false,
  loadingText: '',
  rootMargin: '120px',
})

const emit = defineEmits<{
  load: [done: () => void]
}>()

const sentinelRef = ref<HTMLElement | null>(null)
const isLoading = ref(false)
let observer: IntersectionObserver | null = null

function triggerLoad() {
  if (props.disabled || isLoading.value)
    return
  isLoading.value = true
  emit('load', () => {
    isLoading.value = false
  })
}

function setupObserver() {
  observer?.disconnect()
  observer = null
  if (props.disabled || !sentinelRef.value || typeof IntersectionObserver === 'undefined')
    return
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some(entry => entry.isIntersecting))
        triggerLoad()
    },
    { rootMargin: props.rootMargin },
  )
  observer.observe(sentinelRef.value)
}

onMounted(setupObserver)
watch(() => props.disabled, setupObserver)
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div v-if="!disabled" ref="sentinelRef" class="s-infinite-scroll">
    <template v-if="isLoading">
      <SSpinner size="sm" />
      <span v-if="loadingText" class="s-infinite-scroll__text">{{ loadingText }}</span>
    </template>
  </div>
</template>

<style scoped>
.s-infinite-scroll {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--adv-space-xs);
  min-height: 40px;
  padding: var(--adv-space-sm);
  color: var(--adv-text-tertiary);
  font-size: var(--adv-font-body-sm);
}
</style>
