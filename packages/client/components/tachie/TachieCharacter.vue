<script setup lang="ts">
import type { TachieState } from '@advjs/client'
import type { AdvTachie } from '@advjs/types'
import { useAdvContext } from '@advjs/client'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { dialogueSpeaker } from '../../runtime/dialogue-speaker'
import { spritesheetDimensionDiagnostic } from '../../runtime/resource-diagnostics'

const props = withDefaults(defineProps<{
  tachie: TachieState
  characterId: string
  leaving?: boolean
  instant?: boolean
}>(), {
  leaving: false,
  instant: false,
})

const { $adv } = useAdvContext()
const advStore = $adv.store
const motion = useAdvMotionPreference()

const active = computed(() => !props.leaving && dialogueSpeaker($adv.gameConfig.value.characters, advStore.current)?.id === props.characterId)

const failed = shallowRef<string[]>([])
const variants = computed(() => $adv.resources.charactersMap.get(props.characterId)?.tachies)
watch([variants, () => props.tachie.status], () => {
  failed.value = []
})
const status = computed(() => {
  const selected = variants.value?.[props.tachie.status]
  return selected?.src && !failed.value.includes(selected.src) ? props.tachie.status : 'default'
})
const candidate = computed(() => {
  const variant = variants.value?.[status.value]
  return variant?.src && !failed.value.includes(variant.src) ? variant : undefined
})
const layer = $adv.chapterMedia?.imageLayer()
const visible = shallowRef<AdvTachie>()
const curTachie = computed(() => layer ? visible.value : candidate.value)
if (layer) {
  watch([candidate, status], async ([next, variant], _, cleanup) => {
    if (!next) {
      layer.clear()
      visible.value = undefined
      return
    }
    let stale = false
    cleanup(() => {
      stale = true
    })
    try {
      const image = await layer.show(next.src, visible.value?.src)
      if (!image || stale)
        return
      const mismatch = next.sprite && spritesheetDimensionDiagnostic(props.characterId, variant, next.sprite, {
        width: image.naturalWidth,
        height: image.naturalHeight,
      })
      if (mismatch) {
        if (!$adv.compileDiagnostics.value.some(item => item.message === mismatch.message))
          $adv.compileDiagnostics.value = [...$adv.compileDiagnostics.value, mismatch]
        failed.value = [...failed.value, next.src]
        return
      }
      visible.value = next
    }
    catch {
      if (!stale)
        failed.value = [...failed.value, next.src]
    }
  }, { immediate: true })
  onBeforeUnmount(layer.clear)
}
function afterLeave() {
  if (visible.value)
    layer?.settled(visible.value.src)
}

function imageError(event: Event) {
  const src = (event.target as HTMLImageElement).getAttribute('src')
  if (src && src === curTachie.value?.src)
    failed.value = [...failed.value, src]
}

const speaking = computed(() => active.value && motion.value === 'full' && $adv.$auto.speaking.value)

const position = computed(() => {
  const value = props.tachie.position
  if (value === 'left')
    return 24
  if (value === 'right')
    return 76
  if (value === 'center' || value === undefined)
    return 50
  return Math.max(5, Math.min(95, value <= 1 ? value * 100 : value))
})

const wrapperStyle = computed(() => ({
  '--adv-tachie-x': `${position.value}%`,
  '--adv-tachie-scale': String(props.tachie.scale ?? 1),
  '--adv-tachie-mirror': props.tachie.mirror ? '-1' : '1',
}))

const characterClass = computed(() => {
  const classes = curTachie.value?.class
    ? Array.isArray(curTachie.value.class) ? [...curTachie.value.class] : [curTachie.value.class]
    : []
  if (active.value)
    classes.push('active')
  return classes
})

const motionClass = computed(() => `tachie-motion-${props.tachie.motion ?? 'fade'}`)
const spriteStyle = computed(() => {
  const sprite = curTachie.value?.sprite
  if (!sprite)
    return undefined
  return {
    ...curTachie.value?.style,
    '--adv-sprite-frames': String(sprite.frames),
    '--adv-sprite-steps': String(Math.max(1, sprite.frames - 1)),
    '--adv-sprite-duration': `${sprite.frames / Math.max(1, sprite.fps)}s`,
    '--adv-sprite-width': `${sprite.frameWidth}px`,
    '--adv-sprite-height': `${sprite.frameHeight}px`,
    '--adv-sprite-aspect': String(sprite.frameWidth / sprite.frameHeight),
    '--adv-sprite-iteration': sprite.loop === false ? '1' : 'infinite',
    'backgroundImage': `url("${curTachie.value?.src}")`,
  }
})
</script>

