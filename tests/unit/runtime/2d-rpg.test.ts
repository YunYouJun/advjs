import type { RuntimeProgram } from '@advjs/types'
import type { Point, Signal } from '../../../examples/2d-rpg/src/map'
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { compileHarbor } from '../../../examples/2d-rpg/compile'
import { approach, near, places, route, spawn, step, tile } from '../../../examples/2d-rpg/src/map'
import { openQuest } from '../../../examples/2d-rpg/src/quest'
import { fresh, readProgress } from '../../../examples/2d-rpg/src/save'
import { createWalker } from '../../../examples/2d-rpg/src/walker'

const source = new URL('../../../examples/2d-rpg/src/harbor.adv.md', import.meta.url)
let program: RuntimeProgram
beforeAll(async () => {
  program = await compileHarbor(await readFile(source, 'utf8'))
})

async function begin() {
  const quest = await openQuest(program)
  expect(quest.frame()).toMatchObject({ kind: 'dialog', speaker: '阿汐' })
  await quest.next()
  expect(quest.frame()).toMatchObject({ kind: 'choice', options: [{ id: 'guide' }, { id: 'later' }] })
  return quest
}

describe('harbor RPG host', () => {
  it('resumes the choice and leaves without requesting a signal', async () => {
    const initial = await begin()
    const saved = readProgress(JSON.stringify({ ...fresh(), story: initial.snapshot() }))
    const quest = await openQuest(program, saved.story)
    await quest.choose('later')
    expect(quest.frame()).toMatchObject({ kind: 'dialog', text: expect.stringContaining('等你') })
    await quest.next()
    expect(quest.frame()).toEqual({ kind: 'end' })
    expect(quest.snapshot().state.variables.signal).toBe('')
  })

  it.each<[Signal, string]>([['lamp', '灯光'], ['bell', '钟声']])('saves a pending %s activity and consumes its result once', async (signal, line) => {
    const quest = await begin()
    await quest.choose('guide')
    await quest.next()
    const frame = quest.frame()
    if (frame.kind !== 'explore')
      throw new Error('Expected an activity')

    const saved = readProgress(JSON.stringify({ position: approach[signal], signal: null, story: quest.snapshot() }))
    const restored = await openQuest(program, saved.story)
    expect(restored.frame()).toEqual(frame)
    expect(await restored.signal('stale', signal, saved.position)).toBe(false)
    expect(await restored.signal(frame.requestId, signal, spawn)).toBe(false)
    expect(restored.frame()).toEqual(frame)
    const complete = () => restored.signal(frame.requestId, signal, saved.position)
    expect(await Promise.all([complete(), complete()])).toEqual([true, false])
    expect(restored.frame()).toMatchObject({ kind: 'dialog', text: expect.stringContaining(line) })

    const final = await openQuest(program, restored.snapshot())
    expect(final.frame()).toEqual(restored.frame())
    await final.next()
    expect(final.frame()).toEqual({ kind: 'end' })
    expect(final.snapshot().state.variables.signal).toBe(signal)
    expect(await final.signal(frame.requestId, signal, saved.position)).toBe(false)
  })

  it('rejects stale programs, unknown activities and invalid map saves', async () => {
    const quest = await begin()
    await quest.choose('guide')
    await quest.next()
    const stale = quest.snapshot()
    stale.program.hash = 'outdated'
    await expect(openQuest(program, stale)).rejects.toThrow()
    const unknown = quest.snapshot()
    unknown.state.pendingActivity!.input.voyage = 'unknown'
    await expect(async () => (await openQuest(program, unknown)).frame()).rejects.toThrow()
    expect(readProgress(null)).toEqual(fresh())
    expect(() => readProgress('bad json')).toThrow()
    expect(() => readProgress(JSON.stringify({ ...fresh(), position: { x: 234, y: 16 } }))).toThrow()
    expect(() => readProgress(JSON.stringify({ ...fresh(), signal: 'bad' }))).toThrow()
  })

  it('finishes the current step when a held key is released between tiles', () => {
    const walker = createWalker(spawn)
    walker.keyDown('KeyD')
    walker.tick(0.12)
    walker.tick(0.05)
    expect(walker.player.x).toBeGreaterThan(spawn.x + step)
    walker.keyUp('KeyD')
    walker.tick(0.1)
    expect(walker.player.x).toBe(spawn.x + 2 * step)
    expect(walker.tick(0.1)).toBe(false)
  })

  it('snaps taps to the walking grid and preserves the active route on a miss', () => {
    const walker = createWalker(spawn)
    expect(walker.walkTo({ x: 377, y: 161 })).toEqual(approach.lamp)
    expect(walker.trail).toEqual(route(spawn, approach.lamp))
    expect(walker.walkTo({ x: 305, y: 230 })).toBeUndefined()
    expect(walker.trail.at(-1)).toEqual(approach.lamp)
    walker.tick(0.12)
    expect(walker.trail).toEqual(route(spawn, approach.lamp).slice(1))
    walker.walkTo(approach.bell)
    expect(walker.trail.at(-1)).toEqual(approach.bell)
    walker.keyDown('KeyD')
    expect(walker.trail).toHaveLength(0)
    walker.stop()
    expect(walker.walkTo(walker.position)).toEqual(walker.position)
    expect(walker.trail).toHaveLength(0)
  })

  it('keeps movement on connected land and clears held input on pause', () => {
    expect(near(spawn, 'keeper')).toBe(true)
    expect(tile(places.keeper)).toBeUndefined()
    expect(route(spawn, { x: 70, y: 0 })).toEqual([])
    let from: Point = spawn
    for (const key of ['lamp', 'bell', 'keeper'] as const) {
      const path = route(from, approach[key])
      expect(path.at(-1)).toEqual(approach[key])
      for (const next of path) {
        expect(tile(next)).toBeDefined()
        expect(Math.hypot(next.x - from.x, next.y - from.y)).toBe(step)
        from = next
      }
      expect(near(from, key)).toBe(true)
    }
    const walker = createWalker(spawn)
    walker.keyDown('KeyD')
    walker.tick(0.03)
    walker.stop()
    expect(walker.tick(0.1)).toBe(false)
    expect(walker.player).toEqual(spawn)
    walker.walkTo(approach.bell)
    for (let i = 0; i < 200; i++)
      walker.tick(1 / 60)
    expect(walker.position).toEqual(approach.bell)
  })
})
