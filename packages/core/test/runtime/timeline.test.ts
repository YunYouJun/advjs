import type { RuntimeProgram, RuntimeSnapshot, RuntimeState } from '@advjs/types'
import { describe, expect, it, vi } from 'vitest'
import { createAdvRuntime, defineAdvPlugin } from '../../src/runtime'
import { validateRuntimeSaveRecord } from '../../src/storage'

const entry = { chapterId: 'loop', nodeId: 'entry' }
const choose = { chapterId: 'loop', nodeId: 'choose' }
const finish = { chapterId: 'last', nodeId: 'line' }
const program: RuntimeProgram = {
  schemaVersion: 2,
  id: 'timeline',
  hash: 'timeline',
  entry,
  requiredPlugins: {},
  chapters: {
    loop: {
      id: 'loop',
      entry: 'entry',
      order: ['entry', 'text', 'choose'],
      nodes: {
        entry: { id: 'entry', kind: 'anchor', next: { chapterId: 'loop', nodeId: 'text' } },
        text: {
          id: 'text',
          kind: 'dialog',
          data: { text: 'Again?' },
          actions: [{ type: 'variables/increment', args: { key: 'count', by: 1 } }],
          next: choose,
        },
        choose: {
          id: 'choose',
          kind: 'choices',
          data: { options: [
            { id: 'again', label: 'Again', target: entry },
            { id: 'leave', label: 'Leave', target: finish },
          ] },
        },
      },
    },
    last: {
      id: 'last',
      entry: 'line',
      order: ['line', 'end'],
      nodes: {
        line: { id: 'line', kind: 'text', next: { chapterId: 'last', nodeId: 'end' } },
        end: { id: 'end', kind: 'end' },
      },
    },
  },
}

async function play(loops: number, maxCheckpoints?: number) {
  const runtime = createAdvRuntime({ program, initialVariables: { count: 0 }, now: () => 1, maxCheckpoints })
  const states = [(await runtime.start()).state]
  for (let i = 0; i < loops; i++) {
    states.push((await runtime.next()).state)
    states.push((await runtime.choose('again')).state)
  }
  states.push((await runtime.next()).state, (await runtime.choose('leave')).state)
  await runtime.next()
  return { runtime, states }
}

