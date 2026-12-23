<script lang="ts" setup>
// Game Instance
import type { AdvConfig } from '@advjs/types'
import type { VNodeChild } from 'vue'

import { useAppStore } from '@advjs/client'
import { computed, onBeforeUnmount, provide, shallowRef, useTemplateRef, watch } from 'vue'
import { useBeforeUnload } from '../../composables'
import { useAdvContext } from '../../composables/useAdvContext'
import { useAdvKeys } from '../../composables/useAdvKeys'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useAdvQuickSave } from '../../composables/useAdvQuickSave'
import { injectionAdvPlayer } from '../../constants'
import AdvAchievementToast from '../extras/AdvAchievementToast.vue'

const props = withDefaults(defineProps<{
  frontmatter?: AdvConfig
  /** Restrict shortcuts to the game's focus when embedded in an authoring surface. */
  keyControls?: 'page' | 'focus' | false
}>(), { keyControls: 'page' })

defineSlots<{
  default?: () => VNodeChild
  scene?: () => VNodeChild
  end?: () => VNodeChild
}>()

const { $adv } = useAdvContext()
provide(injectionAdvPlayer, true)

const curNode = computed(() => $adv.store.current)
const showsDialog = computed(() => (
  curNode.value?.kind === 'dialog' || curNode.value?.kind === 'text'
))

// 添加提示，防止意外退出
if (!import.meta.env.DEV && typeof __DEV__ !== 'undefined' && !__DEV__)
  useBeforeUnload()

const app = useAppStore()
const quickSave = useAdvQuickSave($adv)
const container = useTemplateRef<{ $el: HTMLElement }>('container')
useAdvKeys($adv, { root: () => container.value?.$el, scope: () => props.keyControls })

watch(() => app.menus.settings || app.showGlossary || app.showHistory || app.showSaveMenu || app.showLoadMenu, (paused) => {
  $adv.$auto.paused.value = paused
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => {
  quickSave.cancel()
  $adv.$auto.stop()
  void $adv.$audio.reset()
})

const choiceMotion = useAdvMotionPreference()
const choiceHeight = shallowRef(0)
const dialogHeight = shallowRef(0)
const toolbarHeight = shallowRef(0)
const controlsHeight = shallowRef(0)
const showToolbar = computed(() => (
  app.showUi
  && $adv.store.state.status !== 'waiting-activity'
  && !app.menus.settings && !app.showGlossary && !app.showHistory && !app.showSaveMenu && !app.showLoadMenu
))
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
    <div class="adv-game bg-black size-full absolute" :class="{ 'has-choices': curNode?.kind === 'choices' }">
      <AdvScene />
      <AdvPixiCanvas />
      <slot name="scene" />
      <AdvCg />
      <AdvTachieBox v-show="!$adv.store.state.stage.cg" class="z-1" :tachies-map="$adv.resources.tachiesMapRef.value" />

      <AdvBlack v-if="curNode?.kind === 'narration'" class="z-9" :node="curNode" />

      <slot />
    </div>

    <div class="adv-ui absolute" w="full" h="full">
      <BaseLayer v-if="!app.showUi" />

      <Transition enter-active-class="animate-fade-in-up" leave-active-class="animate-fade-out-down">
        <AdvDialogBox v-if="curNode && showsDialog" v-show="app.showUi" :node="curNode" class="z-2 animate-duration-200" @resize="dialogHeight = $event" />
      </Transition>

      <Transition name="adv-choice" :css="choiceMotion !== 'none'">
        <AdvChoice v-if="curNode" v-show="curNode.kind === 'choices'" :node="curNode" class="z-3" @resize="choiceHeight = $event" />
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
      <AdvAchievementToast v-if="$adv.extras" />
    </template>
  </AdvContainer>
</template>

<style scoped>
.adv-game-root:focus:not(:focus-visible) {
  outline: none;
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
