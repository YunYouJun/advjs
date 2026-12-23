<script setup lang="ts">
import type { RuntimeNode, RuntimeTimelineEntry } from '@advjs/types'
import { computed, defineAsyncComponent, nextTick, onMounted, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdvContext } from '../../composables'
import { useAppStore, useSettingsStore } from '../../stores'

interface HistoryEntry {
  address: string
  stop?: RuntimeTimelineEntry
  character: string
  text: string
  kind: RuntimeNode['kind']
}

const AdvFlowChart = defineAsyncComponent(() => import('../features/AdvFlowChart.vue'))
const { $adv } = useAdvContext()
const app = useAppStore()
const showMap = ref(false)
const failed = ref(false)
const { t } = useI18n()
const settings = useSettingsStore()
const containerRef = useTemplateRef<HTMLDivElement>('containerRef')

const fontSizeClass = computed(() => `text-${settings.storage.text.curFontSize}`)

function resolveVisitedNode(address: string): RuntimeNode | undefined {
  const separator = address.indexOf('#')
  if (separator < 1)
    return undefined
  const chapterId = address.slice(0, separator)
  const nodeId = address.slice(separator + 1)
  return $adv.store.program?.chapters[chapterId]?.nodes[nodeId]
}

const timeline = computed(() => {
  // The host installs a fresh state ref for each command.
  void $adv.runtime?.state.value
  return $adv.runtime?.timeline() ?? []
})

const targets = computed(() => {
  const map = new Map<string, string>()
  for (const stop of timeline.value) {
    if (!stop.canRewind)
      continue
    for (const route of stop.routes)
      map.set(route, stop.id)
    map.set(`${stop.cursor.chapterId}#${stop.cursor.nodeId}`, stop.id)
  }
  return map
})

function entry(address: string, stop?: RuntimeTimelineEntry): HistoryEntry[] {
  const node = resolveVisitedNode(address)
  if (!node)
    return []
  const character = typeof node.data?.character === 'string' ? node.data.character : ''
  if (stop && (stop.status === 'waiting-choice' || stop.status === 'waiting-activity')) {
    const chapter = $adv.store.program?.chapters[stop.cursor.chapterId]
    const key = stop.status === 'waiting-choice' ? 'settings.history.choice' : 'settings.history.activity'
    return [{ address, stop, character: chapter?.title ?? stop.cursor.chapterId, text: t(key), kind: node.kind }]
  }
  if (!['dialog', 'text', 'narration'].includes(node.kind) || typeof node.data?.text !== 'string' || !node.data.text)
    return []
  return [{ address, stop, character, text: node.data.text, kind: node.kind }]
}

const history = computed(() => {
  const { cursor, visited, status } = $adv.store.state
  const current = cursor && `${cursor.chapterId}#${cursor.nodeId}`
  const recorded = timeline.value.flatMap(stop => entry(`${stop.cursor.chapterId}#${stop.cursor.nodeId}`, stop))
  const covered = new Set(recorded.map(item => item.address))
  // Read-only lines from before the oldest retained checkpoint (e.g. legacy saves).
  const earlier = visited.flatMap(address => covered.has(address) || address === current ? [] : entry(address))
  const present = current && visited.includes(current) && status === 'playing' ? entry(current) : []
  return [...earlier, ...recorded, ...present]
})

function rewind(id: string) {
  try {
    $adv.runtime.rewind(id)
    app.showHistory = false
  }
  catch {
    failed.value = true
  }
}

onMounted(async () => {
  await nextTick()
  const el = containerRef.value
  if (!el)
    return
  if (typeof el.scrollTo === 'function')
    el.scrollTo({ top: el.scrollHeight, behavior: 'auto' })
  else
    el.scrollTop = el.scrollHeight
})
</script>

