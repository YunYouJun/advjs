<script setup lang="ts">
import type { JsonObject, RuntimeAddress, RuntimeChoiceRecord, RuntimeProgram } from '@advjs/types'
import type { PlayerChoice } from '../../composables/player'
import type {
  HomeFlowDirection,
  HomeFlowLayoutEdge,
  HomeFlowLayoutNode,
} from '../../utils/home-flow'
import type { SkinId } from './data/skin-ids'
import type { Story } from './data/skins'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { useHomeCopy } from '../../composables/home'
import {
  buildHomeFlowGraph,
  evaluateHomeFlowState,
  layoutHomeFlow,
  safeFlowConditionState,
} from '../../utils/home-flow'

const props = defineProps<{
  program: RuntimeProgram
  sourceNodes?: Story['nodes']
  skin: SkinId
  currentKey: string
  visited: readonly string[]
  chosenRecords: readonly RuntimeChoiceRecord[]
  variables: JsonObject
  liveChoices: readonly PlayerChoice[]
  canStep: boolean
  ended: boolean
  hasActivity: boolean
  aiActive: boolean
}>()

const emit = defineEmits<{
  jump: [address: RuntimeAddress]
  choose: [choice: PlayerChoice]
  step: []
  replay: []
  playStage: [address?: RuntimeAddress]
}>()

const t = useHomeCopy()
const ui = computed(() => t.value.script.flowUi)
const markerPrefix = `hf-${useId().replace(/\W/g, '')}`

const direction = ref<HomeFlowDirection>('LR')
const directionOverridden = ref(false)
const selectedId = ref<string>()
const hoveredEdgeId = shallowRef<string>()
const userMovedCamera = ref(false)
const liveStatus = ref('')
let pendingFocus: 'active-node' | undefined

// Recompute graph whenever the actual program object changes (covers same-ID AI continuation).
const graph = computed(() => buildHomeFlowGraph(props.program, props.sourceNodes))
const layout = computed(() => layoutHomeFlow(graph.value, direction.value))
const evalState = computed(() => evaluateHomeFlowState(graph.value, {
  currentKey: props.currentKey,
  visited: props.visited,
  choices: props.chosenRecords,
  variables: props.variables,
}))

const inspectedId = computed(() => {
  if (selectedId.value && layout.value.nodes.some(node => node.id === selectedId.value))
    return selectedId.value
  return evalState.value.activeStationId
})

const inspectedStation = computed(() =>
  layout.value.nodes.find(node => node.id === inspectedId.value) ?? layout.value.nodes[0],
)

const isInspectingActive = computed(() =>
  !!inspectedStation.value && inspectedStation.value.id === evalState.value.activeStationId,
)

// Resolve displayed dialogue/narration strictly from live runtime state so skipped conditional lines never leak.
const inspectedBeat = computed(() => {
  const station = inspectedStation.value
  if (!station)
    return undefined
  if (isInspectingActive.value) {
    const exact = station.beats.find(beat => beat.key === props.currentKey)
    if (exact)
      return { speaker: exact.speaker, text: exact.text, conditionalNote: false }
  }
  const unconditional = station.beats.find(beat => !beat.whenExpr)
  if (unconditional)
    return { speaker: unconditional.speaker, text: unconditional.text, conditionalNote: false }
  const matching = station.beats.find(beat => safeFlowConditionState(beat.whenExpr, props.variables) === 'true')
  if (matching)
    return { speaker: matching.speaker, text: matching.text, conditionalNote: false }
  if (station.beats.length > 0)
    return { speaker: undefined, text: ui.value.conditionalOnly, conditionalNote: true }
  return undefined
})

const canChooseLive = computed(() =>
  !props.aiActive
  && !!inspectedStation.value?.choiceNodeKey
  && inspectedStation.value.choiceNodeKey === props.currentKey
  && props.liveChoices.length > 0,
)

const inspectedEdges = computed(() =>
  inspectedStation.value
    ? layout.value.edges.filter(edge => edge.from === inspectedStation.value!.id)
    : [],
)

const sourceShort = computed(() => {
  const source = inspectedStation.value?.source
  if (!source)
    return ''
  const name = source.file.split('/').at(-1) ?? source.file
  return `${name}:${source.line}`
})

const visitedCount = computed(() => evalState.value.visitedStationIds.size)
const totalCount = computed(() => graph.value.stations.length)
const chapterCount = computed(() => graph.value.chapters.length)

// Camera: pan & zoom with readability-first auto-fit and full overview support.
const viewportEl = useTemplateRef<HTMLElement>('viewportEl')
const vpSize = ref({ width: 480, height: 240 })
const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)
const smoothCamera = ref(false)
let cameraTimer: ReturnType<typeof setTimeout> | undefined

const OVERVIEW_MIN_ZOOM = 0.28
const MAX_ZOOM = 1.65
const READABLE_ZOOM = 0.72
const READ_FOCUS_ZOOM = 0.8
const isCompactZoom = computed(() => zoom.value < 0.68)

function clampZoom(value: number, floor = OVERVIEW_MIN_ZOOM) {
  return Math.min(MAX_ZOOM, Math.max(floor, value))
}

function pulseCameraEase() {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    return
  smoothCamera.value = true
  clearTimeout(cameraTimer)
  cameraTimer = setTimeout(() => {
    smoothCamera.value = false
  }, 260)
}