describe('runtime timeline', () => {
  it('rewinds by occurrence beyond 100 stops after a JSON round trip, publishing only the destination', async () => {
    const { runtime, states } = await play(70)
    const snapshot = runtime.snapshot()
    expect(snapshot.checkpoints[1].state.stage).toBeUndefined()
    expect(snapshot.checkpoints[1].state.variables).toBeUndefined()
    expect(snapshot.checkpoints[32].state.stage).toBeDefined()
    const restored = createAdvRuntime({ program })
    restored.restore(JSON.parse(JSON.stringify(snapshot)))
    const stops = restored.timeline()
    expect(stops).toHaveLength(states.length)
    expect(new Set(stops.map(x => x.id)).size).toBe(stops.length)
    expect(stops[0].routes).toEqual(['loop#entry'])
    expect(stops[2].routes).toEqual(stops[0].routes)
    expect(stops.at(-1)?.routes).toEqual(['last#line'])
    stops[0].cursor.nodeId = 'invalid'
    stops[0].routes.splice(0)
    const publish = vi.fn()
    restored.subscribe(publish)
    const result = restored.rewind(stops[0].id)
    expect(result.state).toEqual(states[0])
    expect(result.effects.map(e => e.type)).toEqual(['runtime.back', 'audio.state'])
    expect(publish).toHaveBeenCalledTimes(1)
    expect(restored.trace().at(-1)).toMatchObject({ command: 'back', input: { checkpointId: stops[0].id } })
    expect(restored.timeline()).toEqual([])
    result.state.variables.count = -1
    expect(restored.state.variables.count).toBe(1)
    for (const expected of states.slice(1))
      expect(restored.forward().state).toEqual(expected)
    expect((await restored.next()).state).toEqual(snapshot.state)
    expect(restored.snapshot().checkpoints).toEqual(snapshot.checkpoints)
  })

  it('saves only the current path and invalidates abandoned IDs on a new choice', async () => {
    const { runtime, states } = await play(3)
    const stops = runtime.timeline()
    expect(runtime.rewind(stops[3].id).state).toEqual(states[3])
    expect(() => runtime.rewind(stops[5].id)).toThrow(/UNKNOWN_CHECKPOINT/)
    expect(runtime.state).toEqual(states[3])
    const saved = runtime.snapshot()
    expect(saved.checkpoints).toHaveLength(3)
    await runtime.choose('leave')
    expect(runtime.state.cursor).toEqual(finish)
    expect(runtime.state.choices.map(c => c.choiceId)).toEqual(['again', 'leave'])
    expect(() => runtime.forward()).toThrow(/NO_FUTURE/)
    expect(() => runtime.rewind(stops[4].id)).toThrow(/UNKNOWN_CHECKPOINT/)
    runtime.restore(saved)
    expect(() => runtime.forward()).toThrow(/NO_FUTURE/)
    expect(runtime.rewind(stops[0].id).state).toEqual(states[0])
  })

  it.each([0, 1, 36])('respects a cap of %i on creation, restore and rotation', async (limit) => {
    const { runtime, states } = await play(30, limit)
    const snapshot = runtime.snapshot()
    expect(snapshot.checkpoints).toHaveLength(limit)
    const full = (await play(30)).runtime.snapshot()
    runtime.restore(full)
    expect(runtime.timeline()).toHaveLength(limit)
    runtime.restore(JSON.parse(JSON.stringify(snapshot)))
    for (let i = 1; i <= limit; i++)
      expect(runtime.back().state).toEqual(states.at(-i))
    expect(() => runtime.back()).toThrow(/NO_CHECKPOINT/)
  })

  it('rejects incomplete bases, duplicate IDs and malformed deltas without replacing history', async () => {
    const { runtime } = await play(18)
    const original = runtime.snapshot()
    const mutate = [
      (s: RuntimeSnapshot) => { Reflect.deleteProperty(s.checkpoints[32].state, 'stage') },
      (s: RuntimeSnapshot) => { Reflect.deleteProperty(s.checkpoints[0].state, 'variables') },
      (s: RuntimeSnapshot) => { s.checkpoints[1].id = s.checkpoints[0].id },
      (s: RuntimeSnapshot) => { Object.assign(s.checkpoints[1].state, { stage: null }) },
      (s: RuntimeSnapshot) => { Object.assign(s.checkpoints[1], { routes: [1] }) },
    ]
    for (const corrupt of mutate) {
      const snapshot = structuredClone(original)
      corrupt(snapshot)
      expect(() => validateRuntimeSaveRecord({ id: 'test', updatedAt: 1, snapshot })).toThrow(/INVALID_SAVE_RECORD/)
      expect(() => runtime.restore(snapshot)).toThrow(/INVALID_SNAPSHOT/)
      expect(runtime.snapshot()).toEqual(original)
    }
  })

  it('upgrades legacy v3 stops without inventing missing history or replaying choices', async () => {
    const { runtime, states } = await play(4)
    const current = runtime.snapshot()
    const legacy: RuntimeSnapshot = {
      ...current,
      schemaVersion: 3,
      checkpoints: states.slice(-3).map((state, index) => ({
        id: `legacy-${index}`,
        createdAt: index,
        state: { ...state, visited: state.visited.length, choices: state.choices.length },
      })),
    }
    runtime.restore(legacy)
    expect(runtime.timeline()).toHaveLength(3)
    const upgraded = runtime.snapshot()
    expect(upgraded.schemaVersion).toBe(4)
    runtime.restore(JSON.parse(JSON.stringify(upgraded)))
    expect(runtime.rewind('legacy-0').state).toEqual(states.at(-3))
    expect(() => runtime.back()).toThrow(/NO_CHECKPOINT/)
    expect(runtime.forward().state).toEqual(states.at(-2))
  })

  it('preserves non-prefix histories before and after a plugin replaces them', async () => {
    const plugin = defineAdvPlugin({
      name: 'custom',
      version: '1.0.0',
      actions: {
        clear({ state }) {
          state.visited = []
          state.choices = []
        },
      },
    })
    const script = structuredClone(program)
    script.chapters.last.nodes.line.actions = [{ type: 'custom/clear' }]
    const runtime = createAdvRuntime({ program: script, plugins: [plugin] })
    const before: RuntimeState[] = [(await runtime.start()).state, (await runtime.next()).state]
    await runtime.choose('leave')
    const final = runtime.state
    runtime.restore(JSON.parse(JSON.stringify(runtime.snapshot())))
    expect(runtime.back().state).toEqual(before[1])
    const branch = runtime.snapshot()
    expect(runtime.forward().state).toEqual(final)
    runtime.restore(branch)
    expect(runtime.back().state).toEqual(before[0])
  })
})
