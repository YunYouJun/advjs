<script lang="ts" setup>
import type { Edge, Node } from '@vue-flow/core'
import { createRuntimeRouteGraph, visibleRuntimeRouteGraph } from '@advjs/core'
import { Background } from '@vue-flow/background'
import { Panel, useVueFlow, VueFlow } from '@vue-flow/core'
import { computed, h, nextTick, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdvContext } from '../../composables/useAdvContext'
import { useAdvExtras } from '../../composables/useAdvExtras'
import { useAdvMotionPreference } from '../../composables/useAdvMotionPreference'
import { useExtrasI18n } from '../../composables/useExtrasI18n'
import { useFlowLayout } from '../../composables/useFlowLayout'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'

const props = defineProps<{ targets?: ReadonlyMap<string, string> }>()
const emit = defineEmits<{ rewind: [id: string] }>()
const { $adv } = useAdvContext()
const { t: translate } = useI18n()
const { t } = useExtrasI18n()
const motion = useAdvMotionPreference()
// The title page shows lifetime unlocks. In-game history only shows this route.
const extras = props.targets ? undefined : useAdvExtras()
const route = computed(() => {
  if (extras)
    return extras.route.value
  const program = $adv.store.program
  return program && createRuntimeRouteGraph(program)
})
const visibleRoute = computed(() => extras
  ? extras.visibleRoute.value
  : route.value && visibleRuntimeRouteGraph(route.value, new Set($adv.store.state.visited)))

function label(id: string, text: string) {
  const target = props.targets?.get(id)
  if (!target)
    return text
  return () => h('button', {
    'type': 'button',
    'class': 'adv-route-rewind nodrag',
    'data-route-address': id,
    'aria-label': `${translate('settings.history.rewind')} ${text}`,
    onClick(event: MouseEvent) {
      event.stopPropagation()
      emit('rewind', target)
    },
  }, [h('span', { 'class': 'i-ri-arrow-go-back-line', 'aria-hidden': true }), text])
}
const nodes = shallowRef<Node[]>([])
const edges = shallowRef<Edge[]>([])
const direction = shallowRef<'LR' | 'TB'>('LR')

const { layout } = useFlowLayout()

const { dimensions, fitView, setViewport } = useVueFlow()

// Only reached chapters and anchors are revealed; unvisited routes stay hidden.
watch(visibleRoute, (graph) => {
  nodes.value = (graph?.nodes ?? []).map(node => ({
    id: node.id,
    position: { x: 0, y: 0 },
    class: node.entry ? 'adv-route-node is-entry' : 'adv-route-node',
    data: { label: label(node.id, node.entry && node.title !== node.chapterTitle ? `${node.chapterTitle} · ${node.title}` : node.title) },
  }))
  edges.value = (graph?.edges ?? []).map(edge => ({ id: edge.id, source: edge.source, target: edge.target }))
}, { immediate: true })

async function layoutGraph(next: 'LR' | 'TB' = direction.value) {
  direction.value = next
  const placed = layout(nodes.value, edges.value, next)
  nodes.value = placed
  await nextTick()
  const first = placed[0]
  if (!first)
    return
  const { width, height } = dimensions.value
  const horizontal = next === 'LR'
  const axis = horizontal ? 'x' : 'y'
  const available = horizontal ? width : height
  // Fit short routes. Keep long routes readable and start at the first reached node.
  if (placed.every(node => node.position[axis] < available - 192)) {
    await fitView({ maxZoom: 1 })
    return
  }
  await setViewport({
    x: (horizontal ? 32 : Math.max(24, width / 2 - 75)) - first.position.x,
    y: (horizontal ? Math.max(24, height / 2 - 25) : 32) - first.position.y,
    zoom: 1,
  })
}
</script>

<template>
  <div class="layout-flow size-full overflow-hidden" :data-motion="motion">
    <VueFlow :nodes="nodes" :edges="edges" :nodes-connectable="false" @nodes-initialized="layoutGraph()">
      <Background />

      <Panel class="route-summary" position="bottom-left">
        <span v-if="route?.nodes.length">{{ t('route.visited', { count: visibleRoute?.nodes.length ?? 0, total: route.nodes.length }) }}</span>
        <span v-if="route && !visibleRoute?.nodes.length">{{ t('route.empty') }}</span>
      </Panel>

      <Panel class="process-panel" position="bottom-right">
        <div class="layout-panel">
          <button
            type="button"
            :title="t('route.horizontal')"
            :aria-label="t('route.horizontal')"
            :aria-pressed="direction === 'LR'"
            @click="layoutGraph('LR')"
          >
            <div class="i-ri-expand-horizontal-s-line" aria-hidden="true" />
          </button>

          <button
            type="button"
            :title="t('route.vertical')"
            :aria-label="t('route.vertical')"
            :aria-pressed="direction === 'TB'"
            @click="layoutGraph('TB')"
          >
            <div class="i-ri-expand-vertical-s-line" aria-hidden="true" />
          </button>
        </div>
      </Panel>
    </VueFlow>
  </div>
