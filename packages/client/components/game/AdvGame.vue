<script lang="ts" setup>
// Game Instance
import type { AdvConfig } from '@advjs/types'
import type { VNodeChild } from 'vue'

import { useAppStore } from '@advjs/client'
import { computed, onBeforeUnmount, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useBeforeUnload } from '../../composables'
import { useAdvContext } from '../../composables/useAdvContext'
import { useAdvKeys } from '../../composables/useAdvKeys'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useAdvQuickSave } from '../../composables/useAdvQuickSave'
import { injectionAdvPlayer } from '../../constants'
import {
  resolveCameraShakeAmplitude,
  resolveStageCameraStyle,
  resolveStageFxStyle,
  resolveTransitionDurationMs,
} from '../../runtime/stage-fx'
import AdvAchievementToast from '../extras/AdvAchievementToast.vue'
import AdvStageEffects from '../scene/AdvStageEffects.vue'

const props = withDefaults(defineProps<{
  frontmatter?: AdvConfig
  /** Restrict shortcuts to the game's focus when embedded in an authoring surface. */
  keyControls?: 'page' | 'focus' | false
  /** In-memory embeds must allow the host page to close without a game prompt. */
  warnBeforeUnload?: boolean
}>(), { keyControls: 'page', warnBeforeUnload: true })

defineSlots<{
  default?: () => VNodeChild
  scene?: () => VNodeChild
  end?: () => VNodeChild
}>()

const { $adv } = useAdvContext()
provide(injectionAdvPlayer, true)

const curNode = computed(() => $adv.store.current)
const isNvl = computed(() => $adv.store.state.stage.reading?.mode === 'nvl')
const nvlReviewing = shallowRef(false)
watch(isNvl, (active) => {
  if (!active)
    nvlReviewing.value = false
})
const choiceMotion = useAdvMotionPreference()
const nvlFadeEnabled = computed(() => {
  const cue = $adv.resources.readingCueRef?.value
  return choiceMotion.value !== 'none' && cue?.value.transition === 'fade' && !cue.value.instant
})
const showsInlineNvlChoices = computed(() => (
  isNvl.value
  && curNode.value?.kind === 'choices'
  && $adv.store.state.stage.reading?.choiceStyle !== 'overlay'
))
const showsDialog = computed(() => (
  !isNvl.value && (curNode.value?.kind === 'dialog' || curNode.value?.kind === 'text')
))

// 添加提示，防止意外退出
if (props.warnBeforeUnload && !import.meta.env.DEV && typeof __DEV__ !== 'undefined' && !__DEV__)
  useBeforeUnload()

const app = useAppStore()
const quickSave = useAdvQuickSave($adv)
const container = useTemplateRef<{ $el: HTMLElement }>('container')
useAdvKeys($adv, { root: () => container.value?.$el, scope: () => props.keyControls })

