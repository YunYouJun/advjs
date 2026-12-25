<script setup lang="ts">
import type { CameraFlashColor } from '@advjs/types'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useAdvContext } from '../../composables/useAdvContext'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { resolveStageFxStyle, resolveTransitionDurationMs } from '../../runtime/stage-fx'

const { $adv } = useAdvContext()
const motion = useAdvMotionPreference()

const flashVisible = ref(false)
const flashColor = ref<CameraFlashColor>('white')
const flashDurationMs = ref(360)
let flashTimer: ReturnType<typeof setTimeout> | undefined
let flashRafId: number | undefined

const fxCue = computed(() => $adv.resources.stageFxCueRef?.value)
const fxStyle = computed(() => resolveStageFxStyle(
  $adv.store.state.stage.fx,
  {
    durationMs: fxCue.value?.value.duration,
    motion: motion.value,
  },
))

const tintStyle = computed(() => ({
  backgroundColor: fxStyle.value.tint ?? 'transparent',
  opacity: fxStyle.value.tint ? 1 : 0,
  transition: fxStyle.value.transitionDurationMs > 0
    ? `opacity ${fxStyle.value.transitionDurationMs}ms ease, background-color ${fxStyle.value.transitionDurationMs}ms ease`
    : 'none',
}))

const vignetteStyle = computed(() => ({
  opacity: fxStyle.value.vignetteOpacity,
  transition: fxStyle.value.transitionDurationMs > 0
    ? `opacity ${fxStyle.value.transitionDurationMs}ms ease`
    : 'none',
}))

const flashStyle = computed(() => ({
  '--adv-camera-flash-duration': `${flashDurationMs.value}ms`,
}))

function cancelPendingFlash() {
  if (flashRafId !== undefined) {
    cancelAnimationFrame(flashRafId)
    flashRafId = undefined
  }
  if (flashTimer) {
    clearTimeout(flashTimer)
    flashTimer = undefined
  }
}

watch(motion, (value) => {
  if (value === 'none') {
    cancelPendingFlash()
    flashVisible.value = false
  }
})

watch(() => (
  $adv.resources.cameraFlashCueRef
    ? $adv.resources.cameraFlashCueRef.value
    : $adv.resources.cameraCueRef?.value
), (cue) => {
  if (!cue)
    return
  if (cue.value.instant || motion.value === 'none') {
    cancelPendingFlash()
    flashVisible.value = false
    return
  }
  if ('action' in cue.value && cue.value.action !== 'flash')
    return

  cancelPendingFlash()
  flashColor.value = cue.value.color ?? 'white'
  flashDurationMs.value = resolveTransitionDurationMs(cue.value.duration, 360, motion.value)
  flashVisible.value = false
  if (flashDurationMs.value <= 0)
    return
  flashRafId = requestAnimationFrame(() => {
    flashRafId = undefined
    flashVisible.value = true
    flashTimer = setTimeout(() => {
      flashVisible.value = false
      flashTimer = undefined
    }, flashDurationMs.value)
  })
})

onBeforeUnmount(cancelPendingFlash)
</script>

<template>
  <div class="adv-stage-effects" aria-hidden="true">
    <div
      class="adv-stage-effects__tint"
      :data-fx-preset="$adv.store.state.stage.fx?.preset ?? 'none'"
      :style="tintStyle"
    />
    <div class="adv-stage-effects__vignette" :style="vignetteStyle" />
    <div
      v-if="flashVisible"
      class="adv-stage-effects__flash"
      :data-flash-color="flashColor"
      :style="flashStyle"
    />
  </div>
</template>

<style scoped>
.adv-stage-effects,
.adv-stage-effects__tint,
.adv-stage-effects__vignette,
.adv-stage-effects__flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.adv-stage-effects {
  z-index: 7;
}

.adv-stage-effects__vignette {
  background: radial-gradient(circle at center, transparent 42%, rgb(0 0 0 / 82%) 100%);
}

.adv-stage-effects__flash {
  animation: adv-camera-flash var(--adv-camera-flash-duration, 360ms) ease-out both;
}

.adv-stage-effects__flash[data-flash-color='white'] {
  background: white;
}

.adv-stage-effects__flash[data-flash-color='black'] {
  background: black;
}

.adv-stage-effects__flash[data-flash-color='red'] {
  background: rgb(220 38 38);
}

@keyframes adv-camera-flash {
  0% {
    opacity: 0;
  }
  20% {
    opacity: 0.92;
  }
  100% {
    opacity: 0;
  }
}
</style>
