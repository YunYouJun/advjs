import type { RuntimeProgram, RuntimeSnapshot } from '@advjs/types'
import type { Point, Signal } from '../../../examples/2d-rpg/src/map'
import { readFile } from 'node:fs/promises'
import { visibleRuntimeChoices } from '@advjs/core/runtime'
import { beforeAll, describe, expect, it } from 'vitest'
import { compileDelivery, compileHarbor } from '../../../examples/2d-rpg/compile'
import { letterSnapshot, openLetter, rereadLetter } from '../../../examples/2d-rpg/src/letter'
import { approach, near, places, route, spawn, step, tile } from '../../../examples/2d-rpg/src/map'
import { openQuest } from '../../../examples/2d-rpg/src/quest'
import { fresh, readProgress } from '../../../examples/2d-rpg/src/save'
import { createWalker } from '../../../examples/2d-rpg/src/walker'

const source = new URL('../../../examples/2d-rpg/src/harbor.adv.md', import.meta.url)
let program: RuntimeProgram
let original: RuntimeProgram
let delivery: RuntimeProgram
beforeAll(async () => {
  program = await compileHarbor(await readFile(source, 'utf8'))
  original = await compileHarbor(await readFile(new URL('../../fixtures/harbor/v1.adv.md', import.meta.url), 'utf8'))
  delivery = await compileDelivery(await readFile(new URL('./delivery.adv.md', source), 'utf8'))
})

async function begin() {
  const quest = await openQuest(program)
  expect(quest.frame()).toMatchObject({ kind: 'dialog', speaker: '阿汐' })
  await quest.next()
  expect(quest.frame()).toMatchObject({ kind: 'choice', options: [{ id: 'guide' }, { id: 'later' }] })
  return quest
}

describe('the letter at the window', () => {
  it('keeps repeated readings inside the shared save budget without losing the clue or cursor', async () => {
    const route = await rereadLetter(delivery, 'lamp')
    for (let i = 0; i < 23; i++) {
      for (const id of ['inspect-postcard', 'remember-postcard', 'reread-letter']) {
        while (route.state.status === 'playing')
          await route.next()
        await route.choose(id)
        letterSnapshot(route)
      }
    }
    expect(route.state.choices.length).toBeLessThan(64)
    const raw = JSON.stringify({ signal: 'lamp', position: approach.lamp, mail: { snapshot: letterSnapshot(route), open: true } })
    const loaded = await openLetter(delivery, 'lamp', readProgress(raw).mail?.snapshot)
    expect(loaded.state).toEqual(route.state)
    expect(loaded.state.variables).toMatchObject({ readCount: 23, signal: 'lamp', clueFound: true })
  })

  it.each(['lamp', 'bell'] as const)('keeps both Starter endings reachable after %s', async (signal) => {
    const route = await openLetter(delivery, signal)
    const lamp = signal === 'lamp'
    expect(route.current?.data?.text).toContain(lamp ? '小灯' : '船舷')
    await expect(openLetter(delivery, lamp ? 'bell' : 'lamp', route.snapshot())).rejects.toThrow()
    async function choose(id: string) {
      while (route.state.status === 'playing')
        await route.next()
      expect(route.state.status).toBe('waiting-choice')
      expect(visibleRuntimeChoices(route.current?.data, route.state).map(option => option.id)).toContain(id)
      await route.choose(id)
    }
    await choose('deliver')
    expect(route.current?.data?.text).toContain('「云乐」小蓝印')
    await route.next()
    expect(route.current?.data?.text).toContain(lamp ? '两颗星' : '敲门')
    await choose('read-letter')
    expect(route.state.cursor.chapterId).toBe('letter')
    expect(route.current?.data?.text).toContain('替明天的我保存一点今天的光')
    await choose('read-faint-writing')
    await choose('finish-reading')
    while (route.state.status === 'playing')
      await route.next()
    expect(visibleRuntimeChoices(route.current?.data, route.state).map(choice => choice.id)).toEqual(['reread-letter', 'keep-letter'])
    const progress = readProgress(JSON.stringify({ position: approach[signal], signal, mail: { snapshot: route.snapshot(), open: true } }))
    const deferred = await openLetter(delivery, signal, progress.mail?.snapshot)
    expect(deferred.state).toEqual(route.state)
    expect(deferred.timeline()).toEqual(route.timeline())
    await deferred.choose('keep-letter')
    while (deferred.state.status === 'playing')
      await deferred.next()
    expect(deferred.state.status).toBe('ended')
    expect(deferred.state.variables.ending).toBe('keep-letter')
    expect(deferred.current?.data?.text).toContain('留一封未拆的信')

    await choose('reread-letter')
    await choose('inspect-postcard')
    expect(route.current?.data?.text).toContain('邮戳没有城市名')
    await choose('remember-postcard')
    await choose('understand-letter')
    await choose('confirm-letter')
    await choose('understand-letter')
    await choose('send-light')
    while (route.state.status === 'playing')
      await route.next()
    expect(route.state.status).toBe('ended')
    expect(route.state.variables).toMatchObject({ ending: 'send-light', clueFound: true, readCount: 2, signal })
    expect(route.current?.data?.text).toContain('把光寄回明天')
    expect(route.state.variables.echo).toContain(lamp ? '碎金' : '笃、笃')
    expect(route.state.variables.echo).toBe(deferred.state.variables.echo)
    const reread = await rereadLetter(delivery, signal)
    expect(reread.state.cursor.chapterId).toBe('letter')
    expect(reread.state.variables).toMatchObject({ clueFound: false, readCount: 0, ending: '', signal, echo: route.state.variables.echo })
  })
})

