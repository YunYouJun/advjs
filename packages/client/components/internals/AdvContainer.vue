<script setup lang="ts">
import type { AdvConfig, ThemeConfig } from '@advjs/types'
import { themeConfigSymbol } from '@advjs/core'
import { provideLocal, useElementSize } from '@vueuse/core'
import { computed, provide, ref } from 'vue'
import { provideGameColorMode } from '../../composables/useGameColorMode'
import { useGameUiTheme } from '../../composables/useGameUiTheme'
import { injectionAdvContent, injectionAdvScale } from '../../constants'
import { useAppStore } from '../../stores'
import '../../styles/game-ui.scss'

const props = withDefaults(defineProps<{
  width?: number
  meta?: any
  scale?: number
  contentStyle?: object

  config?: AdvConfig
  theme?: ThemeConfig
  colorModeStorageKey?: string | false
}>(), { colorModeStorageKey: undefined })
const app = useAppStore()
const { colorScheme: themeColorScheme, style: themeStyle, config: themeConfig } = useGameUiTheme(() => props.theme)
provide(themeConfigSymbol, themeConfig)
const { colorScheme } = provideGameColorMode(themeColorScheme, props.colorModeStorageKey)

const container = ref<HTMLDivElement>()
const advContentRef = ref<HTMLDivElement>()
const containerSize = useElementSize(container)

// aspect
const advAspect = computed(() => props.config?.aspectRatio || (16 / 9))
const advWidth = computed(() => props.config?.canvasWidth || 1920)
// To honor the aspect ratio more as possible, we need to approximate the height to the next integer.
const advHeight = computed(() => Math.ceil(advWidth.value / advAspect.value))
const responsive = computed(() => props.config?.viewportFit === 'responsive')

const width = computed(() => props.width ? props.width : containerSize.width.value)
const height = computed(() => props.width ? props.width / advAspect.value : containerSize.height.value)
const contentWidth = computed(() => responsive.value
  ? app.isHorizontal ? width.value : height.value
  : advWidth.value,
)
const contentHeight = computed(() => responsive.value
  ? app.isHorizontal ? height.value : width.value
  : advHeight.value,
)

const screenAspect = computed(() => app.isHorizontal ? width.value / height.value : height.value / width.value)

const scale = computed(() => {
  if (props.scale)
    return props.scale
  if (responsive.value)
    return 1

  if (screenAspect.value < advAspect.value)
    return app.isHorizontal ? (width.value / advWidth.value) : (height.value / advWidth.value)

  return app.isHorizontal ? (height.value * advAspect.value) / advWidth.value : (width.value / advHeight.value)
})

const containerStyle = computed(() => props.width
  ? {
      width: `${props.width}px`,
      height: `${props.width / advAspect.value}px`,
    }
  : {},
)

const contentStyle = computed(() => ({
  ...props.contentStyle,
  '--adv-screen-width': `${contentWidth.value}px`,
  '--adv-screen-height': `${contentHeight.value}px`,
  '--adv-screen-scale': scale.value,
  // The unscaled toolbar can sit partly or entirely in the letterbox above a fixed stage.
  '--adv-stage-offset': `${Math.max(0, ((app.isHorizontal ? height.value : width.value) - contentHeight.value * scale.value) / 2)}px`,
  'transform': `translate(-50%, -50%) scale(${scale.value}) rotate(${app.rotation}deg)`,
}))

// System controls rotate with the game but keep their unscaled hit targets.
const viewportStyle = computed(() => ({
  '--adv-viewport-width': `${app.isHorizontal ? width.value : height.value}px`,
  '--adv-viewport-height': `${app.isHorizontal ? height.value : width.value}px`,
  '--adv-viewport-turn': `${app.rotation}deg`,
}))

const className = computed(() => ({
  'is-narrow-stage': contentWidth.value * scale.value <= 480,
  'is-short-stage': contentHeight.value * scale.value <= 500 && contentWidth.value * scale.value <= 1024,
  'is-portrait-phone': responsive.value && contentWidth.value <= 600 && contentHeight.value > contentWidth.value,
  'select-none': !props.config?.selectable,
}))

provideLocal(injectionAdvScale, scale)
provideLocal(injectionAdvContent, advContentRef)
</script>

<template>
  <div
    ref="container"
    class="adv-screen size-full relative overflow-hidden" bg="black"
    data-adv-ui="game"
    :data-adv-color-scheme="colorScheme"
    :class="className"
    :style="[themeStyle, containerStyle, viewportStyle]"
  >
    <div
      id="adv-content"
      ref="advContentRef"
      class="flex h-$adv-screen-height w-$adv-screen-width relative"
      :class="{
        transition: app.transition,
      }"
      :style="contentStyle"
    >
      <slot />
    </div>
    <slot name="controls" />
  </div>
</template>

<style lang="scss">
// #adv-container will be hidden by adblock plugin

#adv-content {
  isolation: isolate;
  @apply left-1/2 top-1/2;
  // Focused modal pagination must not scroll the logical canvas on resize.
  overflow: clip;
  // Match the logical game canvas, including responsive embedded previews.
  container: adv-game / inline-size;
}

// Modals in the stage cover the unscaled system controls as well.
.adv-screen:has(.modal-mask) > #adv-content {
  z-index: 10;
}

.adv-screen {
  container: adv-viewport / inline-size;
  // `overflow: hidden` still allows focused choices to scroll this canvas.
  // A clipped canvas keeps the centered 16:9 stage fixed after interactions.
  overflow: clip;
}
</style>