function anchorNodeInView(node: HomeFlowLayoutNode | undefined, scale: number, preferLeading = false) {
  const { width: vw, height: vh } = vpSize.value
  if (!node || vw <= 0 || vh <= 0)
    return
  zoom.value = scale
  const gw = layout.value.width * scale
  const gh = layout.value.height * scale
  const isLR = direction.value === 'LR'
  if (preferLeading && isLR && gw > vw) {
    panX.value = Math.min(20, 20 - node.x * scale)
    panY.value = gh <= vh ? (vh - gh) / 2 : vh / 2 - (node.y + node.height / 2) * scale
    return
  }
  if (preferLeading && !isLR && gh > vh) {
    panX.value = gw <= vw ? (vw - gw) / 2 : vw / 2 - (node.x + node.width / 2) * scale
    panY.value = Math.min(18, 18 - node.y * scale)
    return
  }
  panX.value = vw / 2 - (node.x + node.width / 2) * scale
  panY.value = vh / 2 - (node.y + node.height / 2) * scale
}

function fitCamera(forceFull = false, ease = false) {
  const { width: vw, height: vh } = vpSize.value
  const gw = layout.value.width
  const gh = layout.value.height
  if (vw <= 0 || vh <= 0 || gw <= 0 || gh <= 0)
    return

  if (ease)
    pulseCameraEase()

  const margin = 14
  const fitX = (vw - margin * 2) / gw
  const fitY = (vh - margin * 2) / gh
  const fitScale = Math.min(fitX, fitY, 1)

  if (forceFull || fitScale >= READABLE_ZOOM) {
    const scale = clampZoom(fitScale, OVERVIEW_MIN_ZOOM)
    zoom.value = scale
    panX.value = (vw - gw * scale) / 2
    panY.value = (vh - gh * scale) / 2
  }
  else {
    const target = layout.value.nodes.find(n => n.id === inspectedId.value)
      ?? layout.value.nodes.find(n => n.id === evalState.value.activeStationId)
      ?? layout.value.nodes[0]
    anchorNodeInView(target, clampZoom(Math.max(fitScale, READ_FOCUS_ZOOM), OVERVIEW_MIN_ZOOM), true)
  }
}

let fitFrame = 0
function requestFit(forceFull: boolean, ease = false) {
  if (typeof requestAnimationFrame === 'undefined')
    return
  cancelAnimationFrame(fitFrame)
  fitFrame = requestAnimationFrame(() => fitCamera(forceFull, ease))
}

let focusFallbackTimer: ReturnType<typeof setTimeout> | undefined
function scheduleFocusFallback() {
  clearTimeout(focusFallbackTimer)
  focusFallbackTimer = setTimeout(() => {
    if (pendingFocus === 'active-node' && document.activeElement === document.body)
      restoreFocusIfNeeded()
  }, 160)
}

function restoreFocusIfNeeded() {
  if (pendingFocus !== 'active-node')
    return
  pendingFocus = undefined
  clearTimeout(focusFallbackTimer)
  const activeId = evalState.value.activeStationId
  nextTick(() => {
    const el = viewportEl.value?.querySelector<HTMLButtonElement>(`[data-station-id="${CSS.escape(activeId)}"]`)
    el?.focus({ preventScroll: true })
  })
}

watch(() => props.program, () => {
  selectedId.value = undefined
  hoveredEdgeId.value = undefined
  userMovedCamera.value = false
  requestFit(false, false)
})

watch([() => props.currentKey, () => evalState.value.activeStationId], ([, activeId], [, prevId]) => {
  const station = layout.value.nodes.find(n => n.id === activeId)
  if (activeId !== prevId) {
    if (!selectedId.value || selectedId.value === prevId)
      selectedId.value = activeId
    if (station)
      liveStatus.value = ui.value.located(station.title)
    if (!userMovedCamera.value)
      requestFit(false, prevId !== undefined)
  }
  restoreFocusIfNeeded()
})

let resizeObserver: ResizeObserver | undefined
onMounted(() => {
  const el = viewportEl.value
  if (!el)
    return
  const update = () => {
    const w = el.clientWidth
    const h = el.clientHeight
    vpSize.value = { width: w, height: h }
    if (!directionOverridden.value && w > 0) {
      const preferred: HomeFlowDirection = w < 560 ? 'TB' : 'LR'
      if (direction.value !== preferred)
        direction.value = preferred
    }
    if (!userMovedCamera.value)
      fitCamera(false, false)
  }
  update()
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(update)
    resizeObserver.observe(el)
  }
})

onBeforeUnmount(() => {
  cancelAnimationFrame(fitFrame)
  clearTimeout(cameraTimer)
  clearTimeout(focusFallbackTimer)
  resizeObserver?.disconnect()
})

watch(direction, () => {
  userMovedCamera.value = false
  requestFit(false, true)
})

function toggleDirection() {
  directionOverridden.value = true
  direction.value = direction.value === 'LR' ? 'TB' : 'LR'
}

function zoomBy(factor: number) {
  const { width: vw, height: vh } = vpSize.value
  const oldZoom = zoom.value
  const nextZoom = clampZoom(oldZoom * factor, OVERVIEW_MIN_ZOOM)
  if (nextZoom === oldZoom)
    return
  userMovedCamera.value = true
  smoothCamera.value = false
  const cx = vw / 2
  const cy = vh / 2
  panX.value = cx - (cx - panX.value) * (nextZoom / oldZoom)
  panY.value = cy - (cy - panY.value) * (nextZoom / oldZoom)
  zoom.value = nextZoom
}

function handleFit() {
  userMovedCamera.value = false
  fitCamera(true, true)
}

function focusActiveStation() {
  selectedId.value = evalState.value.activeStationId
  userMovedCamera.value = false
  const node = layout.value.nodes.find(n => n.id === evalState.value.activeStationId)
  if (node) {
    pulseCameraEase()
    anchorNodeInView(node, clampZoom(Math.max(zoom.value, READ_FOCUS_ZOOM), OVERVIEW_MIN_ZOOM), false)
  }
}

// Pointer drag: mouse pans in 2D; touch pans when predominantly horizontal so vertical page scroll stays native.
let dragState: {
  pointerId: number
  pointerType: string
  startX: number
  startY: number
  origX: number
  origY: number
  mode: 'pending' | 'pan' | 'yield'
} | undefined
const dragging = ref(false)
let suppressClickUntil = 0

function onPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0)
    return
  dragState = {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    startX: event.clientX,
    startY: event.clientY,
    origX: panX.value,
    origY: panY.value,
    mode: 'pending',
  }
}

function onPointerMove(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId || dragState.mode === 'yield')
    return
  const dx = event.clientX - dragState.startX
  const dy = event.clientY - dragState.startY
  if (dragState.mode === 'pending') {
    if (Math.hypot(dx, dy) < 6)
      return
    if (dragState.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) * 1.15) {
      dragState.mode = 'yield'
      return
    }
    dragState.mode = 'pan'
    dragging.value = true
    smoothCamera.value = false
    userMovedCamera.value = true
    viewportEl.value?.setPointerCapture?.(event.pointerId)
  }
  panX.value = dragState.origX + dx
  panY.value = dragState.origY + dy
}

function onPointerUp(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId)
    return
  if (dragState.mode === 'pan') {
    suppressClickUntil = performance.now() + 80
    viewportEl.value?.releasePointerCapture?.(event.pointerId)
  }
  dragState = undefined
  dragging.value = false
}

function onWheel(event: WheelEvent) {
  if (!(event.ctrlKey || event.metaKey))
    return
  event.preventDefault()
  zoomBy(event.deltaY < 0 ? 1.14 : 1 / 1.14)
}

function selectStation(node: HomeFlowLayoutNode) {
  if (performance.now() < suppressClickUntil)
    return
  selectedId.value = node.id
}

function onStationDblClick(node: HomeFlowLayoutNode) {
  if (props.aiActive)
    return
  emit('playStage', node.jumpTarget)
}

function onStationKeydown(event: KeyboardEvent, index: number) {
  const nodes = layout.value.nodes
  if (!nodes.length)
    return
  let nextIndex = -1
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
    nextIndex = (index + 1) % nodes.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
    nextIndex = (index - 1 + nodes.length) % nodes.length
  else if (event.key === 'Home')
    nextIndex = 0
  else if (event.key === 'End')
    nextIndex = nodes.length - 1
  if (nextIndex < 0)
    return
  event.preventDefault()
  const target = nodes[nextIndex]
  selectedId.value = target.id
  pulseCameraEase()
  anchorNodeInView(target, zoom.value, false)
  viewportEl.value?.querySelector<HTMLButtonElement>(`[data-station-id="${CSS.escape(target.id)}"]`)?.focus({ preventScroll: true })
}

// Explicit runtime actions reset selection so skipped conditional jumps never leave a stale inspector.
function runJump(address: RuntimeAddress) {
  pendingFocus = 'active-node'
  selectedId.value = undefined
  userMovedCamera.value = false
  emit('jump', address)
  scheduleFocusFallback()
}

function runStep() {
  pendingFocus = 'active-node'
  selectedId.value = undefined
  userMovedCamera.value = false
  emit('step')
  scheduleFocusFallback()
}

function runChoose(choice: PlayerChoice) {
  pendingFocus = 'active-node'
  selectedId.value = undefined
  userMovedCamera.value = false
  emit('choose', choice)
  scheduleFocusFallback()
}

function runReplay() {
  pendingFocus = 'active-node'
  selectedId.value = undefined
  userMovedCamera.value = false
  emit('replay')
  scheduleFocusFallback()
}

function edgeStatus(edge: HomeFlowLayoutEdge) {
  if (evalState.value.chosenEdgeIds.has(edge.id))
    return 'chosen'
  if (evalState.value.lockedEdgeIds.has(edge.id))
    return 'locked'
  if (evalState.value.unknownEdgeIds.has(edge.id))
    return 'unknown'
  if (evalState.value.unlockedEdgeIds.has(edge.id))
    return 'unlocked'
  if (evalState.value.inferredLinearEdgeIds.has(edge.id))
    return 'inferred'
  return 'idle'
}

function edgeIsolated(edge: HomeFlowLayoutEdge) {
  if (hoveredEdgeId.value)
    return hoveredEdgeId.value === edge.id
  return false
}

function edgeDimmed(edge: HomeFlowLayoutEdge) {
  if (hoveredEdgeId.value)
    return hoveredEdgeId.value !== edge.id
  return false
}

function markerForEdge(edge: HomeFlowLayoutEdge) {
  const status = edgeStatus(edge)
  if (status === 'chosen' || status === 'unlocked')
    return `url(#${markerPrefix}-accent)`
  if (status === 'inferred')
    return `url(#${markerPrefix}-visited)`
  if (status === 'locked' || status === 'unknown')
    return `url(#${markerPrefix}-locked)`
  return `url(#${markerPrefix}-idle)`
}

function targetLabel(edge: HomeFlowLayoutEdge) {
  const target = layout.value.nodes.find(node => node.id === edge.to)
  return target ? target.title : edge.to
}

function parallelNumberForLiveChoice(choice: PlayerChoice): number | undefined {
  const match = inspectedEdges.value.find(edge => edge.choiceId === choice.id && edge.parallelCount > 1)
  return match ? match.parallelIndex + 1 : undefined
}

function stationKindLabel(node: HomeFlowLayoutNode) {
  if (node.isActivity)
    return ui.value.activity
  if (node.isEnding)
    return ui.value.ending
  if (node.isEntry)
    return ui.value.entry
  return node.anchorTag
}
</script>

