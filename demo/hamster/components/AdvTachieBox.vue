<script setup lang="ts">
import type { TachieState } from '@advjs/client'
import { useAdvContext, useAdvSettingsControls, useAppStore, useThemeConfig } from '@advjs/client'
import StageCast from '@advjs/client/components/tachie/AdvTachieBox.vue'
import { useElementSize } from '@vueuse/core'
import { computed, reactive, useTemplateRef } from 'vue'

const props = defineProps<{ tachiesMap: Map<string, TachieState> }>()
const { $adv } = useAdvContext()
const app = useAppStore()
const { motion } = useAdvSettingsControls()
const loaded = reactive(new Set<string>())
const { width, height } = useElementSize(useTemplateRef('stage'))

const theme = useThemeConfig<{ cutaways?: Record<string, string> }>()

// Resolve the framing from the restored stage, never a timer or node number.
// The regular cast stays in view until the matching illustration loads.
const opening = computed(() => $adv.store.state.cursor.chapterId === 'hamster-cage'
  && props.tachiesMap.get('observer')?.status === 'curious'
  && props.tachiesMap.get('pet-hamster')?.status === 'running')
// Resolve one image per shot from the actual stage, including rotated and
// embedded games. WebKit can otherwise fetch both sizes of a dynamic picture.
const plates = computed(() => opening.value && width.value && height.value
  ? ['feeding', 'observatory', 'wheel'].flatMap((name) => {
      const art = theme.value.cutaways
      const portrait = height.value > width.value ? art?.[`${name}-portrait`] : undefined
      const src = portrait ?? art?.[name]
      return src ? [{ name, src }] : []
    })
  : [])

const shot = computed(() => {
  if (!app.showTachie || !opening.value)
    return
  const kind = $adv.store.current?.kind
  const reader = props.tachiesMap.has('reader')
  const name = !reader || kind === 'choices' ? 'feeding' : kind === 'narration' ? 'wheel' : 'observatory'
  return plates.value.find(plate => plate.name === name && loaded.has(plate.src))?.name
})
</script>

<template>
  <div ref="stage" class="hamster-stage" :data-motion="motion" :data-shot="shot">
    <div
      v-for="plate in plates" :key="plate.src" class="cutaway"
      :class="{ active: shot === plate.name, wheel: plate.name === 'wheel' }"
      :style="plate.name === 'wheel' ? { '--ambient': `url(${plate.src})` } : undefined"
      aria-hidden="true"
    >
      <img :src="plate.src" alt="" @load="loaded.add(plate.src)" @error="loaded.delete(plate.src)">
    </div>
    <StageCast :tachies-map="tachiesMap" />
  </div>
</template>

<style scoped lang="scss">
.hamster-stage,
.cutaway {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.hamster-stage {
  --wheel-height: min(var(--adv-screen-height), calc(var(--adv-screen-width) * 1.24));
  --wheel-top: calc((var(--adv-screen-height) - var(--wheel-height)) * 0.28);
}

.cutaway {
  display: block;
  opacity: 0;

  &.active {
    opacity: 1;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 34%;
  }
}

[data-motion='full'] .cutaway {
  @media (prefers-reduced-motion: no-preference) {
    transition: opacity 200ms ease-in;
  }
}

// The group is isolated so a speaking actor's portrait z-index cannot spill
// over the shot. Hidden layers keep their original animation and save state.
[data-shot] :deep(.adv-tachie-box) {
  isolation: isolate;
}

[data-shot]:not([data-shot='wheel']) :deep(.adv-tachie-box),
[data-shot='wheel'] :deep(.tachie-slot:not(.has-sprite)) {
  opacity: 0;
}

.wheel {
  background: var(--adv-theme-night);
  isolation: isolate;

  &::before {
    position: absolute;
    inset: -2rem;
    z-index: -1;
    background: var(--ambient) center / cover;
    filter: blur(1.25rem) brightness(56%);
    mask-image: linear-gradient(black 45%, transparent 94%);
    content: '';
  }

  img {
    position: absolute;
    top: var(--wheel-top);
    left: 50%;
    height: var(--wheel-height);
    width: auto;
    max-width: none;
    transform: translateX(-50%);
    mask-image: linear-gradient(to bottom, black 81%, transparent);
  }
}

// Align the six-frame sprite's bottom anchor with the inner brass rim.
[data-adv-ui='game'] [data-shot='wheel'] :deep(.adv-tachie-box .tachie-slot.has-sprite) {
  top: var(--wheel-top);
  bottom: auto;
  left: 49.6%;
  width: calc(var(--wheel-height) * 0.7);
  height: calc(var(--wheel-height) * 0.745);
}

[data-shot='wheel'] :deep(.tachie-sprite) {
  width: 100%;
  filter: drop-shadow(0 4px 3px rgb(39 19 6 / 35%));
}

[data-motion='none'] :deep(.tachie-sprite) {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .hamster-stage :deep(.tachie-sprite) {
    animation: none;
  }
}
</style>
