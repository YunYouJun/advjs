<script setup lang="ts">
import type { RuntimeChoice, RuntimeNode, RuntimeReadingEntry } from '@advjs/types'
import type { GlossaryReference } from '../../utils/glossary'
import { speak, useAdvContext, useAppStore, useSettingsStore } from '@advjs/client'
import { getCharacter, runtimeAddressKey } from '@advjs/core'
import { useElementSize } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, unref, useTemplateRef, watch } from 'vue'
import { useAdvAdvanceHandler } from '../../composables/useAdvKeys'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useGameControlsI18n } from '../../composables/useGameControlsI18n'
import { isNearBottom, nextNvlPage, prefersReducedMotion, scrollToBottom, scrollToEntryStart } from '../../utils/nvl-scroll'

interface ResolvedEntry {
  key: string
  index: number
  kind: 'node' | 'choice' | 'divider'
  address?: string
  nodeKind?: string
  speaker?: string
  text?: string
  lineId?: string
  glossary?: unknown
  marks?: unknown
  cues?: unknown
  choiceLabel?: string
}

const emit = defineEmits<{
  reviewing: [active: boolean]
}>()

const { $adv } = useAdvContext()
const settings = useSettingsStore()
const app = useAppStore()
const motion = useAdvMotionPreference()
const { t } = useGameControlsI18n()

const scroller = useTemplateRef<HTMLElement>('scroller')
const scrollerSize = useElementSize(scroller)
const printed = shallowRef(false)
const userScrolledUp = shallowRef(false)
const printRun = shallowRef(0)
const pageFading = shallowRef(false)
let programmaticScroll = false
let scrollGuardTimer: ReturnType<typeof setTimeout> | undefined
let pageFadeTimer: ReturnType<typeof setTimeout> | undefined
let pageFadeRafId: number | undefined

function cancelPageFade() {
  if (pageFadeRafId !== undefined) {
    cancelAnimationFrame(pageFadeRafId)
    pageFadeRafId = undefined
  }
  if (pageFadeTimer !== undefined) {
    clearTimeout(pageFadeTimer)
    pageFadeTimer = undefined
  }
  pageFading.value = false
}

function clearScrollGuard() {
  if (scrollGuardTimer !== undefined) {
    clearTimeout(scrollGuardTimer)
    scrollGuardTimer = undefined
  }
  programmaticScroll = false
}

const instantScroll = computed(() => motion.value === 'none' || prefersReducedMotion())

function runProgrammaticScroll(action: () => boolean | void): boolean | void {
  if (scrollGuardTimer !== undefined)
    clearTimeout(scrollGuardTimer)
  programmaticScroll = true
  const result = action()
  scrollGuardTimer = setTimeout(() => {
    programmaticScroll = false
    scrollGuardTimer = undefined
  }, instantScroll.value ? 60 : 350)
  return result
}

watch(userScrolledUp, active => emit('reviewing', active), { flush: 'sync' })

const reading = computed(() => $adv.store.state.stage.reading)
const status = computed(() => $adv.store.state.status)
const curNode = computed(() => $adv.store.current)
const surface = computed(() => reading.value?.surface ?? 'overlay')
const align = computed(() => reading.value?.align ?? 'left')
const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)

function resolveOwnedNode(address: string): RuntimeNode | undefined {
  const program = $adv.store.program
  if (!program)
    return undefined
  const hash = address.indexOf('#')
  if (hash <= 0 || hash === address.length - 1 || address.includes('#', hash + 1))
    return undefined
  const chapterId = address.slice(0, hash)
  const nodeId = address.slice(hash + 1)
  if (!Object.hasOwn(program.chapters, chapterId))
    return undefined
  const chapter = program.chapters[chapterId]
  if (!chapter || !Object.hasOwn(chapter.nodes, nodeId))
    return undefined
  return chapter.nodes[nodeId]
}