<template>
  <div
    class="hf"
    :class="[`skin-${skin}`, { 'is-compact': isCompactZoom }]"
    :data-flow-skin="skin"
    :data-direction="direction"
  >
    <span class="hf-sr" role="status" aria-live="polite">{{ liveStatus }}</span>

    <header class="hf-bar">
      <div class="hf-stats h-hud">
        <span class="hf-stat-main">{{ visitedCount }} / {{ totalCount }}</span>
        <span class="hf-stat-sep" aria-hidden="true">·</span>
        <span class="hf-stat-ch">{{ ui.chapters(chapterCount) }}</span>
        <span v-if="aiActive" class="hf-ai-badge">{{ ui.aiReadonly }}</span>
      </div>

      <div class="hf-tools">
        <button
          type="button"
          class="hf-btn"
          :title="direction === 'LR' ? ui.vertical : ui.horizontal"
          :aria-label="direction === 'LR' ? ui.vertical : ui.horizontal"
          @click="toggleDirection"
        >
          <span :class="direction === 'LR' ? 'i-ri-expand-vertical-s-line' : 'i-ri-expand-horizontal-s-line'" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="hf-btn"
          :title="ui.zoomOut"
          :aria-label="ui.zoomOut"
          @click="zoomBy(1 / 1.18)"
        >
          <span class="i-ri-subtract-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="hf-btn"
          :title="ui.fit"
          :aria-label="ui.fit"
          @click="handleFit"
        >
          <span class="i-ri-fullscreen-line" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="hf-btn"
          :title="ui.zoomIn"
          :aria-label="ui.zoomIn"
          @click="zoomBy(1.18)"
        >
          <span class="i-ri-add-line" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div
      ref="viewportEl"
      class="hf-viewport"
      :class="{ 'is-dragging': dragging, 'is-easing': smoothCamera }"
      role="region"
      :aria-label="ui.canvasLabel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel="onWheel"
    >
      <div
        class="hf-plane"
        :style="{
          width: `${layout.width}px`,
          height: `${layout.height}px`,
          transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
        }"
      >
        <!-- Subtle chapter grouping frames -->
        <div
          v-for="ch in layout.chapterBounds"
          :key="ch.id"
          class="hf-chapter"
          :class="{ 'is-entry': ch.isEntry }"
          :style="{
            left: `${ch.x}px`,
            top: `${ch.y}px`,
            width: `${ch.width}px`,
            height: `${ch.height}px`,
          }"
          aria-hidden="true"
        >
          <span class="hf-chapter-label">{{ ch.title }}</span>
        </div>

        <svg
          class="hf-wires"
          :width="layout.width"
          :height="layout.height"
          :viewBox="`0 0 ${layout.width} ${layout.height}`"
          aria-hidden="true"
        >
          <defs>
            <marker :id="`${markerPrefix}-idle`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="mk-idle" />
            </marker>
            <marker :id="`${markerPrefix}-visited`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="mk-visited" />
            </marker>
            <marker :id="`${markerPrefix}-accent`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="mk-accent" />
            </marker>
            <marker :id="`${markerPrefix}-locked`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="mk-locked" />
            </marker>
          </defs>

          <g
            v-for="edge in layout.edges"
            :key="edge.id"
            :class="{ 'is-dimmed': edgeDimmed(edge), 'is-isolated': edgeIsolated(edge) }"
          >
            <path
              :d="edge.path"
              class="hf-edge-hit"
              vector-effect="non-scaling-stroke"
              @pointerenter="hoveredEdgeId = edge.id"
              @pointerleave="hoveredEdgeId = undefined"
            />
            <path
              :d="edge.path"
              class="hf-edge"
              vector-effect="non-scaling-stroke"
              :class="[
                `is-${edgeStatus(edge)}`,
                `kind-${edge.kind}`,
                {
                  'is-back': edge.isBackEdge,
                  'is-skip': edge.isSkipEdge,
                  'is-cross': edge.crossChapter,
                  'is-hot': edgeIsolated(edge),
                },
              ]"
              :marker-end="markerForEdge(edge)"
            />
            <g
              v-if="edge.when || edge.isBackEdge || edge.parallelCount > 1"
              :transform="`translate(${edge.labelX}, ${edge.labelY})`"
              class="hf-edge-badge"
              :class="`is-${edgeStatus(edge)}`"
            >
              <circle r="9" class="hf-badge-bg" />
              <text
                v-if="edge.parallelCount > 1 && !edge.when"
                class="hf-badge-num"
                text-anchor="middle"
                dominant-baseline="central"
              >{{ edge.parallelIndex + 1 }}</text>
              <path
                v-else-if="edgeStatus(edge) === 'locked'"
                d="M-3 0h6v4h-6zM-2 0v-1.8a2 2 0 0 1 4 0V0"
                fill="none"
                stroke="currentColor"
                stroke-width="1.35"
                stroke-linecap="round"
              />
              <text
                v-else-if="edgeStatus(edge) === 'unknown'"
                class="hf-badge-num"
                text-anchor="middle"
                dominant-baseline="central"
              >?</text>
              <path
                v-else-if="edgeStatus(edge) === 'unlocked'"
                d="M-3.2 0.2l2.1 2.2L3.4-2.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                v-else-if="edge.isBackEdge"
                d="M2.5-2.2A3.4 3.4 0 1 0 3.2 1.2M0.5-3.2l2.2 1-0.6 2.3"
                fill="none"
                stroke="currentColor"
                stroke-width="1.25"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </g>
          </g>
        </svg>

        <button
          v-for="(node, idx) in layout.nodes"
          :key="node.id"
          type="button"
          class="hf-node"
          :data-station-id="node.id"
          :class="{
            'is-active': node.id === evalState.activeStationId,
            'is-selected': node.id === inspectedId,
            'is-visited': evalState.visitedStationIds.has(node.id),
            'is-entry': node.isEntry,
            'is-ending': node.isEnding,
            'is-activity': node.isActivity,
          }"
          :style="{
            left: `${node.x}px`,
            top: `${node.y}px`,
            width: `${node.width}px`,
            height: `${node.height}px`,
          }"
          :aria-pressed="node.id === inspectedId"
          :aria-current="node.id === evalState.activeStationId ? 'location' : undefined"
          @click="selectStation(node)"
          @dblclick="onStationDblClick(node)"
          @keydown="onStationKeydown($event, idx)"
        >
          <span v-if="node.id === evalState.activeStationId" class="hf-beacon" aria-hidden="true" />
          <span class="hf-node-head">
            <span class="hf-glyph" aria-hidden="true">
              <span v-if="skin === 'tram'" class="hf-stop-no">{{ String(node.stopNumber).padStart(2, '0') }}</span>
              <span v-else-if="node.isActivity" class="i-ri-flashlight-line" />
              <span v-else-if="node.isEnding" class="i-ri-flag-2-line" />
              <span v-else-if="node.isEntry" class="i-ri-record-circle-line" />
              <span v-else class="i-ri-map-pin-2-line" />
            </span>
            <span class="hf-node-title">{{ node.title }}</span>
          </span>
          <span class="hf-node-meta">
            <span class="hf-node-tag">{{ stationKindLabel(node) }}</span>
            <span v-if="evalState.visitedStationIds.has(node.id) && node.id !== evalState.activeStationId" class="hf-node-check" aria-hidden="true">✓</span>
          </span>
        </button>
      </div>

      <div class="hf-legend" aria-hidden="true">
        <span class="lg-item"><i class="lg-dot is-active" />{{ ui.legendCurrent }}</span>
        <span class="lg-item"><i class="lg-dot is-visited" />{{ ui.legendVisited }}</span>
        <span class="lg-item"><i class="lg-line is-locked" />{{ ui.legendLocked }}</span>
      </div>
    </div>

    <footer v-if="inspectedStation" class="hf-inspector" :aria-label="ui.inspectorLabel">
      <div class="hf-ins-head">
        <div class="hf-ins-id">
          <span class="hf-ins-title">{{ inspectedStation.title }}</span>
          <code class="hf-ins-tag">{{ inspectedStation.anchorTag }}</code>
          <span v-if="inspectedStation.isEnding" class="hf-pill is-end">{{ ui.ending }}</span>
          <span v-else-if="inspectedStation.isActivity" class="hf-pill is-act">{{ ui.activity }}</span>
          <span v-if="sourceShort" class="hf-ins-file">{{ sourceShort }}</span>
        </div>

        <div class="hf-ins-actions">
          <template v-if="aiActive">
            <button type="button" class="hf-act is-primary" @click="emit('playStage')">
              {{ ui.backToStage }} →
            </button>
          </template>
          <template v-else-if="!isInspectingActive">
            <button type="button" class="hf-act" @click="focusActiveStation">
              {{ ui.backToCurrent }}
            </button>
            <button type="button" class="hf-act" @click="runJump(inspectedStation.jumpTarget)">
              {{ ui.jumpHere }}
            </button>
            <button type="button" class="hf-act is-primary" @click="emit('playStage', inspectedStation.jumpTarget)">
              {{ ui.playHere }} →
            </button>
          </template>
          <template v-else>
            <button v-if="ended" type="button" class="hf-act" @click="runReplay">
              {{ t.script.replay }}
            </button>
            <button v-else-if="hasActivity" type="button" class="hf-act is-primary" @click="emit('playStage')">
              {{ ui.completeActivity }} →
            </button>
            <button v-else-if="canStep" type="button" class="hf-act" @click="runStep">
              {{ t.script.stepNext }} →
            </button>
            <button v-if="!hasActivity" type="button" class="hf-act is-primary" @click="emit('playStage')">
              {{ ui.backToStage }} →
            </button>
          </template>
        </div>
      </div>

      <p v-if="inspectedBeat" class="hf-ins-snippet" :class="{ 'is-muted': inspectedBeat.conditionalNote }">
        <span v-if="inspectedBeat.speaker" class="hf-ins-speaker">@{{ inspectedBeat.speaker }}</span>
        {{ inspectedBeat.text }}
      </p>

      <div v-if="canChooseLive" class="hf-ins-edges">
        <button
          v-for="choice in liveChoices"
          :key="choice.id"
          type="button"
          class="hf-edge-chip is-live"
          :class="{ 'is-locked': choice.locked }"
          :disabled="choice.locked"
          @pointerenter="hoveredEdgeId = inspectedEdges.find(e => e.choiceId === choice.id)?.id"
          @pointerleave="hoveredEdgeId = undefined"
          @focus="hoveredEdgeId = inspectedEdges.find(e => e.choiceId === choice.id)?.id"
          @blur="hoveredEdgeId = undefined"
          @click="runChoose(choice)"
        >
          <span v-if="parallelNumberForLiveChoice(choice)" class="hf-chip-no">{{ parallelNumberForLiveChoice(choice) }}</span>
          <span class="hf-chip-label">{{ choice.label }}</span>
          <span v-if="!choice.open" class="hf-chip-to">→ {{ choice.target }}</span>
          <span v-if="choice.when" class="hf-chip-cond" :class="{ 'is-ok': !choice.locked }">
            {{ choice.locked ? '🔒' : '✓' }} {{ choice.when }}
          </span>
          <span v-for="fx in choice.effects" :key="fx" class="hf-chip-fx">{{ fx }}</span>
        </button>
      </div>
      <div v-else-if="inspectedEdges.length || inspectedStation.openChoices.length" class="hf-ins-edges">
        <span
          v-for="edge in inspectedEdges"
          :key="edge.id"
          class="hf-edge-chip"
          :class="`is-${edgeStatus(edge)}`"
          @pointerenter="hoveredEdgeId = edge.id"
          @pointerleave="hoveredEdgeId = undefined"
        >
          <span v-if="edge.parallelCount > 1" class="hf-chip-no">{{ edge.parallelIndex + 1 }}</span>
          <span class="hf-chip-label">{{ edge.label || (edge.kind === 'bypass' ? ui.bypass : ui.next) }}</span>
          <span class="hf-chip-to">→ {{ targetLabel(edge) }}</span>
          <span v-if="edge.when" class="hf-chip-cond" :class="{ 'is-ok': evalState.unlockedEdgeIds.has(edge.id) }">
            {{ evalState.lockedEdgeIds.has(edge.id) ? '🔒' : evalState.unknownEdgeIds.has(edge.id) ? '?' : '✓' }} {{ edge.when }}
          </span>
          <span v-for="fx in edge.effects" :key="fx" class="hf-chip-fx">{{ fx }}</span>
        </span>
        <span
          v-for="open in inspectedStation.openChoices"
          :key="open.id"
          class="hf-edge-chip is-open"
        >
          <span class="hf-chip-label">{{ open.label }}</span>
          <span class="hf-chip-to">{{ ui.openChoice }}</span>
        </span>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.hf {
  /* High-contrast defaults on dark .h-ink surface (works in both light & dark page modes). */
  --flow-accent: #ffb13b;
  --flow-accent-text: #ffd080;
  --flow-secondary: #5de8d8;
  --flow-bg-dot: rgba(219, 229, 248, 0.08);
  --flow-node-bg: rgba(20, 28, 25, 0.94);
  --flow-node-line: rgba(186, 204, 236, 0.34);
  --flow-node-radius: 10px;
  --flow-edge-idle: rgba(190, 206, 236, 0.5);
  --flow-edge-visited: rgba(219, 229, 248, 0.84);
  --flow-edge-locked: rgba(190, 206, 236, 0.58);
  --flow-focus: #7cc4ff;

  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  color: var(--h-mist);
  font-family: var(--h-system);
}

