<script setup lang="ts">
import type { DisplayMode, DisplaySpeed } from '@advjs/client'
import type { GlossaryReference } from '../../utils/glossary'
import type { InlineSpeedRate, RichCharToken } from '../../utils/rich-text'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { printIntervals } from '../../utils/printSpeed'
import { buildRichTextNodes, validateInlineCues } from '../../utils/rich-text'

const props = withDefaults(defineProps<{
  speed?: DisplaySpeed
  words?: string
  glossary?: unknown
  marks?: unknown
  cues?: unknown
  motion?: 'full' | 'reduced' | 'none'
  /**
   * 打印间隔
   */
  typeInterval?: number
  mode?: DisplayMode
  /**
   * show animation
   */
  animation?: boolean
  highlight?: { text: string, unit?: { start: number, end: number } }
}>(), {
  words: '',
  mode: 'soft',
  speed: 'normal',
  motion: 'full',
  animation: true,
})
const emit = defineEmits<{ end: [], glossary: [reference: GlossaryReference] }>()

const speedRateIntervals: Record<Exclude<InlineSpeedRate, 'instant'>, number> = {
  slow: printIntervals.slow,
  normal: printIntervals.normal,
  fast: printIntervals.fast,
}

const activeUnit = computed(() => props.highlight?.text === props.words ? props.highlight.unit : undefined)
const richNodes = computed(() => buildRichTextNodes(props.words, { marks: props.marks, glossary: props.glossary }))
const validCues = computed(() => validateInlineCues(props.cues, props.words))

/**
 * 文字是否全部打印完毕
 */
const printed = defineModel('printed', {
  type: Boolean,
  default: false,
})

const len = ref(0)
let timerId: ReturnType<typeof setTimeout> | undefined
let runId = 0
let completed = false
let cueIndex = 0
let activeInterval = 0
let instantActive = false

function clearTimer() {
  if (timerId !== undefined) {
    clearTimeout(timerId)
    timerId = undefined
  }
}

function finish(expectedRun = runId) {
  if (expectedRun !== runId)
    return
  clearTimer()
  len.value = props.words.length
  if (completed)
    return
  completed = true
  printed.value = true
  emit('end')
}

function consumeCuesAt(offset: number, cues = validCues.value): number {
  let waitMs = 0
  while (cueIndex < cues.length && cues[cueIndex].at <= offset) {
    const cue = cues[cueIndex++]
    if (cue.type === 'speed') {
      if (cue.rate === 'instant') {
        instantActive = true
      }
      else {
        instantActive = false
        activeInterval = speedRateIntervals[cue.rate]
      }
    }
    else if (cue.type === 'wait' && cue.at === offset) {
      waitMs += props.motion === 'reduced' ? Math.min(cue.durationMs, 150) : cue.durationMs
    }
  }
  return waitMs
}

function scheduleNext(expectedRun: number) {
  if (expectedRun !== runId || completed)
    return
  const cues = validCues.value
  const waitMs = consumeCuesAt(len.value, cues)
  if (len.value >= props.words.length) {
    if (waitMs > 0 && props.motion !== 'none') {
      timerId = setTimeout(() => {
        timerId = undefined
        finish(expectedRun)
      }, waitMs)
    }
    else {
      finish(expectedRun)
    }
    return
  }

  if (instantActive && waitMs === 0) {
    const nextCueAt = cueIndex < cues.length ? cues[cueIndex].at : props.words.length
    len.value = Math.max(len.value + 1, Math.min(nextCueAt, props.words.length))
    scheduleNext(expectedRun)
    return
  }

  const delay = waitMs > 0 ? waitMs : activeInterval
  timerId = setTimeout(() => {
    timerId = undefined
    if (expectedRun !== runId || completed)
      return
    if (waitMs > 0) {
      // Wait elapsed; advance to the next character using the current interval.
      const codePoint = props.words.codePointAt(len.value)
      len.value += codePoint !== undefined && codePoint > 0xFFFF ? 2 : 1
      scheduleNext(expectedRun)
      return
    }
    const codePoint = props.words.codePointAt(len.value)
    len.value += codePoint !== undefined && codePoint > 0xFFFF ? 2 : 1
    scheduleNext(expectedRun)
  }, delay)
}

function playWordsAnimation() {
  clearTimer()
  runId++
  const currentRun = runId
  completed = false
  cueIndex = 0
  instantActive = false
  activeInterval = props.typeInterval ?? printIntervals[props.speed]
  len.value = 0
  if (printed.value || !props.animation || props.motion === 'none' || !props.words.length) {
    finish(currentRun)
    return
  }
  scheduleNext(currentRun)
}

onMounted(playWordsAnimation)
onBeforeUnmount(() => {
  // Invalidate any pending callback so unmounting never emits `end`.
  runId++
  clearTimer()
})

watch(() => props.words, () => {
  printed.value = false
  playWordsAnimation()
})

// Revealing the rest of a line is a completion too, exactly once per run.
watch(printed, (value) => {
  if (value)
    finish(runId)
})
watch(() => props.animation, (value) => {
  if (!value)
    finish(runId)
})
watch(() => props.motion, (value) => {
  if (value === 'none')
    finish(runId)
})