function speakerName(node: RuntimeNode): string | undefined {
  if (node.kind !== 'dialog' || node.data?.speakerId === 'narrator')
    return undefined
  const raw = typeof node.data?.character === 'string' ? node.data.character : ''
  const character = getCharacter($adv.gameConfig.value.characters, raw)
  return character?.name || raw || undefined
}

function resolveEntry(entry: RuntimeReadingEntry, index: number): ResolvedEntry {
  if (entry.kind === 'divider')
    return { key: `divider:${index}`, index, kind: 'divider' }
  const node = resolveOwnedNode(entry.address)
  if (entry.kind === 'choice') {
    const options = node?.kind === 'choices' && Array.isArray(node.data?.options)
      ? node.data.options as unknown as RuntimeChoice[]
      : []
    const label = options.find(opt => opt.id === entry.choiceId)?.label ?? entry.choiceId
    return {
      key: `choice:${index}:${entry.address}:${entry.choiceId}`,
      index,
      kind: 'choice',
      address: entry.address,
      choiceLabel: label,
    }
  }
  return {
    key: `node:${index}:${entry.address}`,
    index,
    kind: 'node',
    address: entry.address,
    nodeKind: node?.kind,
    speaker: node ? speakerName(node) : undefined,
    text: typeof node?.data?.text === 'string' ? node.data.text : '',
    lineId: typeof node?.data?.lineId === 'string' ? node.data.lineId : undefined,
    glossary: node?.data?.glossary,
    marks: node?.data?.marks,
    cues: node?.data?.cues,
  }
}

const entries = computed(() => (reading.value?.entries ?? []).map(resolveEntry))
const currentAddress = computed(() => $adv.store.state.cursor ? runtimeAddressKey($adv.store.state.cursor) : '')

// Strictly gate active typing so waiting-choice, waiting-activity, ended,
// divider tails and choice echoes never replay or accidentally advance.
const activeEntryIndex = computed(() => {
  const node = curNode.value
  const list = entries.value
  if (status.value !== 'playing' || !node || !['dialog', 'text', 'narration'].includes(node.kind) || !list.length)
    return -1
  const lastIndex = list.length - 1
  const last = list[lastIndex]
  return last.kind === 'node' && last.address === currentAddress.value ? lastIndex : -1
})

const inlineChoices = computed(() => {
  if (status.value !== 'waiting-choice' || curNode.value?.kind !== 'choices' || reading.value?.choiceStyle === 'overlay')
    return []
  const options = curNode.value.data?.options
  return Array.isArray(options) ? options as unknown as RuntimeChoice[] : []
})

const takenChoices = computed(() => {
  const readLog = $adv.readLog
  if (!readLog || !inlineChoices.value.length)
    return new Set<string>()
  void readLog.revision.value
  const address = currentAddress.value
  return new Set(inlineChoices.value.filter(choice => readLog.isChoiceTaken(address, choice.id)).map(choice => choice.id))
})

const showNextCursor = computed(() => (
  activeEntryIndex.value >= 0
  && printed.value
  && !userScrolledUp.value
  && !$adv.$auto.enabled.value
  && !$adv.$auto.skipEnabled.value
))

const activeHighlight = computed(() => {
  const highlight = $adv.$audio?.voiceHighlight?.value
  const active = activeEntryIndex.value >= 0 ? entries.value[activeEntryIndex.value] : undefined
  if (!highlight || !active || highlight.text !== active.text)
    return undefined
  if (active.lineId && highlight.lineId !== active.lineId)
    return undefined
  return highlight
})

function openGlossary(reference: GlossaryReference) {
  app.glossaryTerm = reference
  app.showGlossary = true
}

function handleScroll() {
  if (programmaticScroll)
    return
  userScrolledUp.value = !isNearBottom(scroller.value)
}

function jumpToBottom() {
  userScrolledUp.value = false
  runProgrammaticScroll(() => scrollToBottom(scroller.value, instantScroll.value))
}

