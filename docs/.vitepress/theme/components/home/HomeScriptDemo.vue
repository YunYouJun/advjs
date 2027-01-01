<script setup lang="ts">
import type { RuntimeAddress } from '@advjs/types'
import type { Component } from 'vue'
import type { PlayOptions } from '../../composables/hero'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import advPalette from '../../../../../packages/parser/syntaxes/adv.palette.json'
import { aiModeKey, createAiMode, preloadAi } from '../../composables/ai-mode'
import { prefersReducedMotion, useHomeCopy, useInView } from '../../composables/home'
import { playerKey, useStoryPlayer } from '../../composables/player'
import { useHomeSkin } from '../../composables/skin'
import { demoSources } from '../../data/demo-sources'
import { tokenizeJson } from '../../utils/json-tokens'
import { skinComponents } from './data/skin-components'
import { nextStory } from './data/skins'
import HomeDemoGuide from './HomeDemoGuide.vue'
import HomeImplementation from './HomeImplementation.vue'
import HomeRich from './HomeRich.vue'
import HomeSegmented from './HomeSegmented.vue'
import HomeSourceLoading from './HomeSourceLoading.vue'
import HomeSouvenir from './HomeSouvenir.vue'
import HomeTicket from './HomeTicket.vue'
import HomeTransitionCue from './HomeTransitionCue.vue'

const HomeAiSettings = defineAsyncComponent(() => import('./ai/HomeAiSettings.vue'))
const ContinuationAiLayer = defineAsyncComponent(() => import('./ai/ContinuationAiLayer.vue'))

const t = useHomeCopy()
const { skin, set, script } = useHomeSkin()

// AI mode: Endless Tram (`tram`), Life Simulator (`life`), or P2 continuation on any hand-written skin.
const ai = createAiMode(t.value.locale === 'en' ? 'en' : 'zh')
provide(aiModeKey, ai)
const aiRun = computed(() => {
  if (!ai.on.value)
    return undefined
  if (ai.mode.value === 'continuation')
    return ai.run.value
  if (skin.value === 'tram' && ai.mode.value === 'endless-tram')
    return ai.run.value
  if (skin.value === 'life' && ai.mode.value === 'life-sim')
    return ai.run.value
  return undefined
})
const story = computed(() => aiRun.value?.story.value ?? script.value)
/** The file the model is writing, shown in the explorer as it streams. */
const aiWriting = computed(() => aiRun.value?.writing.value)
watch(skin, () => {
  if (ai.on.value)
    ai.leave()
})
onBeforeUnmount(() => ai.leave())

// The pane is always a night panel, so it takes the dark side of the shared ADV palette.
const paletteVars = Object.fromEntries(
  Object.entries(advPalette.palettes.dark).map(([role, color]) => [`--adv-${role}`, color]),
)

// Player
const playerEl = useTemplateRef('playerEl')
// Watch the stage, not the section: stacked on narrow screens, the section is taller than the viewport.
const inView = useInView(playerEl, 0.35)
const tab = ref<'stage' | 'flow' | 'json'>('stage')
const flowComponent = shallowRef<Component>()
const flowFailed = ref(false)
const flowNeedsReload = ref(false)
let flowLoading = false
function hasBrokenFlowStylesheet(): boolean {
  if (typeof document === 'undefined')
    return false
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
  const flowLinks = links.filter(link => link.href.includes('HomeFlowPreview'))
  return flowLinks.length > 0 && flowLinks.every(link => !link.sheet)
}
async function loadFlow(explicit = false) {
  if (flowNeedsReload.value) {
    if (explicit)
      window.location.reload()
    return
  }
  if (flowComponent.value || flowLoading)
    return
  flowFailed.value = false
  flowLoading = true
  try {
    const mod = await import('./HomeFlowPreview.vue')
    if (hasBrokenFlowStylesheet()) {
      flowFailed.value = true
      flowNeedsReload.value = true
      return
    }
    flowComponent.value = mod.default
  }
  catch {
    flowFailed.value = true
  }
  finally {
    flowLoading = false
  }
}
watch(tab, (next) => {
  if (next === 'flow' && !flowComponent.value && !flowNeedsReload.value)
    void loadFlow()
})
const souvenir = useTemplateRef('souvenir')
const paused = ref(false)
const sourceHovered = ref(false)
const player = useStoryPlayer(
  story,
  computed(() => !paused.value && inView.value),
  playerEl,
  { autoPaused: computed(() => sourceHovered.value || tab.value !== 'stage') },
)
const { currentId, chapterId, current, variables, file: playingFile, lines: litLines, jump } = player
const { xrayActive, xray, toggleXray, pulseRole, beat, recentChanges, stage, when } = player
const guide = useTemplateRef('guide')
function advance() {
  guide.value?.mark(0)
  return player.next()
}
provide(playerKey, { ...player, next: advance })
ai.attach(player)

watch(tab, (next) => {
  if (next !== 'stage')
    player.skipping.value = false
})

