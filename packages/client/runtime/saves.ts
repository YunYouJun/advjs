import type { RuntimeSaveRecord, RuntimeSaveSummary, RuntimeStorage } from '@advjs/core'
import type { JsonObject, RuntimeAddress, RuntimeSnapshot, RuntimeTraceEntry } from '@advjs/types'

export const AUTO_SAVE_SLOT_COUNT = 5
export const MANUAL_SAVE_SLOT_COUNT = 60
export const SAVE_SLOTS_PER_PAGE = 6

export type AdvGameSaveKind = 'manual' | 'auto' | 'quick'

export type AdvGameSaveSlot
  = | { readonly kind: 'manual', readonly index: number }
    | { readonly kind: 'auto', readonly index: number }
    | { readonly kind: 'quick' }

export interface AdvGameRecordMeta {
  createdAt: number
  thumbnail?: string
  memo?: string
}

export interface AdvGameSaveRecord {
  slot: AdvGameSaveSlot
  snapshot: RuntimeSnapshot
  meta: AdvGameRecordMeta
  updatedAt: number
}

export interface AdvGameSaveSummary extends Omit<AdvGameSaveRecord, 'snapshot'> {
  cursor: RuntimeAddress
}

export interface AutoSaveOptions {
  slots?: number
  meta?: Partial<AdvGameRecordMeta>
}

export interface CreateGameSaveControllerOptions {
  storage: RuntimeStorage
  now?: () => number
}

export interface GameSaveController {
  summary: (slot: AdvGameSaveSlot) => Promise<AdvGameSaveSummary | undefined>
  listSummaries: (kind?: AdvGameSaveKind) => Promise<AdvGameSaveSummary[]>
  updateSummary: (
    slot: AdvGameSaveSlot,
    meta: Partial<AdvGameRecordMeta>,
    expectedUpdatedAt: number,
  ) => Promise<AdvGameSaveSummary | undefined>
  save: (
    slot: AdvGameSaveSlot,
    snapshot: RuntimeSnapshot,
    meta?: Partial<AdvGameRecordMeta>,
  ) => Promise<AdvGameSaveRecord>
  read: (slot: AdvGameSaveSlot) => Promise<AdvGameSaveRecord | undefined>
  updateMeta: (
    slot: AdvGameSaveSlot,
    meta: Partial<AdvGameRecordMeta>,
  ) => Promise<AdvGameSaveRecord | undefined>
  remove: (slot: AdvGameSaveSlot) => Promise<void>
  list: (kind?: AdvGameSaveKind) => Promise<AdvGameSaveRecord[]>
  autoSave: (
    snapshot: RuntimeSnapshot,
    options?: AutoSaveOptions,
  ) => Promise<AdvGameSaveRecord>
}

export const QUICK_SAVE_SLOT: AdvGameSaveSlot = Object.freeze({ kind: 'quick' })

export function createManualSaveSlot(index: number): AdvGameSaveSlot {
  assertSlotIndex(index)
  return { kind: 'manual', index }
}

export function createAutoSaveSlot(index: number): AdvGameSaveSlot {
  assertSlotIndex(index)
  return { kind: 'auto', index }
}

function assertSlotIndex(index: number): void {
  if (!Number.isInteger(index) || index < 1)
    throw new TypeError('ADV_GAME_SAVE_INVALID_SLOT: Slot index must be a positive integer')
}

function slotId(slot: AdvGameSaveSlot): string {
  if (slot.kind === 'quick')
    return 'quick'
  assertSlotIndex(slot.index)
  return slot.kind === 'manual' ? slot.index.toString() : `auto:${slot.index}`
}

function parseSlotId(id: string): AdvGameSaveSlot | undefined {
  if (id === 'quick')
    return QUICK_SAVE_SLOT
  if (/^[1-9]\d*$/.test(id))
    return createManualSaveSlot(Number(id))
  const auto = /^auto:([1-9]\d*)$/.exec(id)
  return auto ? createAutoSaveSlot(Number(auto[1])) : undefined
}

