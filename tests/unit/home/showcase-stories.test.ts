import type { RuntimeChoice, RuntimeProgram } from '@advjs/types'
import type { AdvRuntime } from '../../../packages/core/src/runtime/headless'
import { describe, expect, it } from 'vitest'
import lost from '../../../docs/.vitepress/theme/components/home/data/stories/compiled/lost-and-found.json'
import dossier from '../../../docs/.vitepress/theme/components/showcase/stories/compiled/dossier.json'
import room from '../../../docs/.vitepress/theme/components/showcase/stories/compiled/same-room.json'
import { createAdvRuntime, runtimeConditionMatches } from '../../../packages/core/src/runtime/headless'

function open(script: typeof lost | typeof dossier | typeof room) {
  return createAdvRuntime({ program: script.program as RuntimeProgram, initialVariables: script.variables })
}

async function read(runtime: AdvRuntime) {
  while (runtime.state.status === 'playing')
    await runtime.next()
  expect(runtime.state.error).toBeUndefined()
  return (runtime.current?.data?.options ?? []) as unknown as RuntimeChoice[]
}

async function choose(runtime: AdvRuntime, label: string) {
  const choice = (await read(runtime)).find(option => option.label === label)
  expect(choice, label).toBeDefined()
  await runtime.choose(choice!.id)
}

describe('compiled exhibition stories', () => {
  it('returns the umbrella with or without inspection and can replay the waiting ending', async () => {
    const runtime = open(lost)
    const initial = runtime.snapshot()
    for (const inspect of [false, true]) {
      await runtime.start()
      if (inspect)
        await choose(runtime, '查看伞签')
      await choose(runtime, '盖章归还')
      expect(runtime.state.variables).toEqual({ umbrellaStatus: 'returned', claimant: '1997-07', waterRing: true })
      await read(runtime)
      expect(runtime.state.status).toBe('ended')
      runtime.restore(initial)
    }
    await runtime.start()
    await choose(runtime, '留在车上')
    await read(runtime)
    expect(runtime.state.variables).toEqual(lost.variables)
    expect(runtime.state.status).toBe('ended')
  })

  it('unseals both records in order and explores every reachable evidence state without a dead end', async () => {
    const runtime = open(dossier)
    const program = dossier.program as unknown as RuntimeProgram
    await runtime.start()
    expect(await read(runtime)).toHaveLength(2)
    const queue = [runtime.snapshot()]
    const visited = new Set<string>()
    let closed = false
    while (queue.length) {
      runtime.restore(queue.pop()!)
      const options = await read(runtime)
      const { cursor, variables, status } = runtime.state
      const key = JSON.stringify([cursor, variables])
      if (visited.has(key))
        continue
      visited.add(key)
      if (status === 'ended') {
        expect(variables.caseClosed).toBe(true)
        closed = true
        continue
      }
      expect(status).toBe('waiting-choice')
      const raw = program.chapters[cursor.chapterId].nodes[cursor.nodeId].data!.options as unknown as RuntimeChoice[]
      expect(raw.some(option => !option.when)).toBe(true)
      expect(options).toEqual(raw.filter(option => runtimeConditionMatches(option.when, variables)))
      const labels = options.map(option => option.label)
      expect(labels.includes('核对 23:42 站台放行记录')).toBe(variables.hasTicketStub && variables.hasPlatformLog)
      expect(labels.includes('盖上结案印章')).toBe(variables.hasKeycard)
      const snapshot = runtime.snapshot()
      for (const option of options) {
        runtime.restore(snapshot)
        await runtime.choose(option.id)
        queue.push(runtime.snapshot())
      }
    }
    expect(visited.size).toBe(6)
    expect(closed).toBe(true)
  })

  it('traverses all three eras and returns to the first summer', async () => {
    const runtime = open(room)
    const scenes = Object.values(room.program.chapters.apartment.nodes).filter(node => node.kind === 'scene')
    expect(new Set(scenes.map(node => 'data' in node && 'time' in node.data && node.data.time)))
      .toEqual(new Set(['1996 · 夏', '2008 · 秋', '2026 · 冬']))
    await runtime.start()
    const first = runtime.state.cursor
    for (const label of ['去阳台收衣服', '走到 2008 年', '轻轻走近摇篮', '走到 2026 年', '走到窗前', '回到 1996 年'])
      await choose(runtime, label)
    expect(runtime.state.cursor).toEqual(first)
    for (const scene of scenes)
      expect(runtime.state.visited).toContain(`apartment#${scene.id}`)
  })
})
