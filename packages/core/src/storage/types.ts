import type { JsonObject, RuntimeAddress, RuntimeSnapshot } from '@advjs/types'

export interface RuntimeSaveRecord {
  id: string
  snapshot: RuntimeSnapshot
  metadata?: JsonObject
  updatedAt: number
}

export interface RuntimeSaveSummary extends Omit<RuntimeSaveRecord, 'snapshot'> {
  cursor: RuntimeAddress
}

/** Optional fast path for adapters that can avoid fetching the snapshot. */
export interface RuntimeSaveIndex {
  get: (id: string) => Promise<RuntimeSaveSummary | undefined>
  list: (idPrefix?: string) => Promise<RuntimeSaveSummary[]>
  /** Merge fields only if the save timestamp still matches. Do not advance it. */
  updateMetadata: (id: string, patch: JsonObject, expectedUpdatedAt: number) => Promise<RuntimeSaveSummary | undefined>
}

export interface RuntimeStorage {
  readonly index?: RuntimeSaveIndex
  list: () => Promise<RuntimeSaveRecord[]>
  get: (id: string) => Promise<RuntimeSaveRecord | undefined>
  set: (record: RuntimeSaveRecord) => Promise<void>
  remove: (id: string) => Promise<void>
}
