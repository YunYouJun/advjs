import type { Stop } from '../../../demo/star-letter/journey'
import { createAdvRuntime } from '@advjs/runtime'
import { describe, expect, it } from 'vitest'
import { chapter, letterVariables, plugins, remember, stops } from '../../../demo/star-letter/journey'
import { parseTicket, ticketFor, ticketPath } from '../../../demo/star-letter/ticket'
import { prepareUpgrade, releases } from '../../../demo/star-letter/upgrades'
import { hashRuntimeProgram } from '../../../packages/core/src/compiler/hash'

describe('versioned travel tickets', () => {
  for (const stop of stops) {
    it(`pins both released programs for ${stop}`, async () => {
      const { program } = await chapter(stop)
      const { hash: to, ...target } = program
      expect(await hashRuntimeProgram(target)).toBe(to)
      const entries = Object.entries(releases[stop])
      expect(entries.length).toBeGreaterThan(0)
      for (const [fromHash, entry] of entries) {
        const { hash: from, ...source } = (await entry.previous()).default as typeof program
        expect(await hashRuntimeProgram(source)).toBe(from)
        expect([from, to]).toEqual([fromHash, entry.toHash])
      }
    })
  }

  it('maps old positional memories to stable keys, rejecting absent or foreign flags', async () => {
    const { program } = await chapter('book')
    const game = createAdvRuntime({ program })
    await game.start()
    const ticket = parseTicket(JSON.stringify({ version: 1, memories: [true, false], snapshot: game.snapshot() }))
    expect(ticket.memories).toEqual({ bookshop: true, promised: false })
    expect(ticketPath(ticket)).toEqual([true, false])
    expect(ticketFor([true, false], ticket.snapshot)).toEqual(ticket)
    for (const memories of [{ bookshop: true }, { bookshop: true, echo: true }, { promised: 'false', bookshop: true }])
      expect(() => parseTicket(JSON.stringify({ ...ticket, memories }))).toThrow()
    expect(() => parseTicket(JSON.stringify({ ...ticket, stop: 'unknown' }))).toThrow()
  })

  it('rejects a ticket with another journey’s memories even if the epilogue cursor matches', async () => {
    const { program } = await chapter('letter')
    const path = [false, true, false, false, true, true]
    const game = createAdvRuntime({ program, initialVariables: letterVariables(path) })
    await game.start()
    const ticket = ticketFor(path, game.snapshot())
    expect(parseTicket(JSON.stringify(ticket))).toEqual(ticket)
    ticket.memories.aligned = false
    expect(() => parseTicket(JSON.stringify(ticket))).toThrow()
  })

  async function previous(stop: Stop, route: number[]) {
    const { program, variables } = await chapter(stop)
    const source = (await Object.values(releases[stop])[0]!.previous()).default as typeof program
    const game = createAdvRuntime({ program: source, initialVariables: variables })
    await game.start()
    for (const choice of route) {
      while (game.state.status === 'playing')
        await game.next()
      await game.choose(`choice-${choice}`)
    }
    return { game, program }
  }

  it('looks up the exact source edition and rejects unknown release pairs before loading', async () => {
    const { game, program } = await previous('life', [1])
    const snapshot = game.snapshot()
    const registry = releases.life
    const release = registry[snapshot.program.hash]!
    // A second known source may have been approved only for a different target.
    registry.second = {
      ...release,
      toHash: 'older',
      async previous() {
        throw new Error('unexpected import')
      },
    }
    try {
      expect((await prepareUpgrade('life', snapshot, program)).migrated).toBeDefined()
      for (const hash of ['second', 'unknown', 'constructor']) {
        const old = { ...snapshot, program: { ...snapshot.program, hash } }
        await expect(prepareUpgrade('life', old, program)).rejects.toThrow(/未登记/)
      }
    }
    finally {
      delete registry.second
    }
  })

  for (const stop of ['life', 'fantasy'] as const) {
    it(`preserves choices, variables, checkpoints and later advancement in ${stop}`, async () => {
      const { game, program } = await previous(stop, [1])
      const old = game.snapshot()
      const { migrated } = await prepareUpgrade(stop, old, program)
      expect(migrated?.checkpoints).toEqual(old.checkpoints)
      const next = createAdvRuntime({ program })
      next.restore(migrated!)
      expect(next.state).toEqual(old.state)
      await next.next()
      expect(next.state.error).toBeUndefined()
    })
  }

  for (const [stop, route, anchor] of [
    ['tram', [1], 'bookshop'],
    ['tram', [2, 2], 'observatory'],
    ['book', [1], 'seed'],
    ['book', [2], 'knock'],
    ['romance', [1, 1], 'closing'],
    ['scifi', [1, 1], 'observe'],
  ] as const) {
    it(`replays the selected branch ${stop}#${anchor} without stale stage or history`, async () => {
      const { game, program } = await previous(stop, [...route])
      const save = game.snapshot()
      const result = await prepareUpgrade(stop, save, program)
      expect(result.anchor?.nodeId).toBe(anchor)
      const migrated = await result.confirm!()
      expect(migrated.checkpoints).toEqual([])
      const next = createAdvRuntime({ program, plugins })
      next.restore(migrated)
      expect(next.state.visited).toContain(`${result.anchor!.chapterId}#${anchor}`)
      if (stop === 'scifi')
        expect(next.state.variables.observationCount).toBe(1)
      if (stop === 'book' || stop === 'tram')
        expect(remember(stops.indexOf(stop), next.state)).toBe(['knock', 'bookshop'].includes(anchor))
      expect(game.state).toEqual(save.state)
    })
  }

  it('does not invent a choice when a prior edition has no safe restart at the current position', async () => {
    const { game, program } = await previous('tram', [])
    await expect(prepareUpgrade('tram', game.snapshot(), program)).rejects.toThrow(/锚点/)
  })
})
