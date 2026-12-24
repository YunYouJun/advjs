<script setup lang="ts">
import type { TypewriterCadence } from '../../composables/typewriter'
import { computed, onMounted, watch } from 'vue'
import { prefersReducedMotion } from '../../composables/home'
import { computeTypewriterSchedule } from '../../composables/typewriter'

/**
 * Reveals text one character at a time with CSS only, so the text is
 * present in SSR output and readable without JavaScript.
 * Remount it with a new `key` to type a new line.
 */
const props = withDefaults(defineProps<{
  text: string
  as?: string
  /** ms per character */
  speed?: number
  cadence?: TypewriterCadence
  /** ms before the first character */
  delay?: number
  /** show everything at once */
  instant?: boolean
}>(), {
  as: 'span',
  speed: 36,
  cadence: 'default',
  delay: 0,
  instant: false,
})

const emit = defineEmits<{ done: [] }>()

const schedule = computed(() => computeTypewriterSchedule(props.text, props.speed, props.delay, props.cadence))
const chars = computed(() => Array.from(props.text))

function onEnd(index: number) {
  if (index === chars.value.length - 1 && !props.instant)
    emit('done')
}

onMounted(() => {
  if (!chars.value.length || props.instant || prefersReducedMotion())
    emit('done')
})

watch(() => props.instant, (instant) => {
  if (instant)
    emit('done')
})
</script>

<template>
  <component
    :is="as"
    class="h-type"
    :class="{ 'is-done': instant }"
    :style="{ '--h-type-speed': `${speed}ms`, '--h-type-delay': `${delay}ms` }"
  >
    <span class="h-sr">{{ text }}</span>
    <span aria-hidden="true"><span
      v-for="(char, i) in chars"
      :key="i"
      class="h-char"
      :style="{ '--i': i, '--d': `${schedule.delays[i]}ms` }"
      @animationend="onEnd(i)"
    >{{ char }}</span></span>
  </component>
</template>