const previewTabs = computed(() => [
  { value: 'stage', label: t.value.script.stage, id: 'script-tab-stage', controls: 'script-panel-stage' },
  { value: 'flow', label: t.value.script.flow, id: 'script-tab-flow', controls: 'script-panel-flow' },
  { value: 'json', label: 'RuntimeProgram', id: 'script-tab-json', controls: 'script-panel-json' },
])
const hasInlineAi = computed(() => skin.value === 'tram' || skin.value === 'life')
const inlineAiActive = computed(() => ai.on.value && (skin.value === 'tram' ? ai.mode.value === 'endless-tram' : ai.mode.value === 'life-sim'))
function toggleInlineAi() {
  if (inlineAiActive.value) {
    ai.leave()
  }
  else {
    tab.value = 'stage'
    ai.enter(skin.value === 'life' ? 'life-sim' : undefined)
  }
}

const nextSkin = computed(() => nextStory(skin.value, player.trail.value.at(-1)))

// Project explorer: the story's files as a tree, and the open file, which follows the playhead
// from file to file and chapter to chapter until someone opens another one.
interface Row {
  path: string
  name: string
  depth: number
  dir: boolean
  /** set on `adv/chapters/<chapter>/` folders */
  chapter?: string
}

const showImplementation = ref(false)
const implementation = computed(() => demoSources(skin.value))
const entryChapter = computed(() => story.value.program.entry.chapterId)

const rows = computed<Row[]>(() => {
  const order = (path: string) => {
    const chapter = path.match(/^adv\/chapters\/([^/]+)/)?.[1]
    const chapterRank = chapter ? (chapter === entryChapter.value ? 0 : 1) : 0
    const top = ['adv.config.json', 'adv/settings', 'adv/chapters', 'adv/characters', 'adv/world.md'].findIndex(prefix => path.startsWith(prefix))
    return [top === -1 ? 9 : top, chapterRank, path] as const
  }
  const writing = aiWriting.value?.path
  const files = [...story.value.files, ...(writing && !story.value.files.includes(writing) ? [writing] : [])].sort((a, b) => {
    const [x, y] = [order(a), order(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2])
  })
  const out: Row[] = []
  const seen = new Set<string>()
  for (const path of files) {
    const parts = path.split('/')
    parts.slice(0, -1).forEach((name, depth) => {
      const dir = parts.slice(0, depth + 1).join('/')
      if (seen.has(dir))
        return
      seen.add(dir)
      out.push({ path: dir, name: `${name}/`, depth, dir: true, chapter: parts[depth - 1] === 'chapters' && parts[depth - 2] === 'adv' ? name : undefined })
    })
    out.push({ path, name: parts.at(-1)!, depth: parts.length - 1, dir: false })
  }
  if (!showImplementation.value)
    return out
  out.push({ path: 'implementation', name: t.value.script.implementation, depth: 0, dir: true })
  for (const path of implementation.value.keys())
    out.push({ path, name: path.split('/').at(-1)!, depth: 1, dir: false })
  return out
})

const openFile = ref<string>()
const following = ref(true)
const shownFile = computed(() => (following.value ? aiWriting.value?.path ?? playingFile.value : openFile.value) ?? playingFile.value ?? story.value.chapters[0]?.sources[0])

const loadSource = computed(() => implementation.value.get(shownFile.value ?? ''))

function toggleImplementation() {
  showImplementation.value = !showImplementation.value
  if (!showImplementation.value && loadSource.value)
    following.value = true
  if (showImplementation.value) {
    const first = implementation.value.keys().next().value
    if (first)
      open(first)
  }
}

const sourceTokens = shallowRef<typeof import('./data/stories.data').data>()
const sourceFailed = ref(false)
const sourcePane = useTemplateRef('sourcePane')
const nearDemo = useInView(sourcePane, 0, '80px')
async function loadTokens() {
  sourceFailed.value = false
  try {
    sourceTokens.value = (await import('./data/stories.data')).data
  }
  catch {
    sourceFailed.value = true
  }
}
watch(nearDemo, () => void loadTokens(), { once: true })

function onPlayKey(event: KeyboardEvent) {
  if (tab.value !== 'stage' || ai.on.value || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    void advance()
  }
  else if (/^[1-9]$/.test(event.key)) {
    const choice = player.choices.value[Number(event.key) - 1]
    if (choice && !choice.locked)
      void player.choose(choice)
  }
}

async function play(options?: PlayOptions) {
  tab.value = options?.tab ?? 'stage'
  if (options?.xray !== undefined)
    xray.value = options.xray
  following.value = true
  if (player.ended.value && !ai.on.value && options?.tab !== 'json' && options?.tab !== 'flow')
    await player.replay()
  await nextTick()
  playerEl.value?.focus({ preventScroll: true })
  playerEl.value?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' })
}

async function onFlowJump(address: RuntimeAddress) {
  if (ai.on.value)
    return
  following.value = true
  await jump(address)
  guide.value?.mark(1)
}

