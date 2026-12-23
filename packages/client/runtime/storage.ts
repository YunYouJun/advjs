import type { RuntimeSaveRecord, RuntimeStorage } from '@advjs/core'
import { validateRuntimeSaveRecord } from '@advjs/core'
import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate'

// A long route repeats much of the same state in each checkpoint. Keep small
// records as plain JSON and compress only when the encoded snapshot is smaller.
const compressedPrefix = 'zlib-v1:'

function encodeRecord(record: RuntimeSaveRecord) {
  const snapshot = JSON.stringify(record.snapshot)
  // Long routes with shared checkpoint histories can fall below the legacy cutoff.
  const threshold = record.snapshot.schemaVersion === 2 ? 128 * 1024 : 32 * 1024
  if (snapshot.length >= threshold) {
    const bytes = zlibSync(strToU8(snapshot), { level: 1 })
    const encoded = compressedPrefix + btoa(strFromU8(bytes, true))
    if (encoded.length < snapshot.length)
      return JSON.stringify({ ...record, snapshot: encoded })
  }
  return JSON.stringify(record)
}

function decodeRecord(value: string) {
  const record = JSON.parse(value)
  if (typeof record?.snapshot === 'string' && record.snapshot.startsWith(compressedPrefix)) {
    const bytes = strToU8(atob(record.snapshot.slice(compressedPrefix.length)), true)
    record.snapshot = JSON.parse(strFromU8(unzlibSync(bytes)))
  }
  return validateRuntimeSaveRecord(record)
}

export interface BrowserRuntimeStorageOptions {
  storage?: Storage
  prefix?: string
}

function compareRecords(left: RuntimeSaveRecord, right: RuntimeSaveRecord): number {
  if (left.updatedAt !== right.updatedAt)
    return right.updatedAt - left.updatedAt
  if (left.id < right.id)
    return -1
  if (left.id > right.id)
    return 1
  return 0
}

export function createBrowserRuntimeStorage(
  options: BrowserRuntimeStorageOptions = {},
): RuntimeStorage {
  const storage = options.storage ?? globalThis.localStorage
  const prefix = options.prefix ?? 'advjs:runtime-save:'
  const keyForId = (id: string) => `${prefix}${encodeURIComponent(id)}`

  return {
    async list() {
      const records: RuntimeSaveRecord[] = []
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (!key?.startsWith(prefix))
          continue
        const value = storage.getItem(key)
        if (value)
          records.push(decodeRecord(value))
      }
      return records.sort(compareRecords)
    },
    async get(id) {
      const value = storage.getItem(keyForId(id))
      return value ? decodeRecord(value) : undefined
    },
    async set(record) {
      const valid = validateRuntimeSaveRecord(record)
      storage.setItem(keyForId(valid.id), encodeRecord(valid))
    },
    async remove(id) {
      storage.removeItem(keyForId(id))
    },
  }
}