function nextPage() {
  if (userScrolledUp.value)
    return false
  return Boolean(runProgrammaticScroll(() => nextNvlPage(scroller.value, instantScroll.value)))
}

function handlePrintEnd() {
  printed.value = true
  $adv.$auto.notifyPrintDone(nextPage)
}

function advance() {
  if (status.value !== 'playing')
    return
  if (userScrolledUp.value) {
    jumpToBottom()
    return
  }
  if (activeEntryIndex.value >= 0 && !printed.value) {
    printed.value = true
    return
  }
  if (!nextPage())
    return $adv.runtime.next()
}

function choose(choice: RuntimeChoice) {
  userScrolledUp.value = false
  return $adv.runtime.choose(choice.id)
}

useAdvAdvanceHandler($adv, advance)

function repositionScroll(forceInstant = false) {
  if (userScrolledUp.value)
    return
  const el = scroller.value
  if (!el)
    return
  const instant = forceInstant || instantScroll.value
  if (inlineChoices.value.length) {
    runProgrammaticScroll(() => scrollToBottom(el, instant))
    return
  }
  const activeEl = el.querySelector<HTMLElement>('[data-nvl-active="true"]')
  if (activeEl)
    runProgrammaticScroll(() => scrollToEntryStart(el, activeEl, instant))
  else
    runProgrammaticScroll(() => scrollToBottom(el, instant))
}

const occurrenceSeq = ref(0)
let lastSpokenSeq = -1
function speakActiveEntry(seq: number) {
  if (seq === lastSpokenSeq || !settings.storage.speech)
    return
  const index = activeEntryIndex.value
  const entry = index >= 0 ? entries.value[index] : undefined
  if (!entry || (entry.nodeKind !== 'dialog' && entry.nodeKind !== 'text') || !entry.text)
    return
  lastSpokenSeq = seq
  const { lang, voiceURI } = settings.storage.speechOptions
  if (typeof speechSynthesis !== 'undefined')
    speechSynthesis.cancel()
  speak(entry.text, unref(typeof lang === 'function' ? lang() : lang) || 'zh-CN', voiceURI)
}

watch(
  [() => $adv.store.state.cursor, () => reading.value?.entries, activeEntryIndex, () => inlineChoices.value.length],
  async () => {
    occurrenceSeq.value++
    if (activeEntryIndex.value >= 0) {
      printed.value = false
      printRun.value++
      speakActiveEntry(occurrenceSeq.value)
    }
    else {
      printed.value = true
    }
    await nextTick()
    repositionScroll()
  },
)

watch(() => $adv.resources.readingCueRef?.value, (cue) => {
  cancelPageFade()
  if (!cue || cue.value.instant || motion.value === 'none' || cue.value.transition !== 'fade')
    return
  if (cue.value.action === 'clear' || cue.value.action === 'page-break') {
    pageFadeRafId = requestAnimationFrame(() => {
      pageFadeRafId = undefined
      pageFading.value = true
      pageFadeTimer = setTimeout(() => {
        pageFading.value = false
        pageFadeTimer = undefined
      }, 220)
    })
  }
})

watch(motion, (value) => {
  if (value === 'none')
    cancelPageFade()
})

watch(() => $adv.$auto.skipEnabled.value, (skip) => {
  if (skip && activeEntryIndex.value >= 0 && !printed.value)
    printed.value = true
})

watch([() => settings.storage.text.curFontSize, scrollerSize.width, scrollerSize.height], async () => {
  await nextTick()
  repositionScroll(true)
})

onMounted(async () => {
  if (activeEntryIndex.value >= 0)
    speakActiveEntry(occurrenceSeq.value)
  await nextTick()
  repositionScroll(true)
})

onBeforeUnmount(() => {
  clearScrollGuard()
  cancelPageFade()
  emit('reviewing', false)
  app.showGlossary = false
  app.glossaryTerm = undefined
})
</script>

