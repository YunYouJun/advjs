<script setup lang="ts">
import { ref } from 'vue'

withDefaults(defineProps<{
  padded?: boolean
  fullscreen?: boolean
  scrollY?: boolean
}>(), {
  padded: false,
  fullscreen: false,
  scrollY: true,
})

const containerRef = ref<HTMLElement | null>(null)

function scrollToBottom(duration = 0) {
  const el = containerRef.value
  if (!el)
    return
  el.scrollTo({
    top: el.scrollHeight,
    behavior: duration > 0 ? 'smooth' : 'auto',
  })
}

function scrollToTop(duration = 0) {
  const el = containerRef.value
  if (!el)
    return
  el.scrollTo({
    top: 0,
    behavior: duration > 0 ? 'smooth' : 'auto',
  })
}

function getScrollElement(): Promise<HTMLElement | null> {
  return Promise.resolve(containerRef.value)
}

defineExpose({
  $el: containerRef,
  scrollEl: containerRef,
  getScrollElement,
  scrollToBottom,
  scrollToTop,
})
</script>

<template>
  <div
    ref="containerRef"
    class="s-content"
    :class="{
      's-content--padded': padded,
      's-content--fullscreen': fullscreen,
      's-content--no-scroll': !scrollY,
    }"
  >
    <slot />
  </div>
</template>

<style scoped>
.s-content {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  box-sizing: border-box;
}

.s-content--padded {
  padding: var(--adv-space-md);
}

.s-content--fullscreen {
  display: flex;
  flex-direction: column;
}

.s-content--no-scroll {
  overflow: hidden;
}
</style>
