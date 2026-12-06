<script setup lang="ts">
import { ref } from 'vue'
import SSpinner from './SSpinner.vue'

const props = withDefaults(defineProps<{
  disabled?: boolean
  threshold?: number
}>(), {
  disabled: false,
  threshold: 64,
})

const emit = defineEmits<{
  refresh: [complete: () => void]
}>()

const pullDistance = ref(0)
const isRefreshing = ref(false)
let startY = 0
let tracking = false

function onTouchStart(event: TouchEvent) {
  if (props.disabled || isRefreshing.value)
    return
  const host = (event.currentTarget as HTMLElement | null)?.parentElement
  if (host && host.scrollTop > 0)
    return
  startY = event.touches[0]?.clientY ?? 0
  tracking = true
}

function onTouchMove(event: TouchEvent) {
  if (!tracking || props.disabled || isRefreshing.value)
    return
  const dy = (event.touches[0]?.clientY ?? 0) - startY
  pullDistance.value = dy > 0 ? Math.min(dy * 0.5, props.threshold * 1.5) : 0
}

function onTouchEnd() {
  if (!tracking)
    return
  tracking = false
  if (pullDistance.value >= props.threshold && !isRefreshing.value) {
    isRefreshing.value = true
    pullDistance.value = props.threshold * 0.75
    emit('refresh', () => {
      isRefreshing.value = false
      pullDistance.value = 0
    })
  }
  else {
    pullDistance.value = 0
  }
}
</script>

<template>
  <div
    class="s-pull-refresh"
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
  >
    <div
      v-if="pullDistance > 0 || isRefreshing"
      class="s-pull-refresh__indicator"
      :style="{ height: `${Math.max(pullDistance, isRefreshing ? 40 : 0)}px` }"
    >
      <SSpinner v-if="isRefreshing" size="sm" />
    </div>
    <slot />
  </div>
</template>

<style scoped>
.s-pull-refresh {
  position: relative;
  min-height: 100%;
}

.s-pull-refresh__indicator {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: var(--adv-primary);
  transition: height var(--adv-duration-fast) var(--adv-ease-default);
}
</style>
