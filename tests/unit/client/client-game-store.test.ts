// @vitest-environment jsdom

import type { AdvGameRecord } from '../../../packages/client/stores/useAdvStore'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { createManualSaveSlot } from '../../../packages/client/runtime/saves'
import { useGameStore } from '../../../packages/client/stores/useGameStore'

function snapshot(programId: string): AdvGameRecord {
  return {
    schemaVersion: 2,
    program: { id: programId, hash: `${programId}-v1` },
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
  }
}

describe('client game record store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('isolates the same save slot by game namespace while preserving the legacy default', async () => {
    const store = useGameStore()
    const slot = createManualSaveSlot(1)

    await store.save(slot, snapshot('default-game'))

    store.setRecordNamespace('pominis:alpha')
    expect(await store.read(slot)).toBeUndefined()
    await store.save(slot, snapshot('alpha-game'))

    store.setRecordNamespace('pominis:beta')
    expect(await store.read(slot)).toBeUndefined()
    await store.save(slot, snapshot('beta-game'))

    store.setRecordNamespace('pominis:alpha')
    expect((await store.read(slot))?.snapshot.program.id).toBe('alpha-game')

    store.setRecordNamespace()
    expect((await store.read(slot))?.snapshot.program.id).toBe('default-game')
    expect((await store.listSummaries()).map(summary => summary.slot)).toEqual([slot])
    expect((await store.list()).map(record => record.snapshot.program.id)).toEqual(['default-game'])
    const keys = Object.keys(localStorage)
    expect(keys.filter(key => key.includes('::body:'))).toHaveLength(3)
    expect(keys.filter(key => !key.includes('::body:')).sort()).toEqual([
      'advjs:records:1',
      'advjs:records:pominis%3Aalpha:1',
      'advjs:records:pominis%3Abeta:1',
    ])
  })

  it('retains a queued restore only within the same game namespace', () => {
    const store = useGameStore()
    store.setRecordNamespace('alpha')
    const pending = snapshot('alpha-game')
    store.pendingRestore = pending
    store.setRecordNamespace('alpha')
    expect(store.pendingRestore).toBe(pending)
    store.setRecordNamespace('beta')
    expect(store.pendingRestore).toBeUndefined()
    store.pendingRestore = snapshot('beta-game')
    store.setRecordNamespace()
    expect(store.pendingRestore).toBeUndefined()
  })
})
