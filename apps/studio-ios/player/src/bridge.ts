import type { AdvGameConfig, JsonValue, PlayerPreferences, PlayerSettingsSnapshot, RuntimeAddress, RuntimeProgram } from '@advjs/types'

export const PLAYER_PROTOCOL_VERSION = 1

export interface PlayerFold {
  axis: 'horizontal' | 'vertical'
  start: number
  end: number
}

export interface PlayerSnapshotSummary {
  chapterId: string
  nodeId: string
  chapterTitle?: string
  text?: string
}

export interface PlayerInspectorTraceEntry {
  chapterId: string
  nodeId: string
  kind?: string
  timestamp: number
}

export interface PlayerInspectorChoice {
  id: string
  text: string
}

export interface PlayerInspectorDiagnostic {
  code: string
  severity: 'error' | 'warning'
  message: string
}

export interface PlayerInspectorPayload {
  cursor: RuntimeAddress
  chapterTitle?: string
  nodeKind?: string
  variables: Record<string, JsonValue>
  stage: {
    background: string
    cg: string
    bgm?: string | null
    tachies: Record<string, string>
    activeActivity?: string
  }
  choices: PlayerInspectorChoice[]
  checkpointsCount: number
  trace: PlayerInspectorTraceEntry[]
  diagnostics: PlayerInspectorDiagnostic[]
}

export type HostCommand
  = | { type: 'load', settings?: { version: number, preferences: PlayerPreferences, globalPreferences?: PlayerPreferences }, gameConfig: AdvGameConfig, program: RuntimeProgram, address: RuntimeAddress, colorScheme: 'dark' | 'light', locale?: 'en' | 'zh-CN' | 'ja', fold?: PlayerFold | null }
    | { type: 'settings.patch', patch: PlayerPreferences }
    | { type: 'settings.reset' | 'settings.saveGlobal' }
    | { type: 'settings.close', web: boolean }
    | { type: 'fold', fold: PlayerFold | null }
    | { type: 'restart' | 'back' | 'pause' | 'resume' | 'dispose' }
    | { type: 'chapter', chapterId: string }
    | { type: 'snapshot.request', requestId: string }
    | { type: 'restore', requestId: string, snapshot: unknown }
    | { type: 'inspect.request', requestId: string }

export type PlayerEvent
  = | { type: 'ready' }
    | { type: 'settings.open', settings: PlayerSettingsSnapshot & { locale: string, hasGlobal?: boolean, preview: { text?: string, intervals: Record<string, number> } } }
    | { type: 'settings.changed', preferences: PlayerPreferences, globalPreferences?: PlayerPreferences, sections?: PlayerSettingsSnapshot['sections'] }
    | { type: 'loaded', chapterId: string, nodeId: string }
    | { type: 'diagnostic', code: string, severity: 'error' | 'warning', message: string }
    | { type: 'snapshot', requestId: string, snapshot: unknown, summary: PlayerSnapshotSummary }
    | { type: 'restored', requestId: string, ok: boolean, chapterId?: string, nodeId?: string, error?: string }
    | { type: 'inspector', requestId: string, inspector: PlayerInspectorPayload }

export function postToHost(event: PlayerEvent) {
  const host = (globalThis as { webkit?: { messageHandlers?: { advPlayer?: { postMessage: (message: unknown) => void } } } }).webkit
  host?.messageHandlers?.advPlayer?.postMessage({ protocol: PLAYER_PROTOCOL_VERSION, ...event })
}

export function reportPlayerError(code: string, error: unknown) {
  postToHost({ type: 'diagnostic', code, severity: 'error', message: error instanceof Error ? error.message : String(error) })
}

export function installHostReceiver(receive: (message: HostCommand) => Promise<void>) {
  let pending = Promise.resolve()
  ;(globalThis as { advPlayerHost?: unknown }).advPlayerHost = {
    receive(message: HostCommand & { protocol: number }) {
      if (message.protocol !== PLAYER_PROTOCOL_VERSION) {
        reportPlayerError('PLAYER_PROTOCOL', 'Unsupported player protocol')
        return
      }
      pending = pending.then(() => receive(message)).catch(error => reportPlayerError('PLAYER_COMMAND', error))
      return pending
    },
  }
}
