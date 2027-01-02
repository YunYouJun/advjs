<script setup lang="ts">
import type { RuntimeNode } from '@advjs/types'
import type { GlossaryReference } from '../../utils/glossary'
import { useAdvContext, useAppStore, useSettingsStore } from '@advjs/client'
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { useAdvAdvanceHandler } from '../../composables/useAdvKeys'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { nextReadingPage } from '../../utils/reading-page'

const props = defineProps<{
  node: RuntimeNode
}>()

const { $adv } = useAdvContext()
const app = useAppStore()
const settings = useSettingsStore()
const motion = useAdvMotionPreference()
const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)
const words = useTemplateRef<HTMLElement>('words')
const printed = shallowRef(false)
const printRun = shallowRef(0)

function openGlossary(reference: GlossaryReference) {
  app.glossaryTerm = reference
  app.showGlossary = true
}

onBeforeUnmount(() => {
  app.showGlossary = false
  app.glossaryTerm = undefined
})

const narrationText = computed(() => typeof props.node.data?.text === 'string' ? props.node.data.text : '')
const highlight = computed(() => {
  const value = $adv.$audio?.voiceHighlight?.value
  if (!value || value.lineId !== props.node.data?.lineId || value.text !== narrationText.value)
    return undefined
  return value
})

function nextPage() {
  return nextReadingPage(words.value)
}

function handleEnd() {
  printed.value = true
  $adv.$auto.notifyPrintDone(nextPage)
}

function next() {
  if (!printed.value) {
    printed.value = true
  }
  else if (!nextPage()) {
    return $adv.runtime.next()
  }
}

useAdvAdvanceHandler($adv, next)

watch(() => props.node, () => {
  printed.value = false
  app.showGlossary = false
  app.glossaryTerm = undefined
  printRun.value++
  if (words.value)
    words.value.scrollTop = 0
})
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
      <PrintWords
        :key="printRun"
        v-model:printed="printed"
        :type-interval="50"
        :motion="motion"
        :words="narrationText"
        :glossary="node.data?.glossary"
        :marks="node.data?.marks"
        :cues="node.data?.cues"
        :highlight="highlight"
        @glossary="openGlossary"
        @end="handleEnd"
      />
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

  :deep(.print-words) {
    white-space: pre-wrap;
    margin: 0.75rem 0;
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
