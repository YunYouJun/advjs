<script setup lang="ts">
import { computed } from 'vue'

// Inset each quadrant slightly to exclude the illustrated seam.
const props = withDefaults(defineProps<{ scene?: string }>(), { scene: 'room' })
const frame = computed(() => {
  const right = ['wheel', 'night'].includes(props.scene)
  const bottom = ['seed', 'night'].includes(props.scene)
  return `${right ? 162 : 2} ${bottom ? 92 : 2} 156 86`
})
</script>

<template>
  <svg viewBox="0 0 156 86" aria-hidden="true">
    <svg :viewBox="frame" width="156" height="86" overflow="hidden">
      <image href="https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/book/summer.aa68404d8934.webp" width="320" height="180" preserveAspectRatio="none" />
    </svg>
  </svg>
</template>
