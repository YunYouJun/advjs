<script setup lang="ts">
import type { AdvContext } from '@advjs/client/types'
import type { AdvConfig, AdvGameConfig, JsonValue, PlayerPreferences, RuntimeAddress, RuntimeProgram, RuntimeSnapshot } from '@advjs/types'
import type { PlayerFold, PlayerInspectorChoice, PlayerInspectorTraceEntry } from './bridge'
import { useAppStore } from '@advjs/client'
import AdvGame from '@advjs/client/components/game/AdvGame.vue'
import { useGameControlsI18n } from '@advjs/client/composables/useGameControlsI18n'
import { injectionAdvContext } from '@advjs/client/constants'
import { setupAdvContext } from '@advjs/client/setup/context'
import { createPlayerSettings } from '@advjs/client/stores/settings/player'
import { bindPreferences } from '@advjs/client/stores/settings/preferences'
import { printIntervals } from '@advjs/client/utils/printSpeed'
import { supportsNativeSettings } from '@advjs/core'
import { civilization, starMap } from '@advjs/plugin-interactions'
import CivilizationActivity from '@advjs/plugin-interactions/client/CivilizationActivity.vue'
import StarMapActivity from '@advjs/plugin-interactions/client/StarMapActivity.vue'
import { computed, nextTick, onBeforeUnmount, provide, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { installHostReceiver, postToHost, reportPlayerError } from './bridge'

const app = useAppStore()
const { t: controls } = useGameControlsI18n()
const { locale, t } = useI18n({ useScope: 'global' })
const edges = ['top', 'right', 'bottom', 'left'] as const
const quarterTurns = computed(() => (app.rotation % 360) / 90)
const stageInsets = computed(() => {
  // The game can rotate its logical stage independently of the native window.
  return Object.fromEntries(edges.map((edge, index) => [
    `--player-safe-${edge}`,
    `env(safe-area-inset-${edges[(index + quarterTurns.value) % edges.length]}, 0px)`,
  ]))
})
const fold = shallowRef<PlayerFold | null>(null)
const foldLayout = computed(() => {
  const division = fold.value
  if (!division)
    return undefined

  const turns = quarterTurns.value
  const horizontal = division.axis === 'horizontal'
  const rows = horizontal !== (turns % 2 === 1)
  const reversed = horizontal ? turns >= 2 : turns === 1 || turns === 2
  const start = reversed ? 1 - division.end : division.start
  const end = reversed ? 1 - division.start : division.end
  return {
    direction: rows ? 'rows' : 'columns',
    style: {
      '--player-fold-start': `${start * 100}%`,
      '--player-fold-end': `${end * 100}%`,
      '--player-physical-fold-end': `${division.end * 100}%`,
    },
  }
})
const gameConfig = shallowRef<AdvGameConfig>({
  title: '',
  description: '',
  favicon: '',
  bgm: { autoplay: false },
  assets: { manifest: { bundles: [] } },
  chapters: [],
  characters: [],
  scenes: [],
})
const ready = shallowRef(false)
const colorScheme = shallowRef<'dark' | 'light'>('dark')
const themeConfig = computed<AdvContext['themeConfig']['value']>(() => ({
  ui: {
    colorScheme: colorScheme.value,
    tokens: {
      '--adv-choice-bg': 'rgb(27 24 41 / 94%)',
      '--adv-choice-hover-bg': '#3a314f',
      '--adv-choice-color': '#f6f3ff',
      '--adv-choice-border': 'rgb(190 175 221 / 34%)',
      '--adv-choice-radius': '12px',
    },
  },
}))
const MAX_TRACE_ENTRIES = 100
let start: RuntimeAddress | undefined
let program: RuntimeProgram | undefined
let traceEntries: PlayerInspectorTraceEntry[] = []

const config = computed(() => ({
  logLevel: 3,
  root: '/',
  format: 'flow',
  theme: 'default',
  features: { babylon: false },
  aspectRatio: 16 / 9,
  canvasWidth: 1920,
  viewportFit: 'responsive',
  selectable: true,
  pages: { start: { bg: '' } },
  showCharacterAvatar: true,
  cdn: { enable: false },
  gameConfig: gameConfig.value,
  themeConfig: themeConfig.value,
  runtimeConfig: { canvasHeight: 1080 },
  plugins: [],
}) as unknown as AdvConfig)

const adv = setupAdvContext({
  config,
  gameSettingsStorage: false,
  gameConfig,
  themeConfig,
  runtimePlugins: [
    Object.assign(starMap(), { activityRenderers: { 'star-map/compare': StarMapActivity } }),
    Object.assign(civilization(), { activityRenderers: { 'civilization/initialize': CivilizationActivity } }),
  ],
})
provide(injectionAdvContext, adv)

function recordTraceStep(cursor: RuntimeAddress, kind?: string) {
  const last = traceEntries[traceEntries.length - 1]
  if (last && last.chapterId === cursor.chapterId && last.nodeId === cursor.nodeId)
    return
  traceEntries.push({
    chapterId: cursor.chapterId,
    nodeId: cursor.nodeId,
    ...(kind ? { kind } : {}),
    timestamp: Date.now(),
  })
  if (traceEntries.length > MAX_TRACE_ENTRIES)
    traceEntries = traceEntries.slice(traceEntries.length - MAX_TRACE_ENTRIES)
}

function currentPreviewText(): string | undefined {
  const node = adv.runtime.current.value as { kind?: string, data?: Record<string, unknown> } | undefined
  if (node?.data) {
    const text = node.data.text ?? node.data.content
    if (typeof text === 'string' && text.trim())
      return text.trim().slice(0, 120)
  }
  const rendered = document.querySelector('.adv-dialog-box')?.textContent?.trim()
  return rendered ? rendered.slice(0, 120) : undefined
}

function validateSnapshotForRestore(candidate: unknown): candidate is RuntimeSnapshot {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate))
    return false
  const record = candidate as Record<string, unknown>
  const state = record.state as Record<string, unknown> | undefined
  const cursor = state?.cursor as Record<string, unknown> | undefined
  if (!cursor || typeof cursor.chapterId !== 'string' || typeof cursor.nodeId !== 'string')
    return false
  const chapter = adv.store.program?.chapters[cursor.chapterId]
  if (!chapter)
    return false
  return Boolean(chapter.nodes?.[cursor.nodeId] || chapter.order?.includes(cursor.nodeId))
}

