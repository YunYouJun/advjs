import type { RuntimeSaveIndex, RuntimeSaveRecord, RuntimeSaveSummary, RuntimeStorage } from '@advjs/core'
import { RuntimeSaveRecordError, validateRuntimeSaveRecord, validateRuntimeSaveSummary } from '@advjs/core'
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

function decodeRecord(record: RuntimeSaveRecord | (Omit<RuntimeSaveRecord, 'snapshot'> & { snapshot: string })) {
  if (typeof record?.snapshot === 'string' && record.snapshot.startsWith(compressedPrefix)) {
    const bytes = strToU8(atob(record.snapshot.slice(compressedPrefix.length)), true)
    record.snapshot = JSON.parse(strFromU8(unzlibSync(bytes)))
  }
  return validateRuntimeSaveRecord(record)
}

export interface BrowserRuntimeStorageOptions {
  storage?: Storage
  prefix?: string
  /** Also persist host-critical metadata in the recoverable body at save time. */
  backupMetadata?: boolean
  /** Opt into partial index listings. Reads and writes of invalid slots still fail. */
  onIndexError?: (id: string, error: unknown) => void
}

/** A lossless, read-only copy for an incompatible or ambiguous slot. Never passed to restore. */
export interface BrowserSlotBackup {
  id: string
  header: string | null
  bodies: { version: string, raw: string }[]
}

interface SlotHeader extends RuntimeSaveSummary {
  storageVersion: 1
  body: string
}

type Slot = SlotHeader | RuntimeSaveRecord

function summary(slot: Slot): RuntimeSaveSummary {
  const { id, updatedAt, metadata } = slot
  const cursor = 'snapshot' in slot ? slot.snapshot.state.cursor : slot.cursor
  return { id, updatedAt, cursor, ...(metadata ? { metadata } : {}) }
}

function compareRecords(left: RuntimeSaveSummary | RuntimeSaveRecord, right: RuntimeSaveSummary | RuntimeSaveRecord) {
  if (left.updatedAt !== right.updatedAt)
    return right.updatedAt - left.updatedAt
  if (left.id < right.id)
    return -1
  return left.id > right.id ? 1 : 0
}

// Slot IDs are URI-encoded. A literal colon therefore separates physical keys
// and excludes other games whose namespace starts with the default prefix.
function decodeId(encoded: string): string | undefined {
  if (!encoded || encoded.includes(':'))
    return
  try {
    const id = decodeURIComponent(encoded)
    if (encodeURIComponent(id) === encoded)
      return id
  }
  catch {
    // Ignore keys outside this adapter's encoding.
  }
}

