import type { RuntimeSaveRecord } from '../../packages/core/src/storage'
import type { Ticket } from './ticket'
import { createBrowserRuntimeStorage } from '../../packages/client/runtime/storage'
import { names, stops } from './journey'
import { reserveRevision } from './revisions'
import { activeKey, legacyKey, parseTicket } from './ticket'

const prefix = 'advjs:star-letter:2:'

export interface Stamp {
  id: string
  revision: number | string
}

export interface Slot {
  id: string
  label: string
  updatedAt: number
  active: boolean
  unreadable?: boolean
}

function stamp(record: Pick<RuntimeSaveRecord, 'id' | 'metadata'>): Stamp {
  const revision = record.metadata?.revision
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1)
    throw new Error('车票修订号无效')
  return { id: record.id, revision }
}

function same(a: Stamp | undefined, b: Stamp | undefined) {
  return a?.id === b?.id && a?.revision === b?.revision
}

function key() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export function createWallet(storage: Storage, locks?: Pick<LockManager, 'request'>) {
  const unreadable = new Set<string>()
  const records = createBrowserRuntimeStorage({
    storage,
    prefix,
    backupMetadata: true,
    onIndexError: id => unreadable.add(id),
  })
  const owned = new Set<string>()
  const privateSlots = new Set<string>()

  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    return locks ? await locks.request(activeKey, work) : await work()
  }

  function activeId() {
    return storage.getItem(activeKey) ?? (storage.getItem(legacyKey) !== null ? 'legacy' : undefined)
  }

  async function head(): Promise<Stamp | undefined> {
    const id = activeId()
    if (!id)
      return
    if (id === 'legacy')
      return { id, revision: storage.getItem(legacyKey)! }
    try {
      const slot = await records.index.get(id)
      if (slot)
        return stamp(slot)
    }
    catch {
      // A player can still import another ticket into a fresh slot.
    }
    return { id, revision: 'unreadable' }
  }

  async function read(id = activeId()) {
    if (id === 'legacy') {
      const raw = storage.getItem(legacyKey)
      if (raw !== null)
        return { raw, stamp: { id, revision: raw } }
    }
    else if (id) {
      const row = await records.get(id)
      if (row) {
        const { version, stop, memories, post } = row.metadata!
        return { raw: JSON.stringify({ version, stop, memories, snapshot: row.snapshot, post }), stamp: stamp(row) }
      }
    }
    throw new Error('找不到车票')
  }

  async function exportFile(id: string) {
    try {
      return { raw: (await read(id)).raw, recovery: false }
    }
    catch (error) {
      if (id === 'legacy')
        throw error
      const backup = records.backup(id)
      return { raw: JSON.stringify({ format: 'star-letter-recovery-1', ...backup }), recovery: true }
    }
  }

  async function list() {
    const active = activeId()
    const items: Slot[] = []
    unreadable.clear()
    if (storage.getItem(legacyKey) !== null)
      items.push({ id: 'legacy', label: '原版车票', updatedAt: 0, active: active === 'legacy' })
    for (const summary of await records.index.list()) {
      const index = stops.findIndex(stop => stop === summary.metadata?.stop)
      items.push({ id: summary.id, label: names[index] ?? '未知车站', updatedAt: summary.updatedAt, active: summary.id === active })
    }
    for (const id of unreadable)
      items.push({ id, label: '无法读取的车票（已保留）', unreadable: true, updatedAt: 0, active: id === active })
    return items.sort((a, b) => Number(b.active) - Number(a.active) || b.updatedAt - a.updatedAt)
  }

  // The client adapter atomically swaps the body inside a slot. Hold the Web Lock
  // through the revision check and that swap. Without locks, never edit another tab's slot.
  function commit(expected: Stamp | undefined, ticket: Ticket, fork = false) {
    return exclusive(async () => {
      const current = await head()
      let conflict = !same(current, expected)
      let target: { id: string, revision: number } | undefined
      if (!fork && !conflict && current && typeof current.revision === 'number') {
        const { id, revision } = current
        const reservation = privateSlots.has(id) ? 'reserved' : locks ? await reserveRevision(id, revision, revision + 1) : 'unavailable'
        if (reservation === 'reserved')
          target = { id, revision: revision + 1 }
        conflict = reservation === 'conflict'
      }
      const { id, revision } = target ?? { id: key(), revision: 1 }
      const { snapshot, post, ...fields } = ticket
      const metadata = { ...fields, ...(post ? { post: { ...post } } : {}), revision }
      const record = { id, updatedAt: Date.now(), metadata, snapshot }
      try {
        await records.set(record)
      }
      catch (cause) {
        // Roll back only our reservation, never another writer's progress.
        if (target && !privateSlots.has(id))
          await reserveRevision(id, revision, revision - 1)
        throw cause
      }
      if (!target) {
        // Do not switch the active slot until the new ticket round-trips.
        try {
          const copy = await read(id)
          if (copy.stamp.revision !== revision || JSON.stringify(parseTicket(copy.raw)) !== JSON.stringify(ticket))
            throw new Error('新车票未能通过读回校验')
          if (!conflict)
            storage.setItem(activeKey, id)
        }
        catch (error) {
          // Only this unpublished generation is disposable. The source stays untouched.
          await records.remove(id)
          throw error
        }
        owned.add(id)
        if (!locks || await reserveRevision(id, undefined, revision) !== 'reserved')
          privateSlots.add(id)
      }
      return { conflict, stamp: { id, revision } }
    })
  }

  function activate(branch: Stamp) {
    return exclusive(async () => {
      if (!owned.has(branch.id) || !same((await read(branch.id)).stamp, branch))
        throw new Error('分支已变更')
      storage.setItem(activeKey, branch.id)
    })
  }

  return { head, read, list, exportFile, commit, activate }
}