function readMetadata(metadata: JsonObject | undefined, fallback: number): AdvGameRecordMeta {
  return {
    createdAt: typeof metadata?.createdAt === 'number' ? metadata.createdAt : fallback,
    thumbnail: typeof metadata?.thumbnail === 'string' ? metadata.thumbnail : undefined,
    memo: typeof metadata?.memo === 'string' ? metadata.memo : undefined,
  }
}

function mergeMetadata(
  previous: JsonObject | undefined,
  patch: Partial<AdvGameRecordMeta>,
  timestamp: number,
): JsonObject {
  const metadata: JsonObject = {
    ...previous,
    createdAt: patch.createdAt ?? previous?.createdAt ?? timestamp,
  }
  if (patch.thumbnail !== undefined)
    metadata.thumbnail = patch.thumbnail
  if (patch.memo !== undefined)
    metadata.memo = patch.memo
  return metadata
}

// Two fast commands may finish in the same millisecond. Keep rotation and
// thumbnail comparisons deterministic even with a coarse browser clock.
function nextTimestamp(timestamp: number, after?: number): number {
  if (!Number.isFinite(timestamp))
    throw new TypeError('ADV_GAME_SAVE_INVALID_TIME: now() must return a finite number')
  return after !== undefined && timestamp <= after ? after + 1 : timestamp
}

export function shouldCreateAutoSave(entry: Readonly<RuntimeTraceEntry>): boolean {
  if (entry.status === 'error' || entry.status === 'idle')
    return false
  if (entry.command === 'restore' || entry.command === 'back' || entry.command === 'forward')
    return false
  return entry.command === 'start'
    || entry.command === 'go'
    || entry.command === 'choose'
    || entry.command === 'complete-activity'
    || entry.from.chapterId !== entry.to.chapterId
    || entry.status === 'waiting-choice'
    || entry.status === 'waiting-activity'
    || entry.status === 'ended'
}