async function onFlowPlayStage(address?: RuntimeAddress) {
  if (address && !ai.on.value)
    await onFlowJump(address)
  tab.value = 'stage'
  await nextTick()
  playerEl.value?.focus({ preventScroll: true })
}

defineExpose({ play })

watch(story, () => {
  following.value = true
  openFile.value = undefined
})

function open(path: string) {
  following.value = path === playingFile.value
  openFile.value = path
}

/** Nodes that start on each line of the shown file, for click-to-play. */
const lineToNode = computed(() => {
  const map: Record<number, { key: string, starts: boolean }> = {}
  for (const [key, source] of Object.entries(story.value.nodes)) {
    if (source.file === shownFile.value)
      source.lines.forEach((line, i) => map[line] = { key, starts: i === 0 })
  }
  return map
})

/** Build-time tokens for the hand-written stories; the AI run highlights its own files in the browser. */
const fileTokens = computed(() => {
  const path = shownFile.value ?? ''
  if (aiWriting.value?.path === path)
    return aiWriting.value.lines
  if (aiRun.value?.story.value === story.value)
    return aiRun.value.tokens.value[path] ?? []
  return sourceTokens.value?.[story.value.id]?.[path] ?? []
})

const sourceLines = computed(() => fileTokens.value.map((tokens, i) => {
  const node = lineToNode.value[i + 1]
  return {
    no: i + 1,
    tokens,
    node: node?.key,
    starts: !!node?.starts,
  }
}))

const activeLines = computed(() => litLines.value[shownFile.value ?? ''])

// Auto-scroll the side-by-side source pane internally to the current playing node.
const codeEl = useTemplateRef<HTMLElement>('codeEl')
watch([() => player.currentKey.value, shownFile, following, inView, () => sourceLines.value.length], (_, __, cleanup) => {
  if (!following.value || !inView.value || !window.matchMedia('(min-width: 640px)').matches)
    return
  const frame = requestAnimationFrame(() => {
    const container = codeEl.value
    if (!container)
      return
    const targetLine = story.value.nodes[player.currentKey.value]?.lines[0]
    const target = (targetLine ? container.querySelector<HTMLElement>(`.code-line[data-line="${targetLine}"]`) : null)
      ?? container.querySelector<HTMLElement>('.code-line.is-active')
    if (!target)
      return
    const top = Math.max(0, target.offsetTop - container.clientHeight * 0.35)
    container.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  })
  cleanup(() => cancelAnimationFrame(frame))
}, { flush: 'post' })

// On phones a choice can change the script below the player in the same
// frame. Show its first rows immediately, then fill the reserved space as
// the existing choice pulse ends. Never collapse a file already on screen.
const previewBeat = ref<number>()
const previewRows = 12
watch(fileTokens, (lines) => {
  const playing = following.value && inView.value && !aiRun.value
  previewBeat.value = playing && pulseRole.value === 'choice' && lines.length > previewRows && window.matchMedia('(max-width: 639px)').matches
    ? beat.value
    : undefined
})
const visibleLines = computed(() => previewBeat.value === beat.value && pulseRole.value === 'choice'
  ? sourceLines.value.slice(0, previewRows)
  : sourceLines.value)

// Let the browser lay out a changed file before measuring its tab position.
const treeEl = useTemplateRef('treeEl')
watch([shownFile, following], (_, __, cleanup) => {
  if (!window.matchMedia('(max-width: 639px)').matches)
    return
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      const tree = treeEl.value
      const row = tree?.querySelector<HTMLElement>('.is-open')
      if (tree && row)
        tree.scrollTo({ left: row.offsetLeft - 12, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    })
  })
  cleanup(() => cancelAnimationFrame(frame))
}, { flush: 'post' })

async function jumpToLine(key: string) {
  const [chapterId, nodeId] = key.split('#')
  following.value = true
  await jump({ chapterId, nodeId })
  guide.value?.mark(1)
  // On narrow screens the stage sits above the source; bring it back into view.
  const rect = playerEl.value?.getBoundingClientRect()
  if (rect && (rect.bottom < 80 || rect.top > window.innerHeight))
    playerEl.value!.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
}

// RuntimeProgram pane: the node on stage, then the variables the runtime holds.
const json = computed(() => tokenizeJson(JSON.stringify(current.value, null, 2)))
const changedKeys = computed(() => new Set(player.changes.value.map(change => change.key)))
const stateJson = computed(() => {
  if (!Object.keys(variables.value).length)
    return []
  return tokenizeJson(JSON.stringify(variables.value, null, 2)).map((tokens) => {
    const isTopKey = tokens[0]?.text === '  ' && tokens[1]?.kind === 'key'
    const key = isTopKey ? tokens[1].text.slice(1, -1) : ''
    return { tokens, changed: !!key && changedKeys.value.has(key) }
  })
})
</script>