const menuOpen = computed(() => app.menus.settings || app.showGlossary || app.showHistory || app.showSaveMenu || app.showLoadMenu)
watch([menuOpen, nvlReviewing], ([menu, reviewing]) => {
  $adv.$auto.paused.value = menu || reviewing
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => {
  quickSave.cancel()
  $adv.$auto.stop()
  void $adv.$audio.reset()
})

const choiceHeight = shallowRef(0)
const dialogHeight = shallowRef(0)
const toolbarHeight = shallowRef(0)
const controlsHeight = shallowRef(0)
const showToolbar = computed(() => (
  app.showUi
  && $adv.store.state.status !== 'waiting-activity'
  && !menuOpen.value
))

const shakeActive = ref(false)
const shakeAmplitude = ref(9)
const shakeDurationMs = ref(380)
let shakeTimer: ReturnType<typeof setTimeout> | undefined
let shakeRafId: number | undefined

function cancelPendingShake() {
  if (shakeRafId !== undefined) {
    cancelAnimationFrame(shakeRafId)
    shakeRafId = undefined
  }
  if (shakeTimer) {
    clearTimeout(shakeTimer)
    shakeTimer = undefined
  }
}

watch(choiceMotion, (value) => {
  if (value === 'none') {
    cancelPendingShake()
    shakeActive.value = false
  }
})

watch(() => (
  $adv.resources.cameraShakeCueRef
    ? $adv.resources.cameraShakeCueRef.value
    : $adv.resources.cameraCueRef?.value
), (cue) => {
  if (!cue)
    return
  if (cue.value.instant || choiceMotion.value === 'none') {
    cancelPendingShake()
    shakeActive.value = false
    return
  }
  if ('action' in cue.value && cue.value.action !== 'shake')
    return

  cancelPendingShake()
  shakeAmplitude.value = resolveCameraShakeAmplitude(cue.value.intensity)
  shakeDurationMs.value = resolveTransitionDurationMs(cue.value.duration, 380, choiceMotion.value)
  shakeActive.value = false
  if (shakeDurationMs.value <= 0)
    return
  shakeRafId = requestAnimationFrame(() => {
    shakeRafId = undefined
    shakeActive.value = true
    shakeTimer = setTimeout(() => {
      shakeActive.value = false
      shakeTimer = undefined
    }, shakeDurationMs.value)
  })
})

onBeforeUnmount(cancelPendingShake)

const stageFxStyle = computed(() => resolveStageFxStyle(
  $adv.store.state.stage.fx,
  {
    durationMs: $adv.resources.stageFxCueRef?.value?.value.duration,
    motion: choiceMotion.value,
  },
))

const stageCameraStyle = computed(() => resolveStageCameraStyle(
  $adv.store.state.stage.camera,
  {
    durationMs: $adv.resources.cameraCueRef?.value?.value.duration,
    easing: $adv.resources.cameraCueRef?.value?.value.easing,
    motion: choiceMotion.value,
  },
))

const stageViewportStyle = computed(() => {
  const transitions: string[] = []
  if (stageCameraStyle.value.transition !== 'none')
    transitions.push(stageCameraStyle.value.transition)
  if (stageFxStyle.value.transitionDurationMs > 0)
    transitions.push(`filter ${stageFxStyle.value.transitionDurationMs}ms ease`)
  return {
    'filter': stageFxStyle.value.filter ?? 'none',
    'transform': stageCameraStyle.value.transform,
    'transition': transitions.length ? transitions.join(', ') : 'none',
    '--adv-camera-shake-amp': `${shakeAmplitude.value}px`,
    '--adv-camera-shake-duration': `${shakeDurationMs.value}ms`,
  }
})
</script>

<template>
  <AdvContainer
    ref="container"
    class="adv-game-root"
    data-adv-key-controls
    :tabindex="keyControls ? -1 : undefined"
    text="white"
    :config="$adv.config?.value"
    :theme="$adv.themeConfig.value"
    :content-style="{
      '--adv-dialog-controls-height': `${controlsHeight}px`,
      '--adv-toolbar-height': `${showToolbar ? toolbarHeight : 0}px`,
      '--adv-choice-height': `${choiceHeight}px`,
      '--adv-dialog-height': `${showsDialog && app.showUi ? dialogHeight : 0}px`,
    }"
    @pointerdown.capture="$adv.$audio.unlock()"
    @keydown.capture="$adv.$audio.unlock()"
  >
    <div class="adv-game bg-black size-full absolute overflow-hidden" :class="{ 'has-choices': curNode?.kind === 'choices' }">
      <div
        class="adv-stage-viewport size-full inset-0 absolute"
        :class="{ 'is-camera-shaking': shakeActive }"
        :style="stageViewportStyle"
      >
        <AdvScene />
        <AdvPixiCanvas v-if="$adv.config.value.features?.pixi !== false" />
        <slot name="scene" />
        <AdvCg />
        <AdvTachieBox v-show="!$adv.store.state.stage.cg" class="z-1" :tachies-map="$adv.resources.tachiesMapRef.value" />
      </div>

      <AdvStageEffects />

      <slot />
    </div>

    <div class="adv-ui absolute" w="full" h="full">
      <BaseLayer v-if="!app.showUi" />

      <AdvBlack v-if="!isNvl && curNode?.kind === 'narration'" class="z-9" :node="curNode" />

      <Transition name="adv-nvl-fade" :css="nvlFadeEnabled">
        <AdvNvlBox v-if="isNvl" v-show="app.showUi" class="z-4" @reviewing="nvlReviewing = $event" />
      </Transition>

      <Transition enter-active-class="animate-fade-in-up" leave-active-class="animate-fade-out-down">
        <AdvDialogBox v-if="curNode && showsDialog" v-show="app.showUi" :node="curNode" class="z-2 animate-duration-200" @resize="dialogHeight = $event" />
      </Transition>

      <Transition name="adv-choice" :css="choiceMotion !== 'none'">
        <AdvChoice v-if="curNode && !showsInlineNvlChoices" v-show="curNode.kind === 'choices'" :node="curNode" class="z-10" @resize="choiceHeight = $event" />
      </Transition>

      <Transition enter-active-class="animate-fade-in-up" leave-active-class="animate-fade-out-down">
        <DialogControls v-show="app.showUi" class="z-20 animate-duration-200" @resize="controlsHeight = $event" />
      </Transition>

      <Transition :css="choiceMotion !== 'none'" enter-active-class="animate-fade-in" leave-active-class="animate-fade-out">
        <slot v-if="$adv.store.state.status === 'ended'" name="end">
          <AdvEnd />
        </slot>
      </Transition>

      <AdvActivity v-if="$adv.store.state.status === 'waiting-activity'" />

      <AdvGameModals />
    </div>
    <template #controls>
      <AdvGameUI v-show="showToolbar" @resize="toolbarHeight = $event" />
      <AdvAchievementToast v-if="$adv.extras && !menuOpen" />
    </template>
  </AdvContainer>