function buildInspectorPayload() {
  const runtimeState = adv.runtime.state.value
  const snapshot = adv.runtime.snapshot()
  const cursor = snapshot.state.cursor
  const currentNode = adv.runtime.current.value as { kind?: string, data?: Record<string, unknown> } | undefined
  const stage = snapshot.state.stage
  const tachies: Record<string, string> = {}
  for (const [id, entry] of Object.entries(stage?.tachies ?? {})) {
    tachies[id] = entry?.status ?? 'active'
  }
  const choiceOptions = currentNode?.kind === 'choices' && Array.isArray(currentNode.data?.options)
    ? (currentNode.data.options as Array<{ id?: string, text?: string }>)
    : []
  const choices: PlayerInspectorChoice[] = choiceOptions.map(choice => ({
    id: String(choice.id ?? ''),
    text: String(choice.text ?? ''),
  }))
  const bgm = stage?.audio?.bgm?.assetId ?? null
  const activeActivity = runtimeState.pendingActivity?.id
    ?? (currentNode?.kind === 'activity' && typeof currentNode.data?.activityId === 'string'
      ? currentNode.data.activityId
      : undefined)

  return {
    cursor,
    chapterTitle: adv.store.program?.chapters[cursor.chapterId]?.title,
    nodeKind: currentNode?.kind,
    variables: (snapshot.state.variables ?? {}) as Record<string, JsonValue>,
    stage: {
      background: stage?.background ?? '',
      cg: stage?.cg ?? '',
      bgm,
      tachies,
      ...(activeActivity ? { activeActivity } : {}),
    },
    choices,
    checkpointsCount: snapshot.checkpoints.length,
    trace: [...traceEntries],
    diagnostics: adv.compileDiagnostics.value.map(item => ({
      code: String(item.code),
      severity: item.severity === 'error' ? 'error' as const : 'warning' as const,
      message: String(item.message),
    })),
  }
}

watch(() => adv.store.state.cursor, (cursor) => {
  if (ready.value && cursor?.chapterId && cursor?.nodeId)
    recordTraceStep(cursor, adv.runtime.current.value?.kind)
})

watch(adv.compileDiagnostics, (diagnostics, previous) => {
  for (const item of diagnostics.filter(item => !previous.includes(item))) {
    if (item.severity === 'error' || item.severity === 'warning')
      postToHost({ type: 'diagnostic', code: item.code, severity: item.severity, message: item.message })
  }
})

let playerSettings: ReturnType<typeof createPlayerSettings> | undefined
let stopPreferences: (() => void) | undefined

function presentSettings() {
  if (!playerSettings)
    return
  const node = adv.store.current
  const line = node?.kind === 'dialog' || node?.kind === 'text' ? node.data?.text : undefined
  const text = typeof line === 'string' ? Array.from(line.trim()).slice(0, 120).join('') : ''
  postToHost({
    type: 'settings.open',
    settings: { ...playerSettings.snapshot(), hasGlobal: adv.preferences?.hasGlobal(), locale: locale.value, preview: { ...(text && { text }), intervals: printIntervals } },
  })
}