<template>
  <div
    class="tachie-slot"
    :data-character-id="characterId"
    :data-tachie-status="status"
    :data-position="tachie.position ?? 'center'"
    :class="[motionClass, { 'has-sprite': Boolean(curTachie?.sprite), 'is-leaving': leaving, 'is-instant': instant }]"
    :style="wrapperStyle"
  >
    <Transition name="adv-tachie-status" mode="out-in" :css="!instant && motion === 'full'" @after-leave="afterLeave">
      <div
        v-if="curTachie?.sprite"
        :key="curTachie.src"
        class="tachie-character tachie-sprite"
        :class="characterClass"
        :style="spriteStyle"
        :data-speaking="curTachie.sprite.playOn === 'speaking' ? speaking : undefined"
        role="img"
        :aria-label="$adv.resources.charactersMap.get(characterId)?.name"
      />
      <img
        v-else-if="curTachie?.src"
        :key="curTachie.src"
        class="tachie-character"
        :class="characterClass"
        :style="curTachie.style"
        :src="curTachie.src"
        :alt="$adv.resources.charactersMap.get(characterId)?.name || ''"
        @error="imageError"
      >
    </Transition>
  </div>
</template>

<style lang="scss">
.tachie-slot {
  position: absolute;
  bottom: 0;
  left: var(--adv-tachie-x);
  display: flex;
  width: min(42vw, 46rem);
  height: 96%;
  align-items: flex-end;
  justify-content: center;
  transform: translateX(-50%);
  transform-origin: bottom center;
  animation: tachie-enter-fade 360ms ease both;

  &.tachie-motion-slide-left {
    animation-name: tachie-enter-left;
  }
  &.tachie-motion-slide-right {
    animation-name: tachie-enter-right;
  }
  &.tachie-motion-emphasis {
    animation-name: tachie-emphasis;
  }
  &.tachie-motion-shake {
    animation-name: tachie-shake;
  }
  &.tachie-motion-hop {
    animation-name: tachie-hop;
  }
  &.is-leaving {
    animation: tachie-leave 420ms ease both;
  }
  &.is-instant {
    animation: none;
  }
  &.is-instant .tachie-character {
    transition: none;
  }

  // Small sprites use a bottom-center anchor, but the dialogue layer occupies
  // the lower stage. Lift the anchor into the visible playfield without
  // changing the persistent tachie position stored by the runtime.
  &.has-sprite {
    bottom: clamp(11.5rem, 24vh, 14rem);
  }
}

.tachie-character {
  display: block;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  object-position: bottom center;
  filter: brightness(50%);
  transform: scaleX(var(--adv-tachie-mirror)) scale(var(--adv-tachie-scale));
  transform-origin: bottom center;
  transition:
    filter var(--adv-animation-duration-fast) linear,
    transform 220ms ease;

  &.active {
    filter: brightness(100%);
  }
}

.tachie-sprite {
  width: min(var(--adv-sprite-width), 100%);
  height: auto;
  aspect-ratio: var(--adv-sprite-aspect);
  max-height: 100%;
  background-position: 0 0;
  background-repeat: no-repeat;
  background-size: calc(var(--adv-sprite-frames) * 100%) 100%;
  animation: adv-sprite-play var(--adv-sprite-duration) steps(var(--adv-sprite-steps)) var(--adv-sprite-iteration);

  &[data-speaking='false'] {
    animation: none;
  }

  &[data-speaking='true'] {
    // Include the final mouth pose for a full frame, even on two-frame sheets.
    animation-timing-function: steps(var(--adv-sprite-frames), jump-none);
  }
}

.adv-tachie-status-enter-active,
.adv-tachie-status-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.adv-tachie-status-enter-from,
.adv-tachie-status-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

@keyframes adv-sprite-play {
  to {
    background-position: 100% 0;
  }
}
@keyframes tachie-enter-fade {
  from {
    opacity: 0;
  }
}
@keyframes tachie-enter-left {
  from {
    opacity: 0;
    transform: translateX(calc(-50% - 4rem));
  }
}
@keyframes tachie-enter-right {
  from {
    opacity: 0;
    transform: translateX(calc(-50% + 4rem));
  }
}
@keyframes tachie-emphasis {
  50% {
    transform: translateX(-50%) translateY(-0.8rem);
  }
}
@keyframes tachie-shake {
  25% {
    transform: translateX(calc(-50% - 0.7rem));
  }
  75% {
    transform: translateX(calc(-50% + 0.7rem));
  }
}
@keyframes tachie-hop {
  50% {
    transform: translateX(-50%) translateY(-1.4rem);
  }
}
@keyframes tachie-leave {
  to {
    opacity: 0;
    transform: translateX(-50%) translateY(1rem);
  }
}

@media (max-width: 800px) {
  .tachie-slot {
    bottom: 11rem;
    width: min(58vw, 34rem);
    height: 91%;
  }
}

.is-portrait-phone .tachie-slot {
  // The lower edge can blend into the dialogue gradient, above the speaker.
  top: var(--adv-toolbar-height, 0px);
  bottom: var(--adv-tachie-bottom, max(0px, calc(var(--adv-dialog-height, 0px) - 24px)));
  height: auto;
  width: 48%;

  &[data-position='center']:only-child {
    width: 94%;
  }

  &:has(.active) {
    z-index: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tachie-slot,
  .tachie-character,
  .tachie-sprite {
    animation-duration: 1ms !important;
    transition-duration: 1ms !important;
  }
}
</style>
