import type { RuntimeSnapshot } from '@advjs/types'
import type { ExportedStoryRun, StoryLocale } from '../../../../../../packages/ai/src'

export const RUN_STORAGE_PREFIX = 'advjs:home-ai-run'
export const MAX_SAVED_RUN_BYTES = 200 * 1024

export interface StoredAiRun {
  run: ExportedStoryRun
  snapshot: RuntimeSnapshot
  savedAt: number
}

export function runStorageKey(modeId: string, locale: StoryLocale): string {
  return `${RUN_STORAGE_PREFIX}:${modeId}:${locale}`
}

function localStore(): Storage | undefined {
  try {
    return globalThis.localStorage
  }
  catch {
    return undefined
  }
}

function byteSize(text: string): number {
  return new TextEncoder().encode(text).length
}

/**
 * Persists a credential-free run snapshot in `localStorage` if it fits under 200 KB.
 * Explicitly omits any accidental `apiKey` or `chat` fields.
 */
export function saveStoredRun(key: string, payload: StoredAiRun): { saved: boolean, tooLarge: boolean } {
  const store = localStore()
  if (!store)
    return { saved: false, tooLarge: false }
  const clean: StoredAiRun = {
    run: {
      version: 1,
      projectId: payload.run.projectId,
      modeId: payload.run.modeId,
      locale: payload.run.locale,
      seed: payload.run.seed,
      files: payload.run.files,
      segments: payload.run.segments,
      usage: payload.run.usage,
    },
    snapshot: payload.snapshot,
    savedAt: payload.savedAt,
  }
  try {
    const serialized = JSON.stringify(clean)
    if (byteSize(serialized) > MAX_SAVED_RUN_BYTES)
      return { saved: false, tooLarge: true }
    store.setItem(key, serialized)
    return { saved: true, tooLarge: false }
  }
  catch {
    return { saved: false, tooLarge: false }
  }
}

export function loadStoredRun(key: string): StoredAiRun | undefined {
  const store = localStore()
  if (!store)
    return undefined
  try {
    const raw = store.getItem(key)
    if (!raw)
      return undefined
    const parsed = JSON.parse(raw) as Partial<StoredAiRun>
    if (
      parsed?.run?.version === 1
      && typeof parsed.run.projectId === 'string'
      && typeof parsed.run.modeId === 'string'
      && (parsed.run.locale === 'zh' || parsed.run.locale === 'en')
      && typeof parsed.run.seed === 'number'
      && parsed.run.files
      && typeof parsed.run.files === 'object'
      && Array.isArray(parsed.run.segments)
      && parsed.snapshot
      && typeof parsed.savedAt === 'number'
    ) {
      return parsed as StoredAiRun
    }
  }
  catch {}
  return undefined
}

export function clearStoredRun(key: string): void {
  try {
    localStore()?.removeItem(key)
  }
  catch {}
}

export function hasStoredRun(key: string): boolean {
  return Boolean(loadStoredRun(key))
}
