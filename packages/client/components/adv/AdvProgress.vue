<script lang="ts" setup>
import { computed, getCurrentInstance } from 'vue'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'

const props = defineProps<{
  /**
   * 百分比 0-1
   */
  percentage: number
  label?: string
}>()

const motion = useAdvMotionPreference()
const instance = getCurrentInstance()
const accessibleLabel = computed(() => {
  if (props.label)
    return props.label
  const translator = instance?.appContext.config.globalProperties.$t
  if (typeof translator === 'function')
    return String(translator('save.loading'))
  return 'Loading'
})

const percentValue = computed(() => {
  if (!Number.isFinite(props.percentage))
    return 0
  return Math.round(Math.min(1, Math.max(0, props.percentage)) * 100)
})
</script>

<template>
  <div
    class="adv-progress-bar-track"
    role="progressbar"
    :aria-label="accessibleLabel"
    :aria-valuenow="percentValue"
    aria-valuemin="0"
    aria-valuemax="100"
    :data-motion="motion"
  >
    <div class="adv-progress-bar-inner" :style="{ width: `${percentValue}%` }" />
  </div>
</template>

<style lang="scss">
.adv-progress-bar {
  &-track {
    display: flex;
    align-items: center;
    margin: 60px auto;
    width: 100%;
    height: 10px;
    border-radius: var(--adv-control-radius, 4px);
    background-color: var(--adv-border-subtle, color-mix(in srgb, var(--adv-c-text, currentColor) 14%, transparent));
    overflow: hidden;
  }

  &-inner {
    height: 100%;
    transition: width 240ms ease;
    background-color: var(--adv-c-primary, #0078e7);
  }
}

.adv-progress-bar-track[data-motion='reduced'] .adv-progress-bar-inner {
  transition-duration: 80ms;
}

.adv-progress-bar-track[data-motion='none'] .adv-progress-bar-inner {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .adv-progress-bar-inner {
    transition: none;
  }
}
</style>
