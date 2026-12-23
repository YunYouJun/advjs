import type { RuntimeSaveRecord } from '../../../packages/core/src/storage'
import { describe, expect, it } from 'vitest'
import { createBrowserRuntimeStorage } from '../../../packages/client/runtime/storage'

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
    expect(JSON.parse(webStorage.getItem(key)!)).toEqual(input)
    state.variables.story = '剧情'.repeat(20000)
    await storage.set(input)
    expect(JSON.parse(webStorage.getItem(key)!).snapshot).toMatch(/^zlib-v1:/)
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
    expect(JSON.parse(webStorage.getItem('advjs:runtime-save:quick')!)).toEqual(small)
    expect(webStorage.getItem('advjs:runtime-save:auto%3A1')!.length).toBeLessThan(10000)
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