.hf-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* Six-skin signatures (one shared component, distinctive geometry & motif per world). */
.hf.skin-tram {
  --flow-accent: #ffb13b;
  --flow-accent-text: #ffd080;
  --flow-secondary: #48d5a8;
  --flow-node-bg: rgba(17, 25, 22, 0.95);
  --flow-node-radius: 10px;
}

.hf.skin-scifi {
  --flow-accent: #ff7a45;
  --flow-accent-text: #ff9d73;
  --flow-secondary: #7cc4ff;
  --flow-bg-dot: rgba(255, 122, 69, 0.11);
  --flow-node-bg: rgba(14, 16, 18, 0.96);
  --flow-node-radius: 2px;
}

.hf.skin-romance {
  --flow-accent: #f595ac;
  --flow-accent-text: #ffc2d0;
  --flow-secondary: #a8d8ff;
  --flow-bg-dot: rgba(245, 149, 172, 0.09);
  --flow-node-bg: rgba(48, 39, 56, 0.95);
  --flow-node-radius: 13px;
}

.hf.skin-fantasy {
  --flow-accent: #ea8863;
  --flow-accent-text: #f7b89c;
  --flow-secondary: #e7c980;
  --flow-bg-dot: rgba(231, 201, 128, 0.09);
  --flow-node-bg: rgba(41, 31, 23, 0.96);
  --flow-node-radius: 3px;
}