<template>
  <section
    class="adv-nvl-box adv-dialog-reading"
    :class="[fontSizeClass, `is-align-${align}`]"
    :data-surface="surface"
    :data-motion="motion"
    :data-reading-transition="$adv.resources.readingCueRef?.value?.value.transition"
    aria-label="Reading"
    @click="advance"
  >
    <div class="adv-nvl-sheet">
      <div
        ref="scroller"
        class="adv-nvl-scroll"
        @scroll.passive="handleScroll"
      >
        <header v-if="reading?.title" class="adv-nvl-header">
          <h2 class="adv-nvl-title">
            {{ reading.title }}
          </h2>
        </header>
        <div class="adv-nvl-flow" :class="{ 'is-page-fading': pageFading }">
          <template v-for="entry in entries" :key="entry.key">
            <hr v-if="entry.kind === 'divider'" class="adv-nvl-divider" data-nvl-block role="separator">
            <p v-else-if="entry.kind === 'choice'" class="adv-nvl-choice-echo" data-nvl-block>
              <span class="adv-nvl-choice-echo-mark" aria-hidden="true">›</span>
              <span>{{ entry.choiceLabel }}</span>
            </p>
            <article
              v-else
              class="adv-nvl-entry"
              :class="[
                `is-${entry.nodeKind ?? 'text'}`,
                entry.index === activeEntryIndex ? 'is-active' : 'is-history',
              ]"
              data-nvl-block
              :data-nvl-active="entry.index === activeEntryIndex || undefined"
            >
              <div v-if="entry.speaker" class="adv-nvl-speaker">
                {{ entry.speaker }}
              </div>
              <PrintWords
                v-if="entry.index === activeEntryIndex"
                :key="`${entry.key}:${printRun}`"
                v-model:printed="printed"
                :animation="!$adv.$auto.skipEnabled.value"
                :motion="motion"
                :mode="settings.storage.text.curDisplayMode"
                :speed="settings.storage.text.curSpeed"
                :words="entry.text"
                :glossary="entry.glossary"
                :marks="entry.marks"
                :cues="entry.cues"
                :highlight="activeHighlight"
                @glossary="openGlossary"
                @end="handlePrintEnd"
              />
              <PrintWords
                v-else
                :animation="false"
                motion="none"
                :words="entry.text"
                :glossary="entry.glossary"
                :marks="entry.marks"
                @glossary="openGlossary"
              />
            </article>
          </template>

          <ul v-if="inlineChoices.length" class="adv-nvl-choices" data-nvl-block>
            <li v-for="choice in inlineChoices" :key="choice.id" class="adv-nvl-choice-item">
              <button
                type="button"
                class="adv-option adv-nvl-choice-btn"
                :class="{ 'adv-option-read': takenChoices.has(choice.id) }"
                :data-read="takenChoices.has(choice.id) || undefined"
                @click.stop="choose(choice)"
              >
                {{ choice.label }}
                <template v-if="takenChoices.has(choice.id)">
                  <span class="adv-option-read-mark" aria-hidden="true">✓</span>
                  <span class="sr-only">{{ t('choices.read') }}</span>
                </template>
              </button>
            </li>
          </ul>
        </div>
      </div>

      <button
        v-if="userScrolledUp"
        type="button"
        class="adv-nvl-scroll-bottom"
        @click.stop="jumpToBottom"
      >
        ↓
        <span class="sr-only">Scroll to bottom</span>
      </button>

      <svg
        v-if="showNextCursor"
        class="adv-nvl-cursor"
        :data-motion="motion"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 18 12"
      >
        <path d="M2 2.5 9 9.5 16 2.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
      </svg>
    </div>
  </section>
</template>

