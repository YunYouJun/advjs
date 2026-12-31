import type { RuntimeSaveRecord } from '../../../packages/core/src/storage'
import { strFromU8, strToU8, zlibSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { createAutoSaveSlot, createGameSaveController, createManualSaveSlot } from '../../../packages/client/runtime/saves'
import { createBrowserRuntimeStorage } from '../../../packages/client/runtime/storage'

const prefix = 'advjs:runtime-save:'

function bodyKey(storage: Storage, id: string) {
  const key = encodeURIComponent(id)
  const index = JSON.parse(storage.getItem(prefix + key)!)
  return `${prefix}:body:${key}:${index.body}`
}

class MemoryWebStorage implements Storage {
  private readonly values = new Map<string, string>()

  get length() {
    return this.values.size
  }

  clear(): void {
    this.values.clear()
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

function record(id: string, updatedAt: number): RuntimeSaveRecord {
  return {
    id,
    snapshot: {
      schemaVersion: 2,
      program: { id: 'browser', hash: 'browser-v1' },
      state: {
        status: 'playing',
        cursor: { chapterId: 'chapter-1', nodeId: 'line' },
        variables: {},
        stage: { background: '', audio: { bgm: null, ambience: {} }, cg: '', tachies: {} },
        choices: [],
        visited: [],
      },
      checkpoints: [],
      createdAt: 1,
    },
    metadata: { slot: id },
    updatedAt,
  }
}

describe('browser runtime storage', () => {
  it('implements the shared clone-safe storage contract', async () => {
    const webStorage = new MemoryWebStorage()
    const storage = createBrowserRuntimeStorage({ storage: webStorage, prefix: 'test:' })
    const input = record('slot-a', 1)
    await storage.set(input)
    input.metadata!.slot = 'mutated'
    await storage.set(record('slot-b', 3))
    await storage.set(record('slot-c', 2))

    expect((await storage.list()).map(item => item.id)).toEqual(['slot-b', 'slot-c', 'slot-a'])
    const read = await storage.get('slot-a')
    expect(read?.metadata).toEqual({ slot: 'slot-a' })
    read!.snapshot.state.variables.changed = true
    expect((await storage.get('slot-a'))?.snapshot.state.variables).toEqual({})

    await storage.remove('slot-b')
    expect(await storage.get('slot-b')).toBeUndefined()
  })

  it('compresses compact long routes and rejects out-of-range checkpoints', async () => {
    const webStorage = new MemoryWebStorage()
    const storage = createBrowserRuntimeStorage({ storage: webStorage })
    const input = record('compact', 1)
    const { state } = input.snapshot
    input.snapshot = {
      ...input.snapshot,
      schemaVersion: 3,
      checkpoints: [{ id: 'previous', createdAt: 1, state: { ...state, visited: 0, choices: 0 } }],
    }
    const key = 'advjs:runtime-save:compact'
    await storage.set(input)
    expect(JSON.parse(webStorage.getItem(key)!)).not.toHaveProperty('snapshot')
    expect(JSON.parse(webStorage.getItem(bodyKey(webStorage, input.id))!).snapshot).toEqual(input.snapshot)
    state.variables.story = '剧情'.repeat(20000)
    await storage.set(input)
    expect(JSON.parse(webStorage.getItem(bodyKey(webStorage, input.id))!).snapshot).toMatch(/^zlib-v1:/)
    const reopened = createBrowserRuntimeStorage({ storage: webStorage })
    expect(await reopened.get('compact')).toEqual(input)
    input.snapshot.checkpoints[0].state.visited = 1
    await expect(storage.set(input)).rejects.toThrow(/history/)
    expect((await reopened.get('compact'))?.snapshot.checkpoints[0].state.visited).toBe(0)
  })

  it('round trips large snapshots alongside plain saves after reopening storage', async () => {
    const webStorage = new MemoryWebStorage()
    const storage = createBrowserRuntimeStorage({ storage: webStorage })
    const small = record('quick', 1)
    const large = record('auto:1', 2)
    large.snapshot.state.variables.story = '长篇对话与回忆🌙'.repeat(20000)
    await storage.set(small)
    await storage.set(large)
    expect(JSON.parse(webStorage.getItem(bodyKey(webStorage, small.id))!).snapshot).toEqual(small.snapshot)
    expect(webStorage.getItem(bodyKey(webStorage, large.id))!.length).toBeLessThan(10000)
    const reopened = createBrowserRuntimeStorage({ storage: webStorage })
    expect(await reopened.get(large.id)).toEqual(large)
    expect(await reopened.list()).toEqual([large, small])
  })

  it('rejects malformed records before touching web storage', async () => {
    const webStorage = new MemoryWebStorage()
    const storage = createBrowserRuntimeStorage({ storage: webStorage })
    const invalid = record('bad', 1)
    Object.assign(invalid.metadata!, { value: undefined })

    await expect(storage.set(invalid)).rejects.toThrow(/ADV_RUNTIME_INVALID_SAVE_RECORD/)
    expect(webStorage.length).toBe(0)
  })
})

describe('browser save index', () => {
  it('rotates only auto slots and edits previews without fetching a single body', async () => {
    const storage = new MemoryWebStorage()
    const first = createBrowserRuntimeStorage({ storage })
    const large = record('1', 1)
    large.snapshot.state.variables.long = '对话'.repeat(75000)
    await first.set(large)
    for (let i = 1; i <= 5; i++)
      await first.set({ ...large, id: `auto:${i}`, updatedAt: i })
    const manual = createManualSaveSlot(1)
    const previous = bodyKey(storage, '1')
    const reopened = createBrowserRuntimeStorage({ storage })
    const saves = createGameSaveController({ storage: reopened, now: () => 10 })
    const get = vi.spyOn(storage, 'getItem')
    const auto = await saves.autoSave(large.snapshot)
    expect(auto.slot).toEqual(createAutoSaveSlot(1))
    expect(get.mock.calls.some(([key]) => key === `${prefix}1`)).toBe(false)
    expect(await saves.listSummaries()).toHaveLength(6)
    expect(await saves.summary(manual)).toMatchObject({ cursor: large.snapshot.state.cursor, updatedAt: 1 })
    const updated = await saves.updateSummary(manual, { thumbnail: 'preview', memo: 'saved' }, 1)
    expect(updated?.meta.memo).toBe('saved')
    expect(get.mock.calls.some(([key]) => key.includes('::body:'))).toBe(false)
    expect(bodyKey(storage, '1')).toBe(previous)
    expect(storage.length).toBe(12)
    expect(await saves.read(manual)).toMatchObject({ snapshot: large.snapshot, meta: updated?.meta })
    expect(get.mock.calls.filter(([key]) => key.includes('::body:'))).toHaveLength(1)
    expect(await saves.updateSummary(auto.slot, { thumbnail: 'stale' }, 1)).toBeUndefined()
    expect((await saves.summary(auto.slot))?.meta.thumbnail).toBeUndefined()
  })

  it.each(['plain', 'compressed'])('reads %s single-key saves and migrates only the updated slot', async (format) => {
    const storage = new MemoryWebStorage()
    const legacy = record('auto:1', 7)
    const snapshot = format === 'plain'
      ? legacy.snapshot
      : `zlib-v1:${btoa(strFromU8(zlibSync(strToU8(JSON.stringify(legacy.snapshot))), true))}`
    const key = `${prefix}auto%3A1`
    const bytes = JSON.stringify({ ...legacy, snapshot })
    storage.setItem(key, bytes)
    const adapter = createBrowserRuntimeStorage({ storage })
    expect((await adapter.index.list())[0]).toMatchObject({ id: legacy.id, cursor: legacy.snapshot.state.cursor })
    expect(await adapter.get(legacy.id)).toEqual(legacy)
    expect(storage.getItem(key)).toBe(bytes)
    await adapter.index.updateMetadata(legacy.id, { memo: 'migrated' }, 7)
    expect(storage.length).toBe(2)
    expect(await adapter.get(legacy.id)).toEqual({ ...legacy, metadata: { ...legacy.metadata, memo: 'migrated' } })
    await adapter.remove(legacy.id)
    expect(storage.length).toBe(0)
  })

  it('refreshes cached legacy summaries when another tab changes or removes a slot', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    const original = record('quick', 1)
    storage.setItem(`${prefix}quick`, JSON.stringify(original))
    const first = await adapter.index.get('quick')
    first!.cursor.nodeId = 'mutated'
    expect((await adapter.index.get('quick'))?.cursor.nodeId).toBe('line')
    original.snapshot.state.cursor.nodeId = 'new-line'
    storage.setItem(`${prefix}quick`, JSON.stringify(original))
    expect((await adapter.index.get('quick'))?.cursor.nodeId).toBe('new-line')
    storage.clear()
    expect(await adapter.index.get('quick')).toBeUndefined()
  })

  it('merges delayed thumbnail and memo writes without replacing the snapshot or other fields', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    const saves = createGameSaveController({ storage: adapter })
    await adapter.set(record('1', 7))
    const manual = createManualSaveSlot(1)
    const key = bodyKey(storage, '1')
    await Promise.all([
      saves.updateSummary(manual, { memo: 'branch' }, 7),
      saves.updateSummary(manual, { thumbnail: 'preview' }, 7),
    ])
    expect(bodyKey(storage, '1')).toBe(key)
    expect(await adapter.get('1')).toMatchObject({
      updatedAt: 7,
      metadata: { slot: '1', memo: 'branch', thumbnail: 'preview' },
    })
  })

  it('rejects an unreadable cursor before replacing an existing slot', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    await adapter.set(record('1', 1))
    const invalid = record('1', 2)
    Reflect.deleteProperty(invalid.snapshot.state, 'cursor')
    await expect(adapter.set(invalid)).rejects.toThrow()
    expect(await adapter.get('1')).toEqual(record('1', 1))
    expect(storage.length).toBe(2)
  })

  it.each(['index', 'body'])('preserves the previous record if writing the %s exceeds quota', async (phase) => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    const first = record('slot', 1)
    await adapter.set(first)
    const original = storage.setItem.bind(storage)
    vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if ((key.includes('::body:') ? 'body' : 'index') === phase)
        throw new Error('QuotaExceededError')
      original(key, value)
    })
    await expect(adapter.set(record('slot', 2))).rejects.toThrow(/QuotaExceededError/)
    expect(storage.length).toBe(2)
    expect(await adapter.get('slot')).toEqual(first)
  })

  it('rebuilds a missing or malformed index from a unique valid body and never mixes slots', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    const input = record('slot', 1)
    delete input.metadata
    await adapter.set(input)
    const key = `${prefix}slot`
    storage.removeItem(key)
    expect(await adapter.list()).toEqual([input])
    expect(storage.getItem(key)).not.toBeNull()
    storage.setItem(key, '{invalid')
    expect(await adapter.get('slot')).toEqual(input)
    const body = bodyKey(storage, 'slot')
    storage.setItem(body, JSON.stringify(record('wrong', 1)))
    await expect(adapter.get('slot')).rejects.toThrow(/another slot/)
    storage.removeItem(body)
    await expect(adapter.get('slot')).rejects.toThrow(/missing snapshot/)
  })

  it('recovers host metadata and lists intact siblings only with an explicit error handler', async () => {
    const storage = new MemoryWebStorage()
    const onIndexError = vi.fn()
    const adapter = createBrowserRuntimeStorage({ storage, backupMetadata: true, onIndexError })
    const slot = record('ok', 1)
    await adapter.set(slot)
    storage.removeItem(`${prefix}ok`)
    expect(await adapter.get('ok')).toEqual(slot)
    storage.setItem(`${prefix}bad`, '{')
    await expect(createBrowserRuntimeStorage({ storage }).index.list()).rejects.toThrow()
    expect((await adapter.index.list()).map(row => row.id)).toEqual(['ok'])
    expect(onIndexError).toHaveBeenCalledWith('bad', expect.any(Error))
    await expect(adapter.get('bad')).rejects.toThrow()
    expect(storage.getItem(`${prefix}bad`)).toBe('{')
  })

  it('rejects mismatched records and leaves newer index versions untouched', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    await adapter.set(record('slot', 1))
    const key = `${prefix}slot`
    const header = JSON.parse(storage.getItem(key)!)
    storage.setItem(key, JSON.stringify({ ...header, updatedAt: 2 }))
    await expect(adapter.get('slot')).rejects.toThrow(/disagree/)
    const future = JSON.stringify({ ...header, storageVersion: 2 })
    storage.setItem(key, future)
    await expect(adapter.index.get('slot')).rejects.toThrow(/unsupported/)
    await expect(adapter.set(record('slot', 2))).rejects.toThrow(/unsupported/)
    expect(storage.getItem(key)).toBe(future)
    expect(storage.length).toBe(2)
  })

  it('never chooses arbitrarily between orphaned bodies and deletes only the intended slot', async () => {
    const storage = new MemoryWebStorage()
    const adapter = createBrowserRuntimeStorage({ storage })
    const slot = record('space :?#', 1)
    await adapter.set(slot)
    await adapter.set(record('space :?#more', 2))
    const body = bodyKey(storage, slot.id)
    storage.setItem(`${body}-1`, storage.getItem(body)!)
    storage.removeItem(prefix + encodeURIComponent(slot.id))
    await expect(adapter.get(slot.id)).rejects.toThrow(/ambiguous/)
    const backup = adapter.backup(slot.id)
    expect(backup.header).toBeNull()
    expect(backup.bodies).toHaveLength(2)
    expect(backup.bodies.every(row => row.raw === storage.getItem(body))).toBe(true)
    expect(storage.getItem(prefix + encodeURIComponent(slot.id))).toBeNull()
    expect(() => adapter.backup('space')).toThrow(/missing slot/)
    await adapter.remove(slot.id)
    expect(storage.length).toBe(2)
    expect((await adapter.list()).map(entry => entry.id)).toEqual(['space :?#more'])
  })
})