<template>
  <section id="script" class="h-section script-demo" aria-labelledby="script-demo-title">
    <header class="h-head">
      <a class="h-anchor h-hud" href="#script">{#script}</a>
      <h2 id="script-demo-title" class="h-title">
        {{ t.script.title }}
      </h2>
      <p class="h-lead">
        <HomeRich :text="t.script.lead" />
      </p>
    </header>

    <HomeDemoGuide ref="guide" :in-view="inView" />
    <div class="demo" :style="paletteVars" @pointerdown.capture="guide?.touch()" @keydown.capture="guide?.touch()">
      <div
        ref="sourcePane"
        class="source h-ink h-skinned"
        @pointerenter="event => event.pointerType === 'mouse' && (sourceHovered = true)"
        @pointerleave="sourceHovered = false"
      >
        <div class="pane-bar">
          <span class="file">
            <span class="i-vscode-icons-default-root-folder-opened" aria-hidden="true" />
            <span v-if="loadSource" class="crumbs" :title="shownFile"><b>{{ shownFile }}</b></span>
            <span v-else class="crumbs">{{ story.id }}/<b>{{ shownFile }}</b></span>
          </span>
          <button
            class="source-toggle" type="button" :aria-pressed="showImplementation"
            :title="t.script.implementation" :aria-label="t.script.implementation" @click="toggleImplementation"
          >
            <span class="i-ri-code-s-slash-line" aria-hidden="true" />
            <span class="toggle-label">Vue / TS</span>
          </button>
          <button v-if="!following" type="button" class="follow" @click="following = true">
            {{ t.script.follow }}
          </button>
        </div>
        <div class="explorer">
          <nav ref="treeEl" class="tree" :aria-label="t.script.files">
            <template v-for="row in rows" :key="row.path">
              <span v-if="row.dir" class="row is-dir" :style="{ '--depth': row.depth }">
                <span class="i-vscode-icons-default-folder-opened" aria-hidden="true" />
                <span class="name">{{ row.name }}</span>
                <span v-if="row.chapter" class="tag" :class="{ 'is-here': row.chapter === chapterId }">
                  {{ row.chapter === entryChapter ? t.script.entry : t.script.chapter }}
                </span>
              </span>
              <button
                v-else
                type="button"
                class="row is-file"
                :title="row.name"
                :class="{ 'is-open': row.path === shownFile, 'is-playing': row.path === playingFile, 'is-writing': row.path === aiWriting?.path }"
                :style="{ '--depth': row.depth }"
                :aria-current="row.path === shownFile ? 'page' : undefined"
                @click="open(row.path)"
              >
                <span v-if="row.path.endsWith('.vue')" class="i-vscode-icons-file-type-vue" aria-hidden="true" />
                <span v-else-if="row.path.endsWith('.ts')" class="i-vscode-icons-file-type-typescript" aria-hidden="true" />
                <span v-else-if="row.path.endsWith('.json')" class="i-vscode-icons-file-type-json" aria-hidden="true" />
                <span v-else class="i-vscode-icons-file-type-markdown" aria-hidden="true" />
                <span class="name">{{ row.name }}</span>
                <span v-if="row.path === aiWriting?.path" class="writing" aria-hidden="true" />
                <span v-else-if="row.path === playingFile" class="playhead" :aria-label="t.script.playing" />
              </button>
            </template>
          </nav>
          <HomeImplementation v-if="loadSource" :key="shownFile" :load="loadSource" :path="shownFile!" :aria-label="shownFile" />
          <HomeSourceLoading v-else-if="!sourceTokens && !aiRun" :active="nearDemo" :failed="sourceFailed" @retry="loadTokens" />
          <div v-else :key="`${story.id}/${shownFile}`" ref="codeEl" class="code" :aria-label="`${t.script.source}: ${shownFile}`">
            <component
              :is="line.starts ? 'button' : 'div'"
              v-for="line in visibleLines"
              :key="line.no"
              v-memo="[line, activeLines?.has(line.no)]"
              class="code-line"
              :class="{ 'is-active': activeLines?.has(line.no), 'is-node': !!line.node }"
              :data-line="line.no"
              :type="line.starts ? 'button' : undefined"
              :title="line.starts ? t.script.jumpHint : undefined"
              :aria-current="line.starts && activeLines?.has(line.no) ? 'step' : undefined"
              @click="line.node && jumpToLine(line.node)"
            >
              <span class="no" aria-hidden="true">{{ line.no }}</span>
              <span class="text"><span v-for="(tok, i) in line.tokens" :key="i" :class="tok.role && `t-${tok.role}`">{{ tok.text }}</span></span>
            </component>
            <div v-if="visibleLines.length < sourceLines.length" aria-hidden="true" :style="{ height: `${sourceLines.length - visibleLines.length}lh` }" />
          </div>
        </div>
      </div>

      <div id="play" ref="playerEl" class="player" tabindex="-1" :aria-label="t.skins[skin].name" role="region" @keydown.self="onPlayKey">
        <div class="pane-bar">
          <HomeSegmented
            :model-value="tab"
            :label="t.script.preview"
            :options="previewTabs"
            @update:model-value="value => {
              tab = value as 'stage' | 'flow' | 'json'
              if (value === 'flow' || value === 'json')
                guide?.mark(2)
            }"
          />
          <div class="bar-tools">
            <button
              v-show="tab === 'stage'"
              type="button"
              class="xray"
              :aria-pressed="xray"
              :title="t.ui.xrayHint"
              @click="guide?.mark(2); toggleXray()"
            >
              <span class="i-ri-eye-line" aria-hidden="true" />
              {{ t.ui.xray }}
            </button>
            <button
              v-if="hasInlineAi"
              type="button"
              class="xray ai-btn"
              :aria-pressed="inlineAiActive"
              :aria-busy="ai.loading.value"
              :aria-label="t.ui.ai"
              :title="t.ui.ai"
              @pointerenter="preloadAi"
              @focus="preloadAi"
              @click="guide?.mark(2); toggleInlineAi()"
            >
              AI
            </button>
            <button
              v-else-if="tab === 'stage' && !ai.on.value"
              type="button"
              class="xray ai-btn"
              :title="t.ui.aiContinueHint"
              @pointerenter="preloadAi"
              @focus="preloadAi"
              @click="guide?.mark(2); ai.enter('continuation', script.id)"
            >
              {{ t.ui.aiContinue }}
            </button>
            <span class="h-hud story-name">{{ t.skins[skin].name }}</span>
          </div>
        </div>

        <div class="panels">
          <div
            v-show="tab === 'stage'"
            id="script-panel-stage"
            class="screen-slot"
            :class="{ 'is-xray': xrayActive }"
            role="tabpanel"
            aria-labelledby="script-tab-stage"
          >
            <component :is="skinComponents[skin].stage" class="h-skinned h-stage" :still="!inView" @souvenir="souvenir?.open()" />
            <ContinuationAiLayer v-if="ai.on.value && ai.mode.value === 'continuation'" />
            <div class="stage-notes">
              <template v-if="xrayActive">
                <span class="h-insight">#{{ currentId }}</span>
                <span v-if="when" class="h-insight">when {{ when }} ✓</span>
                <span v-if="stage.background" class="h-insight">stage.background = "{{ stage.background }}"</span>
              </template>
              <span role="status" class="changes">
                <span v-for="delta in recentChanges" :key="delta" class="h-insight">{{ delta }}</span>
              </span>
            </div>
            <HomeTransitionCue v-if="xrayActive" />
          </div>

          <div
            v-show="tab === 'flow'"
            id="script-panel-flow"
            class="flow h-ink"
            role="tabpanel"
            aria-labelledby="script-tab-flow"
          >
            <HomeSourceLoading
              v-if="tab === 'flow' && !flowComponent"
              :active="true"
              :failed="flowFailed"
              :loading-text="t.script.flowUi.loading"
              :retry-text="flowNeedsReload ? t.script.flowUi.reloadRetry : t.script.flowUi.retry"
              @retry="loadFlow(true)"
            />
            <component
              :is="flowComponent"
              v-else-if="tab === 'flow'"
              :program="story.program"
              :source-nodes="story.nodes"
              :skin="skin"
              :current-key="player.currentKey.value"
              :visited="player.state.value.visited"
              :chosen-records="player.state.value.choices"
              :variables="variables"
              :live-choices="player.choices.value"
              :can-step="!player.ended.value && !player.choices.value.length && !player.activity.value"
              :ended="player.ended.value"
              :has-activity="!!player.activity.value"
              :ai-active="ai.on.value"
              @jump="onFlowJump"
              @choose="player.choose"
              @step="player.step"
              @replay="player.replay"
              @play-stage="onFlowPlayStage"
            />
          </div>

          <div
            v-show="tab === 'json'"
            id="script-panel-json"
            class="json h-ink"
            role="tabpanel"
            aria-labelledby="script-tab-json"
          >
            <div v-if="tab === 'json'" class="json-body">
              <details class="trace">
                <summary>runtime.trace()</summary>
                <div v-for="entry in player.trace().slice(-10).reverse()" :key="entry.sequence">
                  {{ entry.sequence }} · {{ entry.command }} → {{ entry.to.chapterId }}#{{ entry.to.nodeId }}
                </div>
              </details>
              <div class="json-head">
                <p class="json-path">
                  chapters.{{ chapterId }}.nodes["{{ currentId }}"]
                </p>
                <button
                  v-if="player.ended.value && !ai.on.value"
                  type="button"
                  class="json-step"
                  @click="player.replay()"
                >
                  {{ t.script.replay }}
                </button>
                <button
                  v-else-if="!player.ended.value && !player.choices.value.length && !player.activity.value"
                  type="button"
                  class="json-step"
                  @click="player.step()"
                >
                  {{ t.script.stepNext }} →
                </button>
              </div>
              <div v-if="player.choices.value.length" class="json-choices">
                <button
                  v-for="choice in player.choices.value"
                  :key="choice.id"
                  type="button"
                  class="json-choice"
                  :disabled="choice.locked"
                  @click="player.choose(choice)"
                >
                  {{ choice.label }}
                  <span v-if="!choice.open" class="json-choice-to">→ {{ choice.target }}</span>
                </button>
              </div>
              <pre><code><span v-for="(line, i) in json" :key="i" class="json-line"><span v-for="(tok, j) in line" :key="j" :class="tok.kind && `t-${tok.kind}`">{{ tok.text }}</span>