describe('harbor RPG host', () => {
  it('only migrates the published program pair, whose execution graphs differ solely in dialogue', async () => {
    function graph(input: RuntimeProgram) {
      const copy = structuredClone(input)
      copy.hash = ''
      for (const node of Object.values(copy.chapters.pier.nodes)) {
        if (node.kind === 'dialog' && node.data)
          delete node.data.text
      }
      return copy
    }
    expect(original.hash).not.toBe(program.hash)
    expect(graph(original)).toEqual(graph(program))
    const v1 = (await openQuest(original)).snapshot()
    await expect(openQuest({ ...program, hash: 'future' }, v1)).rejects.toThrow()
    await expect(openQuest(program, { ...v1, program: { id: 'other', hash: original.hash } })).rejects.toThrow()
    v1.state.cursor.nodeId = 'unknown'
    await expect(openQuest(program, v1)).rejects.toThrow()
  })

  it('preserves the exact cursor, choices and outstanding request across the prequel release', async () => {
    async function upgrade(before: RuntimeSnapshot) {
      const restored = await openQuest(program, before)
      expect(restored.snapshot().state).toEqual(before.state)
      expect(restored.snapshot().program.hash).toBe(program.hash)
      expect(before.program.hash).toBe(original.hash)
      return restored
    }

    const v1 = await openQuest(original)
    await upgrade(v1.snapshot())
    await v1.next()
    const choice = v1.snapshot()
    await upgrade(choice)
    await v1.choose('later')
    await upgrade(v1.snapshot())
    const guide = await openQuest(original, choice)
    await guide.choose('guide')
    await upgrade(guide.snapshot())
    await guide.next()
    const pending = guide.snapshot()
    const request = pending.state.pendingActivity!
    for (const signal of ['lamp', 'bell'] as const) {
      const active = await upgrade(pending)
      expect(await active.signal(request.id, signal, approach[signal])).toBe(true)
      expect(await active.signal(request.id, signal, approach[signal])).toBe(false)
      const result = await openQuest(original, pending)
      await result.signal(request.id, signal, approach[signal])
      expect((await upgrade(result.snapshot())).frame()).toEqual(active.frame())
    }
  })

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