watch(() => app.menus.settings, (open) => {
  if (open && playerSettings && supportsNativeSettings(1, gameConfig.value.settings)) {
    app.nativeSettings = true
    presentSettings()
  }
  else {
    app.nativeSettings = false
  }
}, { flush: 'sync' })

function dispose() {
  stopPreferences?.()
  adv.$auto.stop()
  adv.$audio.dispose()
  adv.runtime.dispose()
}

installHostReceiver(async (message) => {
  switch (message.type) {
    case 'load': {
      start = message.address
      program = message.program
      traceEntries = []
      gameConfig.value = message.gameConfig
      colorScheme.value = message.colorScheme
      if (message.locale)
        locale.value = message.locale
      fold.value = message.fold ?? null
      stopPreferences?.()
      adv.preferences = undefined
      playerSettings = undefined
      if (message.settings?.version === 1) {
        playerSettings = createPlayerSettings(message.gameConfig, key =>
          key.startsWith('skipSettings.') || key.startsWith('barSettings.') ? controls(key) : t(key), adv.gameSettings, () => locale.value)
        const player = playerSettings
        player.scopePreferences()
        const sendChanges = (preferences: PlayerPreferences, globalPreferences?: PlayerPreferences) => {
          postToHost({ type: 'settings.changed', preferences, globalPreferences, sections: app.nativeSettings && message.gameConfig.settings?.sections?.some(section => section.items.some(field => field.visibleWhen))
            ? player.snapshot().sections
            : undefined })
        }
        if (message.settings.globalPreferences) {
          const layers = bindPreferences(player, message.settings.globalPreferences, message.settings.preferences, sendChanges)
          adv.preferences = layers
          stopPreferences = layers.stop
        }
        else {
          player.apply(message.settings.preferences)
          stopPreferences = watch(player.preferences, preferences => sendChanges(preferences))
        }
      }
      ready.value = true
      await nextTick()
      await adv.init({ persistence: false, compiledProgram: message.program })
      // WebKit can defer AudioContext.resume while the scene is inactive.
      // Audio queues its effects until unlock completes.
      void adv.$audio.unlock().catch(() => false)
      await adv.runtime.go(start)
      recordTraceStep(adv.store.state.cursor, adv.runtime.current.value?.kind)
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      postToHost({ type: 'loaded', ...adv.store.state.cursor })
      break
    }
    case 'fold':
      fold.value = message.fold
      break
    case 'settings.patch':
      playerSettings?.apply(message.patch)
      break
    case 'settings.saveGlobal':
      adv.preferences?.saveGlobal()
      if (app.nativeSettings)
        presentSettings()
      break
    case 'settings.reset':
      if (adv.preferences)
        adv.preferences.reset()
      else
        playerSettings?.reset()
      if (app.nativeSettings)
        presentSettings()
      break
    case 'settings.close':
      app.nativeSettings = false
      app.menus.settings = message.web
      break
    case 'restart':
      if (start && program) {
        traceEntries = []
        await adv.$audio.reset()
        adv.runtime.install(program, { initialVariables: gameConfig.value.variables })
        await adv.runtime.go(start)
        recordTraceStep(adv.store.state.cursor, adv.runtime.current.value?.kind)
      }
      break
    case 'snapshot.request': {
      const snapshot = adv.runtime.snapshot()
      const cursor = snapshot.state.cursor
      postToHost({
        type: 'snapshot',
        requestId: message.requestId,
        snapshot,
        summary: {
          chapterId: cursor.chapterId,
          nodeId: cursor.nodeId,
          chapterTitle: adv.store.program?.chapters[cursor.chapterId]?.title,
          text: currentPreviewText(),
        },
      })
      break
    }
    case 'restore': {
      if (!validateSnapshotForRestore(message.snapshot)) {
        postToHost({
          type: 'restored',
          requestId: message.requestId,
          ok: false,
          error: 'SNAPSHOT_INCOMPATIBLE',
        })
        break
      }
      try {
        await adv.$audio.reset()
        adv.runtime.restore(message.snapshot)
        recordTraceStep(adv.store.state.cursor, adv.runtime.current.value?.kind)
        await nextTick()
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        postToHost({
          type: 'restored',
          requestId: message.requestId,
          ok: true,
          chapterId: adv.store.state.cursor.chapterId,
          nodeId: adv.store.state.cursor.nodeId,
        })
      }
      catch (error) {
        postToHost({
          type: 'restored',
          requestId: message.requestId,
          ok: false,
          error: error instanceof Error ? error.message : 'SNAPSHOT_INCOMPATIBLE',
        })
      }
      break
    }
    case 'inspect.request':
      postToHost({
        type: 'inspector',
        requestId: message.requestId,
        inspector: buildInspectorPayload(),
      })
      break
    case 'chapter': {
      const chapter = adv.store.program?.chapters[message.chapterId]
      if (chapter)
        await adv.runtime.go({ chapterId: message.chapterId, nodeId: chapter.entry })
      break
    }
    case 'back':
      if (adv.runtime.snapshot().checkpoints.length)
        adv.runtime.back()
      break
    case 'pause':
      adv.$auto.stop()
      adv.$audio.pause()
      document.querySelectorAll<HTMLMediaElement>('audio,video').forEach(media => media.pause())
      break
    case 'resume':
      await adv.$audio.resume()
      break
    case 'dispose':
      dispose()
      break
  }
})