</span></code></pre>
              <template v-if="stateJson.length">
                <p class="json-path is-state">
                  runtime.state.variables
                </p>
                <pre><code><span v-for="(line, i) in stateJson" :key="i" class="json-line" :class="{ 'is-changed': line.changed }"><span v-for="(tok, j) in line.tokens" :key="j" :class="tok.kind && `t-${tok.kind}`">{{ tok.text }}</span>
</span></code></pre>
              </template>
            </div>
          </div>
        </div>

        <div v-if="tab === 'stage' && player.ended.value && !ai.on.value" class="ending" aria-live="polite">
          <button type="button" @click="player.replay()">
            {{ t.script.replay }}
          </button>
          <button type="button" @click="set(nextSkin)">
            {{ t.script.nextStory }} · {{ t.skins[nextSkin].name }} →
          </button>
        </div>

        <HomeSouvenir v-if="!ai.on.value && tab === 'stage'" ref="souvenir" :key="skin" @pause="paused = $event" />
        <HomeTicket v-if="!ai.on.value" v-show="tab === 'stage'" />
        <ul class="notes">
          <li class="feature">
            <HomeRich :text="t.script.feature[skin]" />
          </li>
          <li>
            <a class="h-link" href="/guide/advscript/syntax">{{ t.script.syntax }}</a>
          </li>
        </ul>
      </div>
    </div>

    <HomeAiSettings v-if="ai.settingsOpen.value" />
  </section>