.hf.skin-book {
  --flow-accent: #f4b761;
  --flow-accent-text: #ffd799;
  --flow-secondary: #8fd1c0;
  --flow-bg-dot: rgba(244, 183, 97, 0.09);
  --flow-node-bg: rgba(57, 45, 34, 0.95);
  --flow-node-radius: 12px;
}

.hf.skin-life {
  --flow-accent: #dfa554;
  --flow-accent-text: #f5cc8b;
  --flow-secondary: #8ec1af;
  --flow-bg-dot: rgba(142, 193, 175, 0.1);
  --flow-node-bg: rgba(31, 38, 35, 0.95);
  --flow-node-radius: 4px;
}

.hf :is(button):focus-visible {
  outline: 2px solid var(--flow-focus);
  outline-offset: 2px;
}

/* Header bar */
.hf-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 38px;
  padding: 4px 12px;
  border-bottom: 1px solid rgba(163, 182, 220, 0.16);
}

.hf-stats {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11px;
  color: var(--h-mist-2);
}

.hf-stat-main {
  color: var(--h-mist);
  font-weight: 700;
}

.hf-stat-sep {
  opacity: 0.5;
}

.hf-stat-ch {
  white-space: nowrap;
}

.hf-ai-badge {
  margin-left: 4px;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--flow-secondary) 55%, transparent);
  border-radius: 999px;
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--flow-secondary);
  white-space: nowrap;
}

.hf-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.hf-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid rgba(163, 182, 220, 0.24);
  border-radius: 6px;
  color: var(--h-mist);
  font-size: 14px;
  background: rgba(163, 182, 220, 0.06);
  cursor: pointer;
  transition:
    border-color 0.16s,
    background-color 0.16s,
    color 0.16s;
}

.hf-btn:hover {
  border-color: var(--flow-accent);
  color: var(--flow-accent-text);
  background: rgba(255, 255, 255, 0.07);
}

/* Interactive viewport */
.hf-viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  touch-action: pan-y;
  cursor: grab;
  background-image: radial-gradient(circle, var(--flow-bg-dot) 1px, transparent 1.2px);
  background-size: 18px 18px;
}

.skin-scifi .hf-viewport {
  background-image:
    linear-gradient(to right, rgba(255, 122, 69, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 122, 69, 0.06) 1px, transparent 1px);
  background-size: 24px 24px;
}

.skin-fantasy .hf-viewport {
  background-image:
    linear-gradient(to right, rgba(231, 201, 128, 0.05) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(231, 201, 128, 0.05) 1px, transparent 1px);
  background-size: 28px 28px;
}