window.addEventListener('error', event => reportPlayerError('PLAYER_SCRIPT', event.message))
window.addEventListener('unhandledrejection', event => reportPlayerError('PLAYER_REJECTION', event.reason))
onBeforeUnmount(dispose)
postToHost({ type: 'ready' })
</script>

<template>
  <AdvGame
    v-if="ready"
    class="native-player size-full"
    :data-fold-layout="foldLayout?.direction"
    :data-fold-axis="fold?.axis"
    :style="[stageInsets, foldLayout?.style]"
  />
</template>

<style scoped>
.native-player {
  --player-ui-insets: var(--player-safe-top) var(--player-safe-right) var(--player-safe-bottom) var(--player-safe-left);
}

.native-player :deep(.adv-ui) {
  inset: var(--player-ui-insets);
  width: auto;
  height: auto;
}

/* Continue the dialogue shading past the safe-area edges while keeping text inside. */
.native-player :deep(.adv-dialog-box) {
  right: calc(-1px - var(--player-safe-right));
  bottom: calc(-5px - var(--player-safe-bottom));
  left: calc(-1px - var(--player-safe-left));
  min-height: calc(var(--adv-dialog-min-height) + var(--player-safe-bottom));
  padding-right: calc(var(--adv-dialog-padding-inline) + var(--player-safe-right));
  padding-bottom: calc(var(--adv-dialog-footer-space) + var(--player-safe-bottom));
  padding-left: calc(var(--adv-dialog-padding-inline) + var(--player-safe-left));
}

.native-player :deep(.modal-mask) {
  box-sizing: border-box;
  padding: var(--player-ui-insets);
}

.native-player :deep(.modal-container) {
  position: relative;
}

.native-player :deep(.adv-activity__panel) {
  box-sizing: border-box;
  max-width: calc(100% - 2rem);
  max-height: calc(100% - 2rem);
}

.native-player :deep(.adv-option) {
  min-height: 44px;
  font-size: clamp(1rem, 3.2cqi, 1.25rem);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.native-player[data-fold-layout='rows'] {
  --player-reading-top: max(var(--player-safe-top), var(--player-fold-end));
  --player-reading-left: var(--player-safe-left);
}

.native-player[data-fold-layout='columns'] {
  --player-reading-top: var(--player-safe-top);
  --player-reading-left: max(var(--player-safe-left), var(--player-fold-end));
}

.native-player[data-fold-layout] :deep(.adv-game) {
  inset: 0;
  width: auto;
  height: auto;
  overflow: hidden;
}

.native-player[data-fold-layout='rows'] :deep(.adv-game) {
  bottom: calc(100% - var(--player-fold-start));
}

.native-player[data-fold-layout='columns'] :deep(.adv-game) {
  right: calc(100% - var(--player-fold-start));
}

.native-player[data-fold-layout] :deep(.tachie-slot) {
  bottom: 0;
  width: min(68%, 34rem);
  height: 90%;
}

.native-player[data-fold-layout] :deep(.adv-ui) {
  top: var(--player-reading-top);
  left: var(--player-reading-left);
  background: linear-gradient(145deg, #242132, #100f17);
}

.native-player[data-fold-layout] :deep(.adv-dialog-box) {
  inset: 0 0 var(--adv-dialog-footer-space) 0;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
  align-content: safe center;
  overflow-y: auto;
  padding: clamp(16px, 4cqi, 32px);
  background: none;
}

.native-player[data-fold-layout] :deep(.adv-nvl-box) {
  padding-top: max(1rem, var(--adv-stage-top, 0px));
  padding-inline: 0.75rem;
}

.native-player[data-fold-layout] :deep(.adv-nvl-choice-btn) {
  width: 100%;
  margin: 0;
}

.native-player[data-fold-layout] :deep(.adv-option) {
  width: min(calc(100% - 2rem), 27rem);
  margin: 0.4rem 1rem;
  padding: 0.65rem 1rem;
}

.native-player[data-fold-layout] :deep(.modal-mask) {
  padding-top: var(--player-reading-top);
  padding-left: var(--player-reading-left);
}

.native-player[data-fold-axis='vertical'] :deep(.game-toolbar) {
  left: var(--player-physical-fold-end);
}
</style>