</template>

<style scoped>
.demo {
  display: grid;
  gap: 20px;
}

@media (min-width: 960px) {
  .demo {
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    gap: 24px;
    align-items: start;
  }
}

.source {
  order: 2;
}

.player {
  order: 1;
  min-width: 0;
  scroll-margin-top: 12px;
}

@media (min-width: 640px) {
  .source {
    display: flex;
    flex-direction: column;
    max-height: clamp(320px, calc(100svh - var(--vp-nav-height) - 96px), 780px);
  }
}

@media (min-width: 960px) {
  .source {
    order: 0;
    align-self: stretch;
    max-height: clamp(560px, calc(100svh - var(--vp-nav-height) - 96px), 780px);
  }

  .player {
    scroll-margin-top: calc(var(--vp-nav-height) + 16px);
    order: 0;
    align-self: start;
    position: sticky;
    top: calc(var(--vp-nav-height) + 24px);
  }
}

.pane-bar {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  min-height: 48px;
}

.source .pane-bar {
  flex: none;
  padding: 0 16px;
  border-bottom: 1px solid rgba(160, 190, 240, 0.12);
}

.player .pane-bar {
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.bar-tools {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-left: auto;
}

.file {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
  font-family: var(--h-mono);
  font-size: 13px;
  color: var(--h-mist-3);
}

.crumbs {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  direction: rtl;
  text-align: left;
}

.crumbs b {
  font-weight: 500;
  color: var(--h-mist);
}

.source-toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  margin-left: auto;
  padding: 0 6px;
  color: var(--h-mist-2);
  cursor: pointer;
  font: 12px var(--h-mono);
}

.source-toggle:hover,
.source-toggle[aria-pressed='true'] {
  color: var(--h-lamp);
}

.source-toggle > span:first-child {
  font-size: 18px;
}

@media (max-width: 520px) {
  .source-toggle[aria-pressed='true'] .toggle-label {
    display: none;
  }
}

.follow {
  flex: none;
  padding: 2px 10px;
  border: 1px solid var(--h-lamp);
  border-radius: 999px;
  font-size: 12px;
  color: var(--h-lamp);
  cursor: pointer;
}

@media (max-width: 639px) {
  .follow {
    min-height: 32px;
    padding: 4px 12px;
  }
}

@media (max-width: 560px) {
  .player :deep(.h-seg > button) {
    padding-inline: 10px;
    font-size: 13px;
  }

  .player .bar-tools {
    margin-left: 0;
  }

  .player .story-name {
    display: none;
  }
}

/* Explorer: the project tree beside the open file */

.explorer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  flex: 1 1 auto;
  min-height: 0;
}

@media (min-width: 640px) {
  .explorer {
    grid-template-columns: 208px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    overflow: hidden;
  }
}

.tree {
  display: flex;
  gap: 2px;
  padding: 10px 12px;
  overflow-x: auto;
  border-bottom: 1px solid rgba(160, 190, 240, 0.12);
  font-family: var(--h-mono);
  font-size: 12px;
  scrollbar-width: thin;
}