export function createBrowserRuntimeStorage(
  options: BrowserRuntimeStorageOptions = {},
): RuntimeStorage & { index: RuntimeSaveIndex, backup: (id: string) => BrowserSlotBackup } {
  const storage = options.storage ?? globalThis.localStorage
  const prefix = options.prefix ?? 'advjs:runtime-save:'
  const keyForId = (id: string) => `${prefix}${encodeURIComponent(id)}`
  const bodies = `${prefix}:body:`
  const bodyPrefix = (id: string) => `${bodies}${encodeURIComponent(id)}:`
  const bodyKey = (id: string, version: string) => bodyPrefix(id) + version

  // Old inline records have no cursor outside their payload. Compare the exact
  // stored bytes on each lookup so another tab's write invalidates this cache.
  const legacy = new Map<string, { raw: string, value: RuntimeSaveSummary }>()

  function keys() {
    const result: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(prefix))
        result.push(key)
    }
    return result
  }

  function ids(idPrefix = '') {
    const result = new Set<string>()
    for (const key of keys()) {
      const encoded = key.startsWith(bodies)
        ? key.slice(bodies.length).split(':')[0]
        : key.slice(prefix.length)
      const id = decodeId(encoded)
      if (id?.startsWith(idPrefix))
        result.add(id)
    }
    return [...result]
  }

  function readBody(id: string, version: string) {
    const value = storage.getItem(bodyKey(id, version))
    if (!value)
      throw new RuntimeSaveRecordError('missing snapshot body')
    const record = decodeRecord(JSON.parse(value))
    if (record.id !== id)
      throw new RuntimeSaveRecordError('snapshot body belongs to another slot')
    return record
  }

  function recover(id: string, error?: unknown): SlotHeader | undefined {
    const start = bodyPrefix(id)
    const candidates = keys().filter(key => key.startsWith(start))
    if (!candidates.length && !error)
      return undefined
    // Never guess between two generations after an interrupted write.
    if (candidates.length !== 1)
      throw error ?? new RuntimeSaveRecordError('ambiguous snapshot bodies')
    const body = candidates[0].slice(start.length)
    const record = readBody(id, body)
    const header: SlotHeader = { ...validateRuntimeSaveSummary(summary(record)), storageVersion: 1, body }
    try {
      storage.setItem(keyForId(id), JSON.stringify(header))
    }
    catch {
      // A full quota must not prevent loading the surviving body.
    }
    return header
  }

  function readSlot(id: string, raw = storage.getItem(keyForId(id))): Slot | undefined {
    if (raw === null)
      return recover(id)
    let parsed
    try {
      parsed = JSON.parse(raw)
    }
    catch (error) {
      return recover(id, error)
    }
    if (parsed?.storageVersion !== undefined && parsed.storageVersion !== 1)
      throw new RuntimeSaveRecordError('unsupported save index version')
    try {
      if (parsed?.id !== id)
        throw new RuntimeSaveRecordError('save ID does not match its key')
      if (parsed.storageVersion === undefined)
        return decodeRecord(parsed)
      if (typeof parsed.body !== 'string' || !/^\d+-\d+-\d+$/.test(parsed.body))
        throw new RuntimeSaveRecordError('invalid save index')
      const valid = validateRuntimeSaveSummary(summary(parsed))
      return { ...valid, storageVersion: 1, body: parsed.body }
    }
    catch (error) {
      return recover(id, error)
    }
  }

  function readSummary(id: string) {
    const raw = storage.getItem(keyForId(id))
    const cached = legacy.get(id)
    if (cached?.raw === raw)
      return structuredClone(cached.value)
    legacy.delete(id)
    const slot = readSlot(id, raw)
    if (!slot)
      return undefined
    const value = summary(slot)
    if (raw && 'snapshot' in slot)
      legacy.set(id, { raw, value: structuredClone(value) })
    return value
  }

  function read(id: string): RuntimeSaveRecord | undefined {
    const slot = readSlot(id)
    if (!slot || 'snapshot' in slot)
      return slot
    const record = readBody(id, slot.body)
    const cursor = record.snapshot.state.cursor
    if (record.updatedAt !== slot.updatedAt || cursor.chapterId !== slot.cursor.chapterId || cursor.nodeId !== slot.cursor.nodeId)
      throw new RuntimeSaveRecordError('save index and snapshot body disagree')
    return { ...record, ...(slot.metadata ? { metadata: slot.metadata } : {}) }
  }

  function write(record: RuntimeSaveRecord) {
    const valid = validateRuntimeSaveRecord(record)
    const { id, updatedAt, snapshot } = valid
    const previous = readSlot(id)
    const body = crypto.getRandomValues(new Uint32Array(3)).join('-')
    const header: SlotHeader = { ...validateRuntimeSaveSummary(summary(valid)), storageVersion: 1, body }
    const key = bodyKey(id, body)
    // The old slot remains authoritative until this single pointer swap.
    storage.setItem(key, encodeRecord(options.backupMetadata ? valid : { id, updatedAt, snapshot }))
    try {
      storage.setItem(keyForId(id), JSON.stringify(header))
    }
    catch (error) {
      storage.removeItem(key)
      throw error
    }
    legacy.delete(id)
    if (previous && 'body' in previous)
      storage.removeItem(bodyKey(id, previous.body))
  }

  return {
    backup(id) {
      // Reading raw bytes must not repair a broken header or choose a generation.
      const start = bodyPrefix(id)
      const header = storage.getItem(keyForId(id))
      const bodies = keys().filter(key => key.startsWith(start)).map(key => ({
        version: key.slice(start.length),
        raw: storage.getItem(key)!,
      }))
      if (header === null && !bodies.length)
        throw new RuntimeSaveRecordError('missing slot')
      return { id, header, bodies }
    },
    index: {
      async get(id) {
        return readSummary(id)
      },
      async list(idPrefix) {
        return ids(idPrefix).flatMap((id) => {
          try {
            const item = readSummary(id)
            return item ? [item] : []
          }
          catch (error) {
            if (!options.onIndexError)
              throw error
            options.onIndexError(id, error)
            return []
          }
        }).sort(compareRecords)
      },
      async updateMetadata(id, patch, expectedUpdatedAt) {
        const slot = readSlot(id)
        if (!slot || slot.updatedAt !== expectedUpdatedAt)
          return undefined
        const metadata = { ...slot.metadata, ...patch }
        const next = validateRuntimeSaveSummary({ ...summary(slot), metadata })
        if ('snapshot' in slot)
          write({ ...slot, metadata })
        else
          storage.setItem(keyForId(id), JSON.stringify({ ...slot, metadata: next.metadata }))
        return next
      },
    },
    async list() {
      return ids().flatMap((id) => {
        const record = read(id)
        return record ? [record] : []
      }).sort(compareRecords)
    },
    async get(id) {
      return read(id)
    },
    async set(record) {
      write(record)
    },
    async remove(id) {
      legacy.delete(id)
      for (const key of keys()) {
        if (key.startsWith(bodyPrefix(id)))
          storage.removeItem(key)
      }
      storage.removeItem(keyForId(id))
    },
  }
}