watch(activeUnit, (unit) => {
  if (!unit || completed)
    return
  const nextLen = Math.max(len.value, unit.end)
  // Do not interrupt pending waits when voice alignment lags behind visible text.
  if (nextLen <= len.value)
    return
  len.value = nextLen
  // Skip waits already passed by voice alignment.
  const cues = validCues.value
  while (cueIndex < cues.length && cues[cueIndex].at < len.value) {
    const cue = cues[cueIndex++]
    if (cue.type === 'speed') {
      instantActive = cue.rate === 'instant'
      if (cue.rate !== 'instant')
        activeInterval = speedRateIntervals[cue.rate]
    }
  }
  if (len.value >= props.words.length) {
    finish(runId)
  }
  else {
    clearTimer()
    scheduleNext(runId)
  }
})

function isVoiceActive(start: number, end: number) {
  const unit = activeUnit.value
  return Boolean(unit && end > unit.start && start < unit.end)
}

function charClasses(token: RichCharToken, includeVoice = true) {
  const classes: string[] = []
  if (token.strong)
    classes.push('adv-text-strong')
  if (token.em)
    classes.push('adv-text-em')
  if (token.del)
    classes.push('adv-text-del')
  if (token.code)
    classes.push('adv-text-code')
  if (token.tone)
    classes.push(`adv-text-tone-${token.tone}`)
  if (includeVoice && isVoiceActive(token.start, token.end))
    classes.push('adv-voice-word-active')

  if (!props.animation || props.motion === 'none')
    return classes

  if (token.start >= len.value) {
    classes.push('invisible')
  }
  else if (props.mode === 'soft') {
    classes.push('animate-fade-in')
    classes.push(props.motion === 'reduced' ? 'animate-duration-80' : 'animate-duration-100')
  }

  return classes
}

function glossaryClasses(end: number) {
  const classes: string[] = []
  if (!props.animation || props.motion === 'none')
    return classes
  if (end - 1 >= len.value) {
    classes.push('invisible')
  }
  else if (props.mode === 'soft') {
    classes.push('animate-fade-in')
    classes.push(props.motion === 'reduced' ? 'animate-duration-80' : 'animate-duration-100')
  }
  return classes
}

function rubyAnnotationHidden(end: number) {
  return props.animation && props.motion !== 'none' && len.value < end
}
</script>

<template>
  <div class="print-words">
    <template v-for="node in richNodes" :key="`${node.kind}:${node.kind === 'char' ? node.token.start : node.start}`">
      <button
        v-if="node.kind === 'glossary'"
        type="button"
        class="adv-glossary-reference"
        :class="glossaryClasses(node.end)"
        :tabindex="animation && motion !== 'none' && len < node.end ? -1 : 0"
        :aria-hidden="animation && motion !== 'none' && len < node.end || undefined"
        aria-haspopup="dialog"
        @click.stop="emit('glossary', node.reference)"
      >
        <template v-for="child in node.children" :key="`${child.kind}:${child.kind === 'char' ? child.token.start : child.start}`">
          <ruby v-if="child.kind === 'ruby'" class="adv-text-ruby">
            <span
              v-for="ch in child.chars"
              :key="ch.start"
              :class="charClasses(ch)"
              :data-voice-active="isVoiceActive(ch.start, ch.end) || undefined"
            >{{ ch.text }}</span>
            <rp>(</rp><rt :class="{ invisible: rubyAnnotationHidden(child.end) }">{{ child.annotation }}</rt><rp>)</rp>
          </ruby>
          <span
            v-else
            :class="charClasses(child.token)"
            :data-voice-active="isVoiceActive(child.token.start, child.token.end) || undefined"
          >{{ child.token.text }}</span>
        </template>
      </button>
      <ruby v-else-if="node.kind === 'ruby'" class="adv-text-ruby">
        <span
          v-for="ch in node.chars"
          :key="ch.start"
          :class="charClasses(ch)"
          :data-voice-active="isVoiceActive(ch.start, ch.end) || undefined"
        >{{ ch.text }}</span>
        <rp>(</rp><rt :class="{ invisible: rubyAnnotationHidden(node.end) }">{{ node.annotation }}</rt><rp>)</rp>
      </ruby>
      <span
        v-else
        :class="charClasses(node.token)"
        :data-voice-active="isVoiceActive(node.token.start, node.token.end) || undefined"
      >{{ node.token.text }}</span>
    </template>
  </div>
</template>

<style scoped>
.adv-voice-word-active {
  color: var(--adv-c-primary, currentColor);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
.adv-text-strong {
  font-weight: 700;
}
.adv-text-em {
  font-style: italic;
}
.adv-text-del {
  text-decoration: line-through;
}
.adv-text-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.92em;
  padding: 0 0.2em;
  border-radius: 3px;
  background: rgb(255 255 255 / 12%);
}
.adv-text-ruby rt {
  font-size: 0.56em;
  line-height: 1.1;
}
.adv-text-tone-accent {
  color: var(--adv-text-accent-color, #7cc4ff);
}
.adv-text-tone-muted,
.adv-text-tone-whisper {
  color: var(--adv-text-muted-color, #c4cad4);
}
.adv-text-tone-whisper {
  font-size: 0.92em;
  font-style: italic;
}
.adv-text-tone-shout {
  font-weight: 700;
  letter-spacing: 0.04em;
}
.adv-text-tone-danger {
  color: var(--adv-text-danger-color, #ff8a8a);
}
.adv-glossary-reference {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  padding: 0.1em 0.15em;
  cursor: pointer;
  text-decoration: underline dotted;
  text-underline-offset: 0.2em;
}
.adv-glossary-reference:focus-visible {
  outline: 2px solid var(--adv-c-focus, currentColor);
  outline-offset: 2px;
}
</style>