</template>

<style scoped>
.adv-nvl-fade-enter-active,
.adv-nvl-fade-leave-active {
  transition: opacity 220ms ease;
}

.adv-nvl-fade-enter-from,
.adv-nvl-fade-leave-to {
  opacity: 0;
}

.adv-game-root:focus:not(:focus-visible) {
  outline: none;
}

.adv-stage-viewport {
  transform-origin: center center;
}

.adv-stage-viewport.is-camera-shaking {
  animation: adv-camera-shake var(--adv-camera-shake-duration, 380ms) ease-out both;
}

@keyframes adv-camera-shake {
  0%,
  100% {
    translate: 0 0;
  }
  15% {
    translate: calc(var(--adv-camera-shake-amp, 9px) * -1) calc(var(--adv-camera-shake-amp, 9px) * 0.45);
  }
  30% {
    translate: var(--adv-camera-shake-amp, 9px) calc(var(--adv-camera-shake-amp, 9px) * -0.45);
  }
  45% {
    translate: calc(var(--adv-camera-shake-amp, 9px) * -0.7) calc(var(--adv-camera-shake-amp, 9px) * -0.35);
  }
  60% {
    translate: calc(var(--adv-camera-shake-amp, 9px) * 0.55) calc(var(--adv-camera-shake-amp, 9px) * 0.25);
  }
  80% {
    translate: calc(var(--adv-camera-shake-amp, 9px) * -0.25) 0;
  }
}

.adv-game {
  isolation: isolate;
}

.adv-game,
.adv-ui {
  --adv-stage-top: max(
    0px,
    (var(--adv-toolbar-height, 0px) - var(--adv-stage-offset, 0px)) / var(--adv-screen-scale, 1)
  );
}

.adv-ui {
  --adv-control-target: calc(36px / var(--adv-screen-scale, 1));
  --adv-control-bottom: calc(8px / var(--adv-screen-scale, 1));
  --adv-control-left: calc(16px / var(--adv-screen-scale, 1));
  --adv-control-right: calc(16px / var(--adv-screen-scale, 1));
}
@media (any-pointer: coarse) {
  .adv-ui {
    --adv-control-target: calc(44px / var(--adv-screen-scale, 1));
  }
}
@container adv-viewport (max-width: 600px) {
  .adv-ui {
    --adv-control-target: calc(44px / var(--adv-screen-scale, 1));
  }
}
.is-portrait-phone .adv-game,
.is-portrait-phone .adv-ui {
  --adv-control-bottom: max(8px, env(safe-area-inset-bottom, 0px));
}
.is-portrait-phone .adv-game.has-choices {
  --adv-tachie-bottom: min(
    60%,
    calc(var(--adv-choice-height) + var(--adv-dialog-controls-height) + var(--adv-control-bottom) + 16px)
  );
}
</style>