@media (min-width: 640px) {
  .tree {
    flex-direction: column;
    min-height: 0;
    padding: 12px 0;
    overflow-x: hidden;
    overflow-y: auto;
    border-right: 1px solid rgba(160, 190, 240, 0.12);
    border-bottom: 0;
  }
}

.row {
  display: flex;
  flex: none;
  gap: 6px;
  align-items: center;
  min-height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  color: var(--h-mist-3);
  text-align: left;
  white-space: nowrap;
}

@media (min-width: 640px) {
  .row {
    padding: 0 10px 0 calc(10px + var(--depth) * 10px);
    border-radius: 0;
  }
}

/* On phones the tree is a strip of files; folders give way to their files */
@media (max-width: 639px) {
  .row {
    min-height: 36px;
    padding: 0 12px;
  }

  .row.is-dir {
    display: none;
  }
}

.row .name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.row.is-file {
  cursor: pointer;
}

.row.is-file:hover {
  color: var(--h-mist);
  background: rgba(160, 190, 240, 0.06);
}

.row.is-open {
  color: var(--h-mist);
  background: rgba(160, 190, 240, 0.1);
}

.row.is-playing {
  color: #fff;
}

.row.is-playing .name {
  font-weight: 600;
}

/* The playhead: a lamp beside the file that's running, flaring as it arrives */
.playhead {
  flex: none;
  width: 7px;
  height: 7px;
  margin-left: auto;
  border-radius: 50%;
  background: var(--h-lamp);
  box-shadow: 0 0 8px var(--h-lamp);
  animation: playhead-arrive 0.6s var(--h-ease);
}

/* AI mode: the file being written pulses until the engine accepts it */
.writing {
  flex: none;
  width: 7px;
  height: 7px;
  margin-left: auto;
  border-radius: 50%;
  background: var(--h-cyan);
  box-shadow: 0 0 8px var(--h-cyan);
  animation: writing-pulse 1s ease-in-out infinite alternate;
}

@keyframes writing-pulse {
  from {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .writing {
    animation: none;
  }
}

.tag {
  margin-left: auto;
  padding: 0 6px;
  border: 1px solid rgba(160, 190, 240, 0.25);
  border-radius: 4px;
  font-size: 10px;
  line-height: 16px;
  color: var(--h-mist-3);
}

.tag.is-here {
  border-color: var(--h-lamp);
  color: var(--h-lamp);
}

.xray {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  min-height: 34px;
  padding: 0 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  font-size: 13px;
  color: var(--vp-c-text-2);
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color 0.18s,
    color 0.18s,
    background-color 0.18s;
}

.xray[aria-pressed='true'],
.xray:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.xray[aria-pressed='true'] {
  background: var(--vp-c-brand-soft);
}

.story-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-text-2);
}

/* Source */

.code {
  padding: 12px 0;
  font-family: var(--h-mono);
  font-size: 13.5px;
  line-height: 22px;
}

@media (min-width: 640px) {
  .code {
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }
}

.code-line {
  position: relative;
  display: flex;
  width: 100%;
  min-height: 22px;
  padding: 0 16px 0 0;
  text-align: left;
  color: inherit;
  transition: background-color 0.25s;
}

.code-line::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--h-lamp);
  opacity: 0;
  transition: opacity 0.25s;
}

.code-line.is-node {
  cursor: pointer;
}

.source .code-line:focus-visible {
  outline-offset: -2px;
}

.code-line.is-node:hover,
.code-line.is-node:focus-visible {
  background: rgba(160, 190, 240, 0.1);
}

.code-line.is-node:hover::before,
.code-line.is-node:focus-visible::before {
  opacity: 0.45;
}

.code-line.is-node:hover .no,
.code-line.is-node:focus-visible .no {
  color: transparent;
}

.code-line.is-node:hover .no::after,
.code-line.is-node:focus-visible .no::after {
  content: '▶';
  position: absolute;
  right: 14px;
  font-size: 10px;
  color: var(--h-lamp);
}

.code-line.is-active {
  background: rgba(255, 196, 107, 0.1);
}

.code-line.is-active::before {
  opacity: 1;
}

.no {
  position: relative;
  flex: none;
  width: 44px;
  padding-right: 14px;
  text-align: right;
  color: var(--h-mist-3);
  opacity: 0.7;
  user-select: none;
}

.is-active .no {
  color: var(--h-lamp);
  opacity: 1;
}

.text {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.t-muted {
  color: var(--adv-muted);
}

.t-key {
  color: var(--h-mist-2);
}

.t-str {
  color: var(--h-mist);
}

.t-num {
  color: var(--h-lamp);
}

.t-bool {
  color: var(--adv-choice);
}

.t-null {
  color: var(--adv-muted);
  font-style: italic;
}

/* AdvScript roles, coloured by the shared palette (packages/parser/syntaxes/adv.palette.json) */
.t-scene {
  font-weight: 700;
  color: var(--adv-scene);
}

.t-heading {
  font-weight: 700;
  color: #fff;
}

.t-speaker {
  font-weight: 700;
  color: var(--adv-speaker);
}

.t-status {
  color: var(--adv-status);
}

.t-narration {
  font-style: italic;
  color: var(--adv-narration);
}

.t-choice {
  color: var(--adv-choice);
}

.t-anchor {
  color: var(--adv-anchor);
}

/* Stage: drawn by the skin */

.screen-slot {
  position: relative;
  width: 100%;
  min-height: 440px;
}

.screen-slot.is-xray::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 3;
  border: 1.5px dashed color-mix(in srgb, var(--vp-c-brand-1) 75%, transparent);
  border-radius: var(--h-stage-radius, 14px);
  pointer-events: none;
}

