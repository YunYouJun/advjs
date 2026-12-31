// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearStoredRun,
  hasStoredRun,
  loadStoredRun,
  MAX_SAVED_RUN_BYTES,
  runStorageKey,
  saveStoredRun,
} from '../../../docs/.vitepress/theme/components/home/ai/storage'
import { loadStory, SKINS } from '../../../docs/.vitepress/theme/components/home/data/skins'

describe('home AI run storage and life skin', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('registers the life skin with a compiled story', async () => {
    const life = await loadStory('life')
    expect(SKINS).toContain('life')
    expect(life.id).toBe('life-sim')
    expect(life.program.entry).toEqual({ chapterId: 'birth', nodeId: 'start' })
  })

  it('saves, loads, clears runs without apiKey, and enforces the 200 KB limit', () => {
    const key = runStorageKey('life-sim', 'zh')
    const saved = saveStoredRun(key, {
      run: {
        version: 1,
        projectId: 'life-1',
        modeId: 'life-sim',
        locale: 'zh',
        seed: 123,
        files: { 'adv.config.json': '{"format":"adv-md"}' },
        segments: [],
        usage: { promptTokens: 10, completionTokens: 20, estimated: false },
      },
      snapshot: {
        version: 1,
        programId: 'life-1',
        programHash: 'hash',
        status: 'ready',
        cursor: { chapterId: 'birth', nodeId: 'start' },
        variables: { age: 0 },
        stage: { effects: [], overlayStack: [] },
        history: [],
        visited: [],
        read: [],
      } as never,
      savedAt: 1000,
    })

    expect(saved).toEqual({ saved: true, tooLarge: false })
    expect(hasStoredRun(key)).toBe(true)
    expect(loadStoredRun(key)?.run.projectId).toBe('life-1')

    const tooBig = saveStoredRun(key, {
      run: {
        version: 1,
        projectId: 'big',
        modeId: 'life-sim',
        locale: 'zh',
        seed: 1,
        files: { 'adv/big.md': 'x'.repeat(MAX_SAVED_RUN_BYTES + 1024) },
        segments: [],
        usage: { promptTokens: 0, completionTokens: 0, estimated: false },
      },
      snapshot: {} as never,
      savedAt: 2000,
    })
    expect(tooBig).toEqual({ saved: false, tooLarge: true })

    clearStoredRun(key)
    expect(hasStoredRun(key)).toBe(false)
  })
})
