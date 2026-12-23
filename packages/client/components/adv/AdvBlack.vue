<script setup lang="ts">
import type { RuntimeNode } from '@advjs/types'
import { useAdvContext, useSettingsStore } from '@advjs/client'
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useAdvAdvanceHandler } from '../../composables/useAdvKeys'
import { nextReadingPage } from '../../utils/reading-page'

const props = defineProps<{
  node: RuntimeNode
}>()

const { $adv } = useAdvContext()
const settings = useSettingsStore()
const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)

interface Sentence {
  text: string
  start: number
  started: boolean
  run: number
}

const displaySentences = shallowRef<Sentence[]>([])
const revealAll = shallowRef(false)
const completed = new Set<number>()
let run = 0
const words = useTemplateRef<HTMLElement>('words')
function nextPage() {
  return nextReadingPage(words.value)
}

const printed = shallowRef(false)
const typeInterval = 50
const timers = new Set<ReturnType<typeof setTimeout>>()

function sentenceHighlight(sentence: Sentence) {
  const highlight = $adv.$audio?.voiceHighlight?.value
  if (!highlight || highlight.lineId !== props.node.data?.lineId || highlight.text !== props.node.data?.text)
    return undefined
  const unit = highlight.unit
  return { text: sentence.text, ...(unit && unit.start >= sentence.start && unit.end <= sentence.start + sentence.text.length ? { unit: { start: unit.start - sentence.start, end: unit.end - sentence.start } } : {}) }
}

watch(() => $adv.$audio?.voiceHighlight?.value, (highlight) => {
  if (highlight?.lineId === props.node.data?.lineId && highlight?.text === props.node.data?.text && highlight?.unit)
    displaySentences.value = displaySentences.value.map(sentence => sentence.start < highlight.unit!.end ? { ...sentence, started: true } : sentence)
})

function sentences(): string[] {
  const text = props.node.data?.text
  return typeof text === 'string' ? text.split('\n') : []
}

function clearTimers() {
  for (const timer of timers)
    clearTimeout(timer)
  timers.clear()
}

function finishSentence(index: number, sentenceRun: number) {
  if (sentenceRun !== run || printed.value)
    return
  completed.add(index)
  if (completed.size === displaySentences.value.length) {
    printed.value = true
    $adv.$auto.notifyPrintDone(nextPage)
  }
}

function playSentencesAnimation() {
  clearTimers()
  if (words.value)
    words.value.scrollTop = 0
  run++
  completed.clear()
  printed.value = false
  revealAll.value = false
  const values = sentences()
  let offset = 0
  displaySentences.value = values.map((text) => {
    const sentence = { text, start: offset, started: false, run }
    offset += text.length + 1
    return sentence
  })
  if (!values.length) {
    printed.value = true
    $adv.$auto.notifyPrintDone(nextPage)
    return
  }
  let beforeLength = 0
  values.forEach((value, index) => {
    const timer = setTimeout(() => {
      displaySentences.value = displaySentences.value.map((sentence, sentenceIndex) => (
        sentenceIndex === index ? { ...sentence, started: true } : sentence
      ))
      timers.delete(timer)
    }, beforeLength * typeInterval)
    timers.add(timer)
    beforeLength += value.length + 1
  })
}

function next() {
  if (!printed.value) {
    clearTimers()
    revealAll.value = true
    displaySentences.value = displaySentences.value.map(sentence => ({ ...sentence, started: true }))
  }
  else if (!nextPage()) {
    return $adv.runtime.next()
  }
}

useAdvAdvanceHandler($adv, next)

onMounted(playSentencesAnimation)
onBeforeUnmount(() => {
  run++
  clearTimers()
})
watch(() => props.node, playSentencesAnimation)
</script>

<template>
  <div
    class="adv-black adv-dialog-reading items-center justify-center absolute"
    :class="fontSizeClass"
    flex="~ col"
    w="full"
    h="full"
    @click="next"
  >
    <div ref="words" class="words-wrapper relative" text="left">
      <template v-for="(item, index) in displaySentences" :key="`${item.run}:${index}`">
        <PrintWords
          v-if="item.started"
          :printed="revealAll"
          :type-interval="typeInterval"
          m="2"
          :words="item.text"
          :highlight="sentenceHighlight(item)"
          @end="finishSentence(index, item.run)"
        />
        <div v-else class="print-words" m="2" />
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.adv-black {
  inset: 0;
  box-sizing: border-box;
  background-color: rgb(0 0 0 / 80%);
  padding: clamp(2rem, 8vw, 9rem);
  padding-bottom: max(
    clamp(2rem, 8vw, 9rem),
    calc(
      var(--adv-dialog-controls-height, 32px) + var(--adv-control-bottom, calc(8px / var(--adv-screen-scale, 1))) +
        12px / var(--adv-screen-scale, 1)
    )
  );
  font-weight: 600;
  line-height: 1.75;
  letter-spacing: 0.035em;

  .words-wrapper {
    width: min(100%, 72rem);
    max-height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
    scrollbar-width: thin;
  }

  :deep(p) {
    margin: 0.75rem 0;
  }
}

.is-portrait-phone .adv-black,
.is-short-stage .adv-black {
  padding-top: max(1rem, var(--adv-stage-top));
  padding-inline: 5%;
}
</style>