<template>
  <div class="adv-history-layout">
    <div v-if="timeline.length" class="adv-history-controls">
      <button type="button" :aria-pressed="!showMap" @click="showMap = false">
        {{ t('settings.history.timeline') }}
      </button>
      <button type="button" :aria-pressed="showMap" @click="showMap = true">
        {{ t('menu.flow_chart') }}
      </button>
    </div>
    <p v-if="failed" role="alert">
      {{ t('settings.history.unavailable') }}
    </p>
    <AdvFlowChart v-if="showMap" :targets="targets" @rewind="rewind" />
    <div v-show="!showMap" ref="containerRef" class="adv-history-panel">
      <div v-if="history.length" class="adv-history-list adv-dialog-reading" :class="fontSizeClass">
        <component
          :is="item.stop?.canRewind ? 'button' : 'article'"
          v-for="item in history"
          :key="item.stop?.id ?? item.address"
          :type="item.stop?.canRewind ? 'button' : undefined"
          :data-history-address="item.address"
          class="adv-history-entry"
          :class="{ 'is-narration': !item.character }"
          @click.stop="item.stop?.canRewind && rewind(item.stop.id)"
        >
          <span v-if="item.character" class="adv-history-speaker">
            【{{ item.character }}】
          </span>
          <span class="adv-history-text">
            {{ item.character ? `「${item.text}」` : item.text }}
          </span>
          <span v-if="item.stop?.canRewind" class="adv-rewind">
            <span class="i-ri-arrow-go-back-line" aria-hidden="true" />
            {{ t('settings.history.rewind') }}
          </span>
        </component>
      </div>
      <div v-else class="adv-history-empty">
        <span class="adv-history-empty-icon i-ri-history-line" aria-hidden="true" />
        <p>{{ t('settings.history.empty') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.adv-history-layout {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 0;
}

.adv-history-controls {
  display: flex;
  justify-content: center;
  gap: 1em;
  font-size: calc(16px / var(--adv-screen-scale, 1));
}

.adv-history-controls button {
  min-height: 2.75em;
  padding-inline: 0.75em;
  border-bottom: 2px solid transparent;
}

.adv-history-controls button[aria-pressed='true'] {
  color: var(--adv-c-primary);
  border-color: currentColor;
}

.adv-history-layout button {
  cursor: pointer;
}

.adv-history-layout button:hover {
  background: var(--adv-surface-hover, color-mix(in srgb, currentColor 8%, transparent));
}

.adv-history-layout button:focus-visible {
  outline: 2px solid var(--adv-c-focus, var(--adv-c-primary));
  outline-offset: -2px;
}

.adv-history-layout > .layout-flow {
  min-height: 0;
  flex: 1;
}

.adv-rewind {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  grid-column: -2 / -1;
  grid-row: 1;
  color: var(--adv-c-primary);
  font-size: calc(14px / var(--adv-screen-scale, 1));
  font-style: normal;
  white-space: nowrap;
}

.adv-history-panel {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: calc(20px / var(--adv-screen-scale, 1)) clamp(24px, 4cqi, 48px);
}

.adv-history-list {
  box-sizing: border-box;
  width: 100%;
  max-width: 48em;
  margin: 0 auto;
  color: var(--adv-c-text);
  font-family: var(--adv-font-family, inherit);
}

.adv-history-entry {
  display: grid;
  width: 100%;
  font: inherit;
  grid-template-columns: minmax(6em, 10em) minmax(0, 1fr) auto;
  column-gap: 1.25em;
  row-gap: 0.35em;
  align-items: baseline;
  padding-block: 0.9em;
  border-bottom: 1px solid var(--adv-border-subtle, color-mix(in srgb, var(--adv-c-text) 10%, transparent));
}

.adv-history-entry:last-child {
  border-bottom: 0;
}

.adv-history-entry.is-narration {
  grid-template-columns: minmax(0, 1fr) auto;
}

.adv-history-speaker {
  margin: 0;
  color: var(--adv-c-primary);
  font-size: calc(1em * 10 / 11);
  font-weight: 600;
  line-height: 1.4;
  text-align: right;
  overflow-wrap: anywhere;
}

.adv-history-text {
  margin: 0;
  color: var(--adv-c-text);
  text-align: left;
  overflow-wrap: anywhere;
}

.adv-history-entry.is-narration .adv-history-text {
  color: var(--adv-c-text-2);
  font-style: italic;
  line-height: 1.75;
}

.adv-history-empty {
  display: flex;
  height: 100%;
  min-height: 12em;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(12px / var(--adv-screen-scale, 1));
  color: var(--adv-c-text-2);
  font-family: var(--adv-font-family, inherit);
  font-size: calc(18px / var(--adv-screen-scale, 1));
  text-align: center;
}

.adv-history-empty p {
  margin: 0;
}

.adv-history-empty-icon {
  font-size: 2em;
  opacity: 0.45;
}

@mixin compact-history {
  .adv-history-entry {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .adv-history-entry:not(.is-narration) .adv-history-text {
    grid-column: 1 / -1;
  }

  .adv-history-speaker {
    text-align: left;
  }
}

@supports not (container-type: inline-size) {
  @media (max-width: 600px) {
    @include compact-history;
  }
}

@container adv-game (max-width: 600px) {
  @include compact-history;
}
</style>