.skin-life .hf-viewport {
  background-image: repeating-linear-gradient(to right, rgba(142, 193, 175, 0.12) 0 1px, transparent 1px 28px);
  background-size: 100% 10px;
  background-repeat: repeat-x;
  background-position: top;
}

.hf-viewport.is-dragging {
  cursor: grabbing;
  user-select: none;
}

.hf-plane {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}

.hf-viewport.is-easing .hf-plane {
  transition: transform 240ms cubic-bezier(0.2, 0.7, 0.2, 1);
}

/* Chapter grouping frames */
.hf-chapter {
  position: absolute;
  border: 1px dashed rgba(186, 204, 236, 0.18);
  border-radius: calc(var(--flow-node-radius) + 4px);
  background: rgba(255, 255, 255, 0.015);
  pointer-events: none;
}

.hf-chapter.is-entry {
  border-color: color-mix(in srgb, var(--flow-accent) 24%, transparent);
}

.hf-chapter-label {
  position: absolute;
  top: 4px;
  left: 8px;
  font-family: var(--h-mono);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--h-mist-2);
  opacity: 0.85;
}

.hf.is-compact .hf-chapter-label {
  opacity: 0;
}

.hf-wires {
  position: absolute;
  top: 0;
  left: 0;
  overflow: visible;
  pointer-events: none;
}

.hf-wires > g {
  transition: opacity 0.16s ease;
}

.hf-wires > g.is-dimmed {
  opacity: 0.18;
}

.mk-idle {
  fill: var(--flow-edge-idle);
}

.mk-visited {
  fill: var(--flow-edge-visited);
}

.mk-accent {
  fill: var(--flow-accent);
}

.mk-locked {
  fill: var(--flow-edge-locked);
}

.hf-edge-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 14;
  pointer-events: stroke;
  cursor: pointer;
}

.hf-edge {
  fill: none;
  stroke: var(--flow-edge-idle);
  stroke-width: 1.5;
  pointer-events: none;
  transition:
    stroke 0.22s ease,
    stroke-width 0.18s ease,
    opacity 0.18s ease;
}

.hf-edge.is-inferred {
  stroke: var(--flow-edge-visited);
  stroke-width: 1.75;
}

.hf-edge.is-chosen {
  stroke: var(--flow-accent);
  stroke-width: 2.4;
}

.hf-edge.is-unlocked {
  stroke: var(--flow-secondary);
  stroke-width: 2;
}

.hf-edge.is-locked,
.hf-edge.is-unknown {
  stroke: var(--flow-edge-locked);
  stroke-dasharray: 5 4;
}

.hf-edge.is-cross:not(.is-locked):not(.is-unknown) {
  stroke-dasharray: 8 2.5;
}

.hf-edge.kind-bypass {
  stroke-dasharray: 3 4;
}

.hf-edge.is-hot {
  stroke-width: 2.8;
  stroke: var(--flow-accent-text);
}

.hf-edge-badge {
  pointer-events: none;
  color: var(--h-mist);
}

.hf-edge-badge.is-unlocked {
  color: var(--flow-secondary);
}

.hf-edge-badge.is-chosen {
  color: var(--flow-accent-text);
}

.hf-badge-bg {
  fill: var(--h-ink);
  stroke: currentColor;
  stroke-width: 1.1;
}

.hf-badge-num {
  font-family: var(--h-mono);
  font-size: 9.5px;
  font-weight: 700;
  fill: currentColor;
}

/* Station nodes */
.hf-node {
  position: absolute;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 6px 10px;
  border: 1px solid var(--flow-node-line);
  border-radius: var(--flow-node-radius);
  text-align: left;
  color: var(--h-mist);
  background: var(--flow-node-bg);
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.16s ease,
    background-color 0.18s ease;
}

.hf-node:hover {
  border-color: var(--h-mist);
  transform: translateY(-1px);
}

.hf-node.is-visited {
  border-color: rgba(219, 229, 248, 0.62);
}

.hf-node.is-selected {
  border-color: var(--flow-focus);
  box-shadow: 0 0 0 1px var(--flow-focus);
}

.hf-node.is-active {
  border-color: var(--flow-accent);
  border-width: 1.5px;
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--flow-accent) 45%, transparent),
    0 8px 20px -12px rgba(0, 0, 0, 0.9);
}

.skin-fantasy .hf-node.is-ending {
  border-style: double;
  border-width: 3px;
}

.skin-romance .hf-node.is-active .hf-beacon {
  display: none;
}

.skin-romance .hf-node.is-active::after {
  content: '';
  position: absolute;
  top: -1px;
  right: 11px;
  width: 8px;
  height: 12px;
  border-radius: 0 0 2px 2px;
  background: var(--flow-accent);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4);
}

.hf-node.is-activity {
  border-style: dashed;
}

.hf-beacon {
  position: absolute;
  top: -4px;
  right: -4px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--flow-accent);
  box-shadow: 0 0 0 2px var(--h-ink);
}

.skin-scifi .hf-beacon {
  border-radius: 1px;
}

.skin-fantasy .hf-beacon {
  border-radius: 1px;
  transform: rotate(45deg);
}

@media (prefers-reduced-motion: no-preference) {
  .skin-scifi .hf-beacon {
    animation: radar-ping 1.8s ease-out infinite;
  }
}

@keyframes radar-ping {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--flow-accent) 70%, transparent);
  }
  70% {
    box-shadow: 0 0 0 7px transparent;
  }
  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}

.hf-node-head {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.hf-glyph {
  flex: none;
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: var(--h-mist-2);
}

.hf-stop-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 15px;
  padding: 0 3px;
  border-radius: 3px;
  font-family: var(--h-mono);
  font-size: 9px;
  font-weight: 700;
  color: var(--h-ink);
  background: var(--h-mist-2);
}

.hf-node.is-active .hf-stop-no {
  background: var(--flow-accent);
}

