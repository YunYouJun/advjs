import type { CustomExtensionSpec } from './types'

export const EXTENSION_STORAGE_KEY = 'advjs:example:fog-harbor:extensions:1'
const MAX_STORAGE_BYTES = 65536

export interface StoredExtensionPrefs {
  version: 1
  enabled: Record<string, boolean>
  customSpecs: CustomExtensionSpec[]
}

export interface ExtensionStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export function emptyExtensionPrefs(): StoredExtensionPrefs {
  return { version: 1, enabled: {}, customSpecs: [] }
}

function getBrowserStorage(): ExtensionStorage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  }
  catch {
    return undefined
  }
}

export function readExtensionPrefs(
  storage: ExtensionStorage | undefined = getBrowserStorage(),
  key = EXTENSION_STORAGE_KEY,
): { prefs: StoredExtensionPrefs, warning?: string } {
  if (!storage)
    return { prefs: emptyExtensionPrefs(), warning: '浏览器存储不可用，扩展偏好仅在当前会话生效。' }
  try {
    const raw = storage.getItem(key)
    if (!raw)
      return { prefs: emptyExtensionPrefs() }
    if (raw.length > MAX_STORAGE_BYTES)
      return { prefs: emptyExtensionPrefs(), warning: '扩展偏好数据过大，已恢复默认配置。' }
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object')
      return { prefs: emptyExtensionPrefs(), warning: '扩展偏好格式无效，已恢复默认配置。' }
    const record = parsed as Record<string, unknown>
    if (record.version !== 1)
      return { prefs: emptyExtensionPrefs(), warning: '扩展偏好版本不兼容，已恢复默认配置。' }

    const enabled: Record<string, boolean> = {}
    if (record.enabled && typeof record.enabled === 'object' && !Array.isArray(record.enabled)) {
      for (const [id, value] of Object.entries(record.enabled as Record<string, unknown>)) {
        if (typeof value === 'boolean' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(id))
          enabled[id] = value
      }
    }

    const customSpecs = Array.isArray(record.customSpecs)
      ? record.customSpecs.slice(0, 12) as CustomExtensionSpec[]
      : []

    return { prefs: { version: 1, enabled, customSpecs } }
  }
  catch {
    return { prefs: emptyExtensionPrefs(), warning: '无法读取扩展偏好，已恢复默认配置。' }
  }
}

export function writeExtensionPrefs(
  prefs: StoredExtensionPrefs,
  storage: ExtensionStorage | undefined = getBrowserStorage(),
  key = EXTENSION_STORAGE_KEY,
): boolean {
  if (!storage)
    return false
  try {
    const serialized = JSON.stringify({
      version: 1,
      enabled: prefs.enabled,
      customSpecs: prefs.customSpecs,
    })
    if (serialized.length > MAX_STORAGE_BYTES)
      return false
    storage.setItem(key, serialized)
    return true
  }
  catch {
    return false
  }
}