.screen-slot,
.flow,
.json {
  box-sizing: border-box;
  height: clamp(440px, 64svh, 520px);
  animation: panel-in 150ms ease;
}

@media (min-width: 640px) {
  .screen-slot,
  .flow,
  .json {
    height: auto;
    aspect-ratio: 4 / 3;
  }
}

@keyframes panel-in {
  from {
    opacity: 0.4;
  }
}

.stage-notes,
.changes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  pointer-events: none;
}

.stage-notes {
  position: absolute;
  z-index: 3;
  inset: auto 14px 6px;
}

.is-xray .stage-notes {
  inset: 12px 14px auto;
}

.changes {
  margin-left: auto;
  color: var(--adv-choice);
}

/* JSON */

.json {
  display: flex;
  flex-direction: column;
}

.json-body {
  flex: 1;
  min-height: 0;
  padding: 16px 20px;
  overflow: auto;
  scrollbar-color: rgba(160, 190, 240, 0.3) transparent;
}

.trace {
  margin-bottom: 14px;
  font: 12px/1.7 var(--h-mono);
  overflow-wrap: anywhere;
}

.trace summary {
  color: var(--h-lamp);
  cursor: pointer;
}

.json-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.json-path {
  margin: 0;
  font-family: var(--h-mono);
  font-size: 12px;
  color: var(--h-mist-3);
}

.json-step {
  padding: 4px 10px;
  border: 1px solid rgba(160, 190, 240, 0.28);
  border-radius: 6px;
  font-family: var(--h-system);
  font-size: 12px;
  font-weight: 500;
  color: var(--h-mist);
  cursor: pointer;
  background: rgba(160, 190, 240, 0.08);
  transition:
    border-color 0.18s,
    background-color 0.18s;
}

.json-step:hover {
  border-color: var(--h-lamp);
  background: rgba(255, 196, 107, 0.12);
}

.json-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.json-choice {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  padding: 4px 10px;
  border: 1px solid rgba(255, 196, 107, 0.35);
  border-radius: 6px;
  font-size: 12px;
  color: var(--h-mist);
  cursor: pointer;
  background: rgba(255, 196, 107, 0.08);
}

.json-choice:hover:not(:disabled) {
  border-color: var(--h-lamp);
  background: rgba(255, 196, 107, 0.16);
}

.json-choice:disabled {
  opacity: 0.45;
  cursor: default;
}

.json-choice-to {
  font-family: var(--h-mono);
  font-size: 11px;
  color: var(--h-mist-3);
}

.json-path.is-state {
  margin-top: 20px;
  margin-bottom: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}

.json pre {
  margin: 0;
  font-family: var(--h-mono);
  font-size: 13px;
  line-height: 21px;
}

.json-line {
  white-space: pre-wrap;
  border-radius: 3px;
  transition: background-color 0.35s ease;
}

.json-line.is-changed {
  padding-inline: 4px;
  margin-inline: -4px;
  background: rgba(255, 196, 107, 0.16);
}

.ending {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}

.ending button {
  padding: 0 14px;
  min-height: 44px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
}

.ending button:last-child {
  color: var(--vp-button-brand-text);
  background: var(--vp-button-brand-bg);
}

.ending button:hover {
  border-color: var(--vp-c-brand-1);
}

/* Notes */

.notes .feature {
  color: var(--vp-c-text-1);
}

.notes {
  display: grid;
  gap: 10px;
  margin: 20px 0 0;
  padding: 0;
  font-size: 14px;
  line-height: 1.7;
  color: var(--vp-c-text-2);
  list-style: none;
}

.notes :deep(code) {
  padding: 1px 6px;
  border-radius: 4px;
  font-family: var(--h-mono);
  font-size: 0.9em;
  color: var(--vp-c-text-1);
  background: var(--vp-c-default-soft);
}

@keyframes playhead-arrive {
  from {
    transform: scale(2.4);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .screen-slot,
  .flow,
  .json {
    animation: none;
  }

  .code-line,
  .code-line::before {
    transition: none;
  }

  .playhead {
    animation: none;
  }
}

@media (orientation: landscape) and (max-height: 500px) {
  /* Leave the 60px preview toolbar just above the viewport. */
  .player {
    scroll-margin-top: -56px;
  }

  .screen-slot {
    height: calc(100svh - 8px);
    min-height: 340px;
    aspect-ratio: auto;
  }
}
</style>