export function createGameSaveController(
  options: CreateGameSaveControllerOptions,
): GameSaveController {
  const now = options.now ?? Date.now
  let writes: Promise<void> = Promise.resolve()

  const toGameRecord = (
    record: RuntimeSaveRecord,
    slot: AdvGameSaveSlot,
  ): AdvGameSaveRecord => ({
    slot,
    snapshot: record.snapshot,
    meta: readMetadata(record.metadata, record.updatedAt),
    updatedAt: record.updatedAt,
  })

  const { storage } = options

  function toSummary(record: RuntimeSaveRecord | RuntimeSaveSummary, slot: AdvGameSaveSlot): AdvGameSaveSummary {
    return {
      slot,
      cursor: 'snapshot' in record ? record.snapshot.state.cursor : record.cursor,
      meta: readMetadata(record.metadata, record.updatedAt),
      updatedAt: record.updatedAt,
    }
  }

  function getHeader(id: string) {
    return storage.index ? storage.index.get(id) : storage.get(id)
  }

  async function summary(slot: AdvGameSaveSlot) {
    const record = await getHeader(slotId(slot))
    return record && toSummary(record, slot)
  }

  async function listSummaries(kind?: AdvGameSaveKind) {
    const records = storage.index
      ? await storage.index.list(kind === 'auto' ? 'auto:' : undefined)
      : await storage.list()
    return records.flatMap((record) => {
      const slot = parseSlotId(record.id)
      return slot && (!kind || slot.kind === kind) ? [toSummary(record, slot)] : []
    })
  }

  async function updateSummary(slot: AdvGameSaveSlot, meta: Partial<AdvGameRecordMeta>, expectedUpdatedAt: number) {
    const id = slotId(slot)
    if (storage.index) {
      const patch: JsonObject = {}
      if (meta.createdAt !== undefined)
        patch.createdAt = meta.createdAt
      if (meta.thumbnail !== undefined)
        patch.thumbnail = meta.thumbnail
      if (meta.memo !== undefined)
        patch.memo = meta.memo
      const updated = await storage.index.updateMetadata(id, patch, expectedUpdatedAt)
      return updated && toSummary(updated, slot)
    }
    const previous = await storage.get(id)
    if (!previous || previous.updatedAt !== expectedUpdatedAt)
      return undefined
    const record = { ...previous, metadata: mergeMetadata(previous.metadata, meta, previous.updatedAt) }
    await storage.set(record)
    return toSummary(record, slot)
  }

  async function read(slot: AdvGameSaveSlot) {
    const record = await storage.get(slotId(slot))
    return record ? toGameRecord(record, slot) : undefined
  }

  async function save(
    slot: AdvGameSaveSlot,
    snapshot: RuntimeSnapshot,
    meta: Partial<AdvGameRecordMeta> = {},
    after?: number,
  ) {
    const id = slotId(slot)
    const previous = await getHeader(id)
    const updatedAt = nextTimestamp(now(), after ?? previous?.updatedAt)
    const previousMetadata = previous?.metadata ? { ...previous.metadata } : undefined
    if (previousMetadata)
      delete previousMetadata.thumbnail
    const metadata = mergeMetadata(previousMetadata, meta, updatedAt)
    const record = {
      id,
      snapshot,
      metadata,
      updatedAt,
    }
    await storage.set(record)
    return toGameRecord(record, slot)
  }

  async function updateMeta(slot: AdvGameSaveSlot, meta: Partial<AdvGameRecordMeta>) {
    const id = slotId(slot)
    const previous = await storage.get(id)
    if (!previous)
      return undefined
    const updatedAt = nextTimestamp(now(), previous.updatedAt)
    const record = {
      ...previous,
      metadata: mergeMetadata(previous.metadata, meta, previous.updatedAt),
      updatedAt,
    }
    await storage.set(record)
    return toGameRecord(record, slot)
  }

  async function list(kind?: AdvGameSaveKind) {
    const records = await storage.list()
    return records.flatMap((record) => {
      const slot = parseSlotId(record.id)
      if (!slot || (kind && slot.kind !== kind))
        return []
      return [toGameRecord(record, slot)]
    })
  }

  async function writeAutoSave(snapshot: RuntimeSnapshot, options: AutoSaveOptions) {
    const slots = options.slots ?? AUTO_SAVE_SLOT_COUNT
    assertSlotIndex(slots)
    const records = await listSummaries('auto')
    const occupied = new Set(records.map(record => record.slot.kind === 'auto' ? record.slot.index : 0))
    let slot = Array.from({ length: slots }, (_, index) => index + 1)
      .find(index => !occupied.has(index))
    if (!slot) {
      const oldest = records
        .filter(record => record.slot.kind === 'auto' && record.slot.index <= slots)
        .sort((left, right) => left.updatedAt - right.updatedAt)[0]
      slot = oldest?.slot.kind === 'auto' ? oldest.slot.index : 1
    }
    const latest = records.reduce<number | undefined>((time, record) =>
      time === undefined || time < record.updatedAt ? record.updatedAt : time, undefined)
    return save(createAutoSaveSlot(slot), snapshot, options.meta, latest)
  }

  // Separate read/modify/write calls must not interleave on the same controller,
  // including when an older adapter falls back to writing complete records.
  function enqueue<T>(write: () => Promise<T>) {
    const operation = writes.then(write)
    writes = operation.then(() => undefined, () => undefined)
    return operation
  }

  return {
    summary,
    listSummaries,
    read,
    list,
    updateSummary: (slot, meta, expected) => enqueue(() => updateSummary(slot, meta, expected)),
    save: (slot, snapshot, meta) => enqueue(() => save(slot, snapshot, meta)),
    updateMeta: (slot, meta) => enqueue(() => updateMeta(slot, meta)),
    remove: slot => enqueue(() => storage.remove(slotId(slot))),
    autoSave: (snapshot, options = {}) => enqueue(() => writeAutoSave(snapshot, options)),
  }
}