.hf-node.is-active .hf-glyph {
  color: var(--flow-accent-text);
}

.hf-node.is-activity .hf-glyph {
  color: var(--flow-secondary);
}

.hf-node-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--h-story);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--h-mist);
}

.skin-scifi .hf-node-title {
  font-family: var(--h-mono);
  font-size: 12px;
}

.hf.is-compact .hf-node-meta {
  display: none;
}

.hf.is-compact .hf-node-title {
  font-size: 14.5px;
}

.hf-node-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.hf-node-tag {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--h-mono);
  font-size: 10px;
  line-height: 1.2;
  color: var(--h-mist-2);
}

.hf-node-check {
  flex: none;
  font-size: 10px;
  font-weight: 700;
  color: var(--flow-secondary);
}

/* Subtle bottom-left legend */
.hf-legend {
  position: absolute;
  left: 10px;
  bottom: 8px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--h-ink) 88%, transparent);
  border: 1px solid rgba(163, 182, 220, 0.16);
  font-size: 10px;
  color: var(--h-mist-2);
  pointer-events: none;
}

.lg-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.lg-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.lg-dot.is-active {
  background: var(--flow-accent);
}

.lg-dot.is-visited {
  border: 1.5px solid var(--flow-edge-visited);
}

.lg-line.is-locked {
  width: 12px;
  border-top: 1.5px dashed var(--flow-edge-locked);
}

/* Docked Inspector (non-clipping vertical layout) */
.hf-inspector {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 12px 10px;
  border-top: 1px solid rgba(163, 182, 220, 0.18);
  background: color-mix(in srgb, var(--h-ink) 92%, #000 8%);
  max-height: 176px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.hf-ins-head {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
}

.hf-ins-id {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 6px;
  min-width: 0;
}

.hf-ins-title {
  font-family: var(--h-story);
  font-size: 14px;
  font-weight: 700;
  color: var(--h-mist);
}

.hf-ins-tag,
.hf-ins-file {
  font-family: var(--h-mono);
  font-size: 10.5px;
  color: var(--h-mist-2);
}

.hf-pill {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 600;
  border: 1px solid rgba(163, 182, 220, 0.34);
  color: var(--h-mist);
}

.hf-pill.is-end {
  border-color: color-mix(in srgb, var(--flow-accent) 60%, transparent);
  color: var(--flow-accent-text);
}

.hf-pill.is-act {
  border-color: color-mix(in srgb, var(--flow-secondary) 60%, transparent);
  color: var(--flow-secondary);
}

.hf-ins-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.hf-act {
  padding: 3px 9px;
  min-height: 26px;
  border: 1px solid rgba(163, 182, 220, 0.28);
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--h-mist);
  background: rgba(163, 182, 220, 0.08);
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color 0.16s,
    background-color 0.16s;
}

.hf-act:hover {
  border-color: var(--flow-accent);
  color: var(--flow-accent-text);
}

.hf-act.is-primary {
  border-color: color-mix(in srgb, var(--flow-accent) 65%, transparent);
  color: var(--flow-accent-text);
  background: color-mix(in srgb, var(--flow-accent) 14%, transparent);
}

.hf-act.is-primary:hover {
  background: color-mix(in srgb, var(--flow-accent) 24%, transparent);
}

.hf-ins-snippet {
  flex: none;
  margin: 0;
  font-family: var(--h-story);
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--h-mist-2);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.hf-ins-snippet.is-muted {
  font-family: var(--h-system);
  font-size: 11.5px;
  font-style: italic;
}

.hf-ins-speaker {
  margin-right: 6px;
  font-family: var(--h-mono);
  font-size: 11px;
  color: var(--flow-accent-text);
}

.hf-ins-edges {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.hf-edge-chip {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 5px;
  padding: 2px 8px;
  border: 1px solid rgba(163, 182, 220, 0.24);
  border-radius: 6px;
  font-size: 11px;
  color: var(--h-mist);
  background: rgba(163, 182, 220, 0.06);
}

.hf-chip-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 14px;
  height: 14px;
  border-radius: 999px;
  font-family: var(--h-mono);
  font-size: 9px;
  font-weight: 700;
  color: var(--h-ink);
  background: var(--h-mist-2);
}

.hf-edge-chip.is-live {
  cursor: pointer;
  border-color: color-mix(in srgb, var(--flow-accent) 52%, transparent);
  background: color-mix(in srgb, var(--flow-accent) 11%, transparent);
}

.hf-edge-chip.is-live:hover:not(:disabled),
.hf-edge-chip.is-live:focus-visible {
  border-color: var(--flow-accent);
  background: color-mix(in srgb, var(--flow-accent) 22%, transparent);
}

.hf-edge-chip.is-locked,
.hf-edge-chip.is-unknown,
.hf-edge-chip:disabled {
  border-style: dashed;
  color: var(--h-mist-2);
  cursor: default;
  opacity: 0.82;
}

.hf-edge-chip.is-chosen {
  border-color: color-mix(in srgb, var(--flow-accent) 68%, transparent);
}

.hf-chip-to {
  font-family: var(--h-mono);
  font-size: 10px;
  color: var(--h-mist-2);
}

.hf-chip-cond {
  font-family: var(--h-mono);
  font-size: 10px;
  color: var(--h-mist-2);
}

.hf-chip-cond.is-ok {
  color: var(--flow-secondary);
}

.hf-chip-fx {
  padding: 0 4px;
  border-radius: 3px;
  font-family: var(--h-mono);
  font-size: 10px;
  color: var(--flow-accent-text);
  background: rgba(255, 255, 255, 0.06);
}

@media (prefers-reduced-motion: reduce) {
  .hf-node,
  .hf-edge,
  .hf-btn,
  .hf-act,
  .hf-wires > g,
  .hf-viewport.is-easing .hf-plane {
    transition: none;
  }
}
</style>