<style lang="scss" scoped>
[data-adv-ui='game'] .adv-nvl-box {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  display: flex;
  align-items: stretch;
  justify-content: center;
  padding-top: max(1rem, var(--adv-stage-top, 0px), env(safe-area-inset-top, 0px));
  padding-bottom: max(
    1rem,
    calc(
      var(--adv-dialog-controls-height, 32px) + var(--adv-control-bottom, calc(8px / var(--adv-screen-scale, 1))) +
        12px / var(--adv-screen-scale, 1)
    )
  );
  padding-inline: max(0.75rem, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
  line-height: var(--adv-nvl-line-height, 1.8);
  color: var(--adv-nvl-color, #f5f7fb);
  cursor: pointer;

  &.is-align-center .adv-nvl-flow {
    text-align: center;
  }
}

.adv-nvl-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  width: var(--adv-nvl-max-width, min(100%, 42em));
  max-height: 100%;
  box-sizing: border-box;
  background: var(--adv-nvl-bg, rgb(14 16 22 / 86%));
  border: 1px solid var(--adv-nvl-border, rgb(255 255 255 / 16%));
  border-radius: var(--adv-nvl-radius, 8px);
  overflow: hidden;
}

.adv-nvl-header {
  margin-bottom: 1rem;
  padding-bottom: 0.65rem;
  border-bottom: 1px solid var(--adv-nvl-border, rgb(255 255 255 / 16%));
}

.adv-nvl-title {
  margin: 0;
  font-size: 0.95em;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--adv-nvl-name-color, #93c5fd);
  overflow-wrap: anywhere;
}

.adv-nvl-scroll {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 1.25rem var(--adv-nvl-padding-inline, clamp(1.25rem, 6cqi, 3.5rem)) 2rem;
}

.adv-nvl-flow {
  display: flex;
  flex-direction: column;
  gap: var(--adv-nvl-paragraph-gap, 0.9em);
  overflow-wrap: anywhere;
}

.adv-nvl-entry {
  margin: 0;

  &.is-history {
    color: var(--adv-nvl-history-color, #c8d0dc);
  }

  &.is-active {
    color: var(--adv-nvl-color, #f5f7fb);
  }

  &.is-narration {
    padding-left: 0.85em;
    border-left: 2px solid var(--adv-nvl-border, rgb(255 255 255 / 16%));
  }

  :deep(.print-words) {
    white-space: pre-wrap;
  }
}

.adv-nvl-speaker {
  margin-bottom: 0.2em;
  font-size: 0.91em;
  font-weight: 600;
  color: var(--adv-nvl-name-color, #93c5fd);
}

.adv-nvl-divider {
  width: 40%;
  margin: 0.35em auto;
  border: 0;
  border-top: 1px solid var(--adv-nvl-border, rgb(255 255 255 / 16%));
}

.adv-nvl-choice-echo {
  margin: 0;
  font-size: 0.92em;
  color: var(--adv-nvl-name-color, #93c5fd);
  display: flex;
  align-items: baseline;
  gap: 0.45em;
}

.adv-nvl-choice-echo-mark {
  font-weight: 700;
}

.adv-nvl-choices {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.adv-nvl-choice-btn {
  width: 100%;
  min-height: max(44px, calc(44px / var(--adv-screen-scale, 1)));
  padding: 0.65rem 1rem;
  font: inherit;
  text-align: left;
  color: var(--adv-choice-color, #f5f7fb);
  background: var(--adv-choice-bg, rgb(255 255 255 / 8%));
  border: 1px solid var(--adv-choice-border, var(--adv-nvl-border, rgb(255 255 255 / 22%)));
  border-radius: var(--adv-choice-radius, 6px);
  cursor: pointer;
  white-space: normal;
  word-break: break-word;

  &:hover {
    background: var(--adv-choice-hover-bg, rgb(59 130 246 / 35%));
  }

  &:focus-visible {
    outline: 2px solid var(--adv-c-focus, #7cc4ff);
    outline-offset: 2px;
  }

  &.adv-option-read {
    color: var(--adv-choice-read-color, var(--adv-nvl-history-color, #c8d0dc));
  }
}

.adv-option-read-mark {
  margin-left: 0.5em;
}

.adv-nvl-scroll-bottom {
  position: absolute;
  right: 0.9rem;
  bottom: 0.9rem;
  min-width: 44px;
  min-height: 44px;
  border-radius: 999px;
  border: 1px solid var(--adv-nvl-border, rgb(255 255 255 / 24%));
  background: var(--adv-nvl-bg, rgb(14 16 22 / 92%));
  color: var(--adv-nvl-color, #f5f7fb);
  font: inherit;
  cursor: pointer;
}

.adv-nvl-cursor {
  position: absolute;
  right: 1rem;
  bottom: 0.6rem;
  width: 16px;
  height: 11px;
  color: var(--adv-nvl-name-color, #93c5fd);
  pointer-events: none;
  animation: adv-nvl-bounce 1.2s ease-in-out infinite;

  &[data-motion='none'],
  &[data-motion='reduced'] {
    animation: none;
  }
}

@keyframes adv-nvl-bounce {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(3px);
  }
}

/* Built-in surface presets scoped inside [data-adv-ui='game'].
 * The default `overlay` surface inherits public `--adv-nvl-*` tokens directly
 * from AdvContainer so theme overrides always take effect. */
.adv-nvl-flow.is-page-fading {
  animation: adv-nvl-page-fade 220ms ease both;
}

@keyframes adv-nvl-page-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

[data-adv-ui='game'][data-adv-color-scheme='light'] .adv-nvl-box[data-surface='paper'],
[data-adv-ui='game'][data-adv-color-scheme='light'] .adv-nvl-box[data-surface='letter'] {
  --adv-nvl-bg: #faf6ee;
  --adv-nvl-color: #24211c;
  --adv-nvl-history-color: #524a3f;
  --adv-nvl-name-color: #1f4f82;
  --adv-nvl-border: #d4cab9;
  --adv-text-accent-color: #1d4ed8;
  --adv-text-muted-color: #524a3f;
  --adv-text-danger-color: #b42318;
  --adv-choice-color: #24211c;
  --adv-choice-bg: #efe8da;
  --adv-choice-hover-bg: #e4d9c3;
  --adv-choice-border: #c6b9a3;
}

[data-adv-ui='game'][data-adv-color-scheme='dark'] .adv-nvl-box[data-surface='paper'],
[data-adv-ui='game'][data-adv-color-scheme='dark'] .adv-nvl-box[data-surface='letter'] {
  --adv-nvl-bg: #1e1c18;
  --adv-nvl-color: #f2ece0;
  --adv-nvl-history-color: #c4bba9;
  --adv-nvl-name-color: #9cc4f5;
  --adv-nvl-border: rgb(242 236 224 / 18%);
}

[data-adv-ui='game'] .adv-nvl-box[data-surface='letter'] .adv-nvl-sheet {
  font-family: var(--adv-font-serif, 'Songti SC', 'Noto Serif SC', Georgia, serif);
  box-shadow: 0 12px 32px rgb(0 0 0 / 28%);
}

[data-adv-ui='game'] .adv-nvl-box[data-surface='journal'] .adv-nvl-sheet {
  border-left: 4px solid var(--adv-nvl-name-color, #93c5fd);
}

[data-adv-ui='game'] .adv-nvl-box[data-surface='terminal'] .adv-nvl-sheet {
  --adv-nvl-bg: #0c1210;
  --adv-nvl-color: #d1fae5;
  --adv-nvl-history-color: #94cbb2;
  --adv-nvl-name-color: #6ee7b7;
  --adv-nvl-border: rgb(110 231 183 / 28%);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.is-portrait-phone .adv-nvl-choice-btn {
  min-height: 48px;
}
</style>
