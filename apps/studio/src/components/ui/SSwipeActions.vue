<script setup lang="ts">
import { ref } from 'vue'

withDefaults(defineProps<{
  disabled?: boolean
}>(), {
  disabled: false,
})

const open = ref(false)
let startX = 0
let startY = 0
let tracking = false

function onTouchStart(event: TouchEvent) {
  const touch = event.touches[0]
  if (!touch)
    return
  startX = touch.clientX
  startY = touch.clientY
  tracking = true
}

function onTouchMove(event: TouchEvent) {
  if (!tracking)
    return
  const touch = event.touches[0]
  if (!touch)
    return
  const dx = touch.clientX - startX
  const dy = touch.clientY - startY
  if (Math.abs(dy) > Math.abs(dx)) {
    tracking = false
    return
  }
  if (dx < -36)
    open.value = true
  else if (dx > 24)
    open.value = false
}

function onTouchEnd() {
  tracking = false
}

function close() {
  open.value = false
}

defineExpose({ close })
</script>

<template>
  <div
    class="s-swipe-actions"
    :class="{ 's-swipe-actions--open': open && !disabled }"
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
  >
    <div class="s-swipe-actions__content">
      <slot />
    </div>
    <div v-if="$slots.actions && !disabled" class="s-swipe-actions__trail">
      <slot name="actions" :close="close" />
    </div>
  </div>
</template>

<style scoped>
.s-swipe-actions {
  position: relative;
  display: flex;
  align-items: stretch;
  overflow: hidden;
  border-radius: inherit;
}

.s-swipe-actions__content {
  flex: 1;
  min-width: 0;
}

.s-swipe-actions__trail {
  display: flex;
  align-items: stretch;
  flex-shrink: 0;
  gap: 2px;
}

@media (hover: none) and (pointer: coarse) {
  .s-swipe-actions__trail {
    max-width: 0;
    overflow: hidden;
    transition: max-width var(--adv-duration-fast) var(--adv-ease-default);
  }

  .s-swipe-actions--open .s-swipe-actions__trail {
    max-width: 180px;
  }
}
</style>
