import { createAdvRuntime } from '@advjs/runtime'
import { expect, it } from 'vitest'
import { compileMarkdownProgram, hashRuntimeProgram, migrateStoryText, restartStorySnapshot } from '../../../packages/core/src/compiler'

async function compile(line: string, label: string) {
  const result = await compileMarkdownProgram({
    id: 'letter',
    chapters: [{ id: 'tram', content: `@小云\n${line}\n\n- [${label}](#arrival)\n\n## 终点 {#arrival}\n\n> 到站了。` }],
  })
  expect(result.program, JSON.stringify(result.diagnostics)).toBeDefined()
  return result.program!
}

it('preserves history across editorial changes and leaves both the original and backup untouched', async () => {
  const previous = await compile('你好', '坐车')
  const current = await compile('你好呀', '上车')
  const game = createAdvRuntime({ program: previous })
  await game.start()
  await game.next()
  const saved = game.snapshot()
  const before = JSON.stringify(saved)
  const updated = createAdvRuntime({ program: current })
  expect(() => updated.restore(saved)).toThrow()
  const { migrated, backup } = await migrateStoryText(saved, previous, current)
  updated.restore(migrated)
  expect(updated.state.status).toBe('waiting-choice')
  updated.back()
  expect(updated.current?.data?.text).toBe('你好呀')
  game.restore(backup)
  expect(JSON.stringify(saved)).toBe(before)
  expect(backup).toEqual(saved)
  expect(backup).not.toBe(saved)
})

it('rejects changed behavior, stale program identities and unrelated saves', async () => {
  const previous = await compile('你好', '坐车')
  const game = createAdvRuntime({ program: previous })
  await game.start()
  const saved = game.snapshot()
  const current = structuredClone(previous)
  current.chapters.tram.nodes[current.entry.nodeId].actions = [{ type: 'variables/set', args: { key: 'x', value: 1 } }]
  await expect(migrateStoryText(saved, previous, current)).rejects.toThrow(/recorded hash/)
  const { hash, ...body } = current
  current.hash = await hashRuntimeProgram(body)
  expect(current.hash).not.toBe(hash)
  await expect(migrateStoryText(saved, previous, current)).rejects.toThrow(/differ beyond/)
  await expect(migrateStoryText({}, previous, previous)).rejects.toThrow()
})

it('restarts at an approved anchor with only the declared variables and no obsolete history', async () => {
  const previous = await compile('你好', '坐车')
  const { program } = await compileMarkdownProgram({
    id: 'letter',
    chapters: [{ id: 'new', content: '## 新站 {#platform}\n\n> 换乘。\n\n> 到站。' }],
  })
  const game = createAdvRuntime({ program: previous, initialVariables: { oldScore: 2, removed: true } })
  await game.start()
  await game.next()
  const save = game.snapshot()
  const rule = {
    fromHash: previous.hash,
    toHash: program!.hash,
    fromChapter: 'tram',
    anchor: { chapterId: 'new', nodeId: 'platform' },
    transfer: { oldScore: 'score' },
    types: { score: 'number' as const },
    defaults: { name: '小云' },
  }
  const { backup, migrated } = await restartStorySnapshot(save, previous, program!, rule)
  const next = createAdvRuntime({ program: program! })
  next.restore(migrated)
  expect(next.current?.data?.text).toBe('换乘。')
  expect(next.state.variables).toEqual({ score: 2, name: '小云' })
  expect(migrated.checkpoints).toHaveLength(0)
  expect(backup).toEqual(save)
  await expect(restartStorySnapshot(save, previous, program!, { ...rule, types: {} })).rejects.toThrow(/missing.*type.*score/i)
  await expect(restartStorySnapshot(save, previous, program!, { ...rule, types: { score: 'string' } })).rejects.toThrow(/type/)
  await expect(restartStorySnapshot(save, previous, program!, { ...rule, fromHash: 'other' })).rejects.toThrow()
  await expect(restartStorySnapshot(save, previous, program!, { ...rule, fromChapter: 'other' })).rejects.toThrow()
  await expect(restartStorySnapshot(save, previous, program!, { ...rule, transfer: { absent: 'score' } })).rejects.toThrow()
})

it('checks transferred types before a later numeric action, and only defaults optional sources', async () => {
  const previous = await compile('前站', '上车')
  const { program } = await compileMarkdownProgram({
    id: 'letter',
    chapters: [{ id: 'next', content: '## 换乘 {#platform}\n\n> 稍等。\n\n> 出发。' }],
  })
  const target = program!
  const first = target.chapters.next.nodes.platform.next!
  const after = target.chapters.next.nodes[first.nodeId].next!
  target.chapters.next.nodes[after.nodeId].actions = [{ type: 'variables/increment', args: { key: 'score' } }]
  const { hash: _, ...body } = target
  target.hash = await hashRuntimeProgram(body)
  const rule = {
    fromHash: previous.hash,
    toHash: target.hash,
    fromChapter: 'tram',
    anchor: { chapterId: 'next', nodeId: 'platform' },
    transfer: { oldScore: 'score' },
    defaults: { score: 0 },
  }
  const old = async (variables: Record<string, string | number>) => {
    const runtime = createAdvRuntime({ program: previous, initialVariables: variables })
    await runtime.start()
    return runtime.snapshot()
  }
  await expect(restartStorySnapshot(await old({ oldScore: '2' }), previous, target, rule)).rejects.toThrow(/type/)
  const early = await old({})
  await expect(restartStorySnapshot(early, previous, target, rule)).rejects.toThrow(/transfer/)
  await expect(restartStorySnapshot(early, previous, target, { ...rule, optional: ['oldScore'], defaults: {} })).rejects.toThrow(/default/)
  for (const [save, expected] of [[early, 1], [await old({ oldScore: 2 }), 3]] as const) {
    const result = await restartStorySnapshot(save, previous, target, { ...rule, optional: ['oldScore'] })
    const restored = createAdvRuntime({ program: target })
    restored.restore(result.migrated)
    await restored.next()
    expect(restored.state.variables.score).toBe(expected)
  }
})