</template>

<style scoped>
.layout-flow :deep(.adv-route-rewind) {
  width: 100%;
  min-height: calc(44px / var(--adv-screen-scale, 1));
  color: var(--adv-c-primary);
  font: inherit;
  font-size: calc(14px / var(--adv-screen-scale, 1));
  cursor: pointer;
}

.layout-flow :deep(.adv-route-rewind:is(:hover, :focus-visible)) {
  outline: 2px solid var(--adv-c-focus, var(--adv-c-primary));
  outline-offset: 2px;
}

.layout-flow :deep(.adv-route-rewind span) {
  display: inline-block;
  margin-inline-end: 0.4em;
}

.route-summary {
  border: 1px solid var(--adv-border-color, color-mix(in srgb, var(--adv-c-text, #f3eee4) 16%, transparent));
  border-radius: var(--adv-control-radius, 4px);
  background-color: color-mix(in srgb, var(--adv-c-bg-alt, #161618) 92%, transparent);
  padding: 8px 12px;
  color: var(--adv-c-text, #f3eee4);
  font-family: var(--adv-font-family, inherit);
  font-size: 12px;
}

.layout-flow :deep(.adv-route-node.vue-flow__node-default) {
  border-color: var(--adv-border-strong, color-mix(in srgb, var(--adv-c-text, #f3eee4) 22%, transparent));
  border-radius: var(--adv-control-radius, 4px);
  background-color: var(--adv-c-bg-alt, #161618);
  color: var(--adv-c-text, #f3eee4);
  font-family: var(--adv-font-family, inherit);
}

.layout-flow :deep(.adv-route-node.is-entry.vue-flow__node-default) {
  border-color: var(--adv-c-primary, #75ddeb);
  font-weight: 600;
}

.layout-flow :deep(.vue-flow__edge-path) {
  stroke: var(--adv-c-text-2, #595959);
  stroke-width: 1.5;
}

.layout-flow :deep(.vue-flow__edge.selected .vue-flow__edge-path),
.layout-flow :deep(.vue-flow__edge:focus-visible .vue-flow__edge-path) {
  stroke: var(--adv-c-primary, #0078e7);
  stroke-width: 2.25;
}

.layout-flow :deep(.vue-flow__arrowhead polyline) {
  stroke: var(--adv-c-text-2, #595959);
  fill: var(--adv-c-text-2, #595959);
}

.layout-flow {
  background-color: var(--adv-theme-route-background, var(--adv-c-bg-alt, #1a192b));
  height: 100%;
  width: 100%;
}

.process-panel,
.layout-panel {
  display: flex;
  gap: 6px;
}

.process-panel {
  border: 1px solid var(--adv-border-color, color-mix(in srgb, var(--adv-c-text, #f3eee4) 16%, transparent));
  background-color: color-mix(in srgb, var(--adv-c-bg-alt, #161618) 92%, transparent);
  padding: 6px;
  border-radius: var(--adv-control-radius, 4px);
  display: flex;
  flex-direction: column;
}

.process-panel button {
  border: 1px solid var(--adv-border-color, color-mix(in srgb, var(--adv-c-text, #f3eee4) 18%, transparent));
  cursor: pointer;
  background-color: transparent;
  border-radius: var(--adv-control-radius, 4px);
  color: var(--adv-c-text, #f3eee4);
  font-size: 16px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--adv-motion-duration, 120ms) ease,
    border-color var(--adv-motion-duration, 120ms) ease,
    color var(--adv-motion-duration, 120ms) ease;
}

.process-panel button:hover {
  border-color: var(--adv-border-strong, color-mix(in srgb, var(--adv-c-text, #f3eee4) 36%, transparent));
  background-color: var(--adv-surface-hover, color-mix(in srgb, var(--adv-c-text, #f3eee4) 10%, transparent));
}

.process-panel button[aria-pressed='true'] {
  border-color: var(--adv-c-primary, #75ddeb);
  background-color: color-mix(in srgb, var(--adv-c-primary, #75ddeb) 16%, transparent);
  color: var(--adv-c-primary, #75ddeb);
}

.process-panel button:focus-visible {
  outline: 2px solid var(--adv-c-focus, var(--adv-c-primary, #75ddeb));
  outline-offset: 2px;
}

.layout-flow[data-motion='reduced'] .process-panel button {
  transition-duration: 80ms;
}

.layout-flow[data-motion='none'] .process-panel button {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .process-panel button {
    transition: none;
  }
}
</style>
