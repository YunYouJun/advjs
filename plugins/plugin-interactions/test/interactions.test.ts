import { createAdvRuntime, linkRuntimeProgram } from '@advjs/core'
import { describe, expect, it } from 'vitest'
import {
  civilization,
  clampVariableDeltas,
  computeEffectiveModifier,
  dice,
  evaluateDiceRoll,
  nextSeededRandom,
  normalizeEncounterEntries,
  parseDiceNotation,
  pickWeightedEncounter,
  randomEncounter,
  starMap,
} from '../src'

async function activityProgram(kind: string, plugin: string, data: Record<string, any> = {}) {
  return (await linkRuntimeProgram({
    id: kind,
    entry: { chapterId: 'one', nodeId: 'activity' },
    requiredPlugins: { [plugin]: '1.0.0' },
    chapters: [{
      id: 'one',
      entry: 'activity',
      nodes: [
        {
          id: 'activity',
          kind,
          data,
          next: { chapterId: 'one', nodeId: 'end' },
        },
        { id: 'end', kind: 'end' },
      ],
    }],
  })).program!
}

describe('interaction plugins', () => {
  it('records star-map comparison results', async () => {
    const runtime = createAdvRuntime({
      program: await activityProgram('star-map/compare', 'star-map'),
      plugins: [starMap()],
    })
    await runtime.start()
    await runtime.completeActivity({ matched: true, score: 0.92 })
    expect(runtime.state.variables).toMatchObject({
      starMatched: true,
      starMatchScore: 0.92,
    })
  })

  it('records civilization initialization as JSON variables', async () => {
    const runtime = createAdvRuntime({
      program: await activityProgram('civilization/initialize', 'civilization'),
      plugins: [civilization()],
    })
    await runtime.start()
    await runtime.completeActivity({ name: 'Seed', level: 2, principle: 'curiosity' })
    expect(runtime.state.variables.civilization).toEqual({
      name: 'Seed',
      level: 2,
      principle: 'curiosity',
    })
  })

  it('validates dice rolls deterministically, applies modifierVariable, and rejects ambiguous payloads', async () => {
    const program = await activityProgram('dice/check', 'dice', {
      notation: '1d20+1',
      modifierVariable: 'empathy',
      dc: 15,
    })

    const runtime = createAdvRuntime({
      program,
      plugins: [dice()],
      initialVariables: { empathy: 2 },
    })

    await runtime.start()
    expect(runtime.state.pendingActivity?.input).toMatchObject({
      notation: '1d20+1',
      modifier: 1,
      statBonus: 2,
      dc: 15,
      mode: 'gte',
    })

    // Missing both complete rolls and explicit seed must throw so replay stays deterministic.
    await expect(runtime.completeActivity({})).rejects.toThrow(/ADV_DICE_INVALID_RESULT/)

    // Incomplete or out-of-range rolls without seed must also throw.
    await expect(runtime.completeActivity({ rolls: [5, 999] })).rejects.toThrow(/ADV_DICE_INVALID_RESULT/)

    // Unsafe configurable output variable names are rejected upfront.
    expect(() => dice({ resultVariable: '__proto__' })).toThrow(/Unsafe dice plugin option/)
    expect(() => randomEncounter({ resultVariable: 'constructor' })).toThrow(/Unsafe encounter plugin option/)

    // Complete valid rolls without seed stay fully deterministic (no random seed injected).
    const deterministicRuntime = createAdvRuntime({
      program,
      plugins: [dice()],
      initialVariables: { empathy: 2 },
    })
    await deterministicRuntime.start()
    await deterministicRuntime.completeActivity({ rolls: [5] })
    const firstRoll = deterministicRuntime.state.variables.diceRoll as Record<string, unknown>
    expect(firstRoll.seed).toBeUndefined()
    const deterministicRuntime2 = createAdvRuntime({
      program,
      plugins: [dice()],
      initialVariables: { empathy: 2 },
    })
    await deterministicRuntime2.start()
    await deterministicRuntime2.completeActivity({ rolls: [5] })
    expect(deterministicRuntime2.state.variables.diceRoll).toEqual(firstRoll)

    // Tampered passed/total flags are recomputed from actual rolls.
    await runtime.completeActivity({
      rolls: [5],
      total: 99,
      passed: true,
      outcome: 'critical-success',
      seed: 42,
    })

    expect(runtime.state.variables.diceTotal).toBe(8)
    expect(runtime.state.variables.dicePassed).toBe(false)
    expect(runtime.state.variables.diceOutcome).toBe('failure')
    expect(runtime.state.variables.diceRoll).toMatchObject({
      notation: '1d20+3',
      rolls: [5],
      rawTotal: 5,
      modifier: 3,
      total: 8,
      dc: 15,
      passed: false,
      outcome: 'failure',
      seed: 42,
    })
    expect(runtime.trace().at(-1)).toMatchObject({
      command: 'complete-activity',
      input: {
        activityType: 'dice/check',
        activityResult: {
          rolls: [5],
          total: 99,
          passed: true,
          outcome: 'critical-success',
          seed: 42,
        },
      },
    })
  })

  it('keeps seeded rolls reproducible, critical passed flags consistent, and fractional modifiers aligned', () => {
    expect(parseDiceNotation('2d6 + 3')).toEqual({
      count: 2,
      sides: 6,
      modifier: 3,
      normalized: '2d6+3',
    })
    expect(computeEffectiveModifier(0.6, 0.6)).toBe(1)
    expect(nextSeededRandom(12345)).toEqual(nextSeededRandom(12345))

    const rolled = evaluateDiceRoll({ notation: '1d20', dc: 12, seed: 2026 })
    expect(evaluateDiceRoll({ notation: '1d20', dc: 12, seed: rolled.seed })).toEqual(rolled)

    // Nat 20 always passes even when DC exceeds max sum; Nat 1 always fails even when DC is trivial.
    expect(evaluateDiceRoll({ notation: '1d20', dc: 25, rolls: [20] })).toMatchObject({
      outcome: 'critical-success',
      passed: true,
    })
    expect(evaluateDiceRoll({ notation: '1d20', dc: 1, rolls: [1] })).toMatchObject({
      outcome: 'critical-failure',
      passed: false,
    })
    expect(evaluateDiceRoll({ notation: '1d100', mode: 'lte', dc: 2, rolls: [5] })).toMatchObject({
      outcome: 'critical-success',
      passed: true,
    })
    expect(evaluateDiceRoll({ notation: '1d100', mode: 'lte', dc: 99, rolls: [96] })).toMatchObject({
      outcome: 'critical-failure',
      passed: false,
    })
  })

  it('enforces empty host allowlist, prevents node widening, and blocks JSON prototype/inherited keys', async () => {
    const deck = [
      { id: 'calm', title: 'Calm', summary: 'Quiet.', weight: 1 },
      { id: 'meteor', title: 'Meteor', summary: 'Bright streak.', weight: 5 },
    ]
    expect(pickWeightedEncounter(deck, 777)).toEqual(pickWeightedEncounter(deck, 777))

    // Empty allowlist must deny ALL context variables and deltas, even when node tries to widen it.
    const lockedRuntime = createAdvRuntime({
      program: await activityProgram('encounter/random', 'encounter', {
        allowedVariables: ['hp', 'secret'],
        maxDelta: 999,
      }),
      plugins: [randomEncounter({ allowedVariables: [], maxDelta: 2 })],
      initialVariables: { hp: 50, secret: 'hidden' },
    })
    await lockedRuntime.start()
    expect(lockedRuntime.state.pendingActivity?.input).toMatchObject({
      allowedVariables: [],
      maxDelta: 2,
      contextVariables: {},
    })
    await lockedRuntime.completeActivity({
      id: 'tamper',
      deltas: { hp: -50, secret: 10 },
    })
    expect(lockedRuntime.state.variables.hp).toBe(50)
    expect(lockedRuntime.state.variables.secret).toBe('hidden')

    // Host bounds cannot be widened by node; real JSON-parsed prototype and inherited keys are dropped.
    const runtime = createAdvRuntime({
      program: await activityProgram('encounter/random', 'encounter', {
        allowedVariables: ['san', 'clue', 'hp'],
        maxDelta: 100,
      }),
      plugins: [randomEncounter({ allowedVariables: ['san', 'clue'], maxDelta: 3 })],
      initialVariables: { san: 10, clue: 1, hp: 50 },
    })

    await runtime.start()
    const maliciousDeltas = JSON.parse('{"san":-999,"clue":2,"hp":-999,"__proto__":5,"constructor":7,"prototype":9,"toString":3,"valueOf":4}')
    await runtime.completeActivity({
      id: 'star-whisper',
      title: '星海低语',
      summary: '窗外传来微弱脉冲。',
      source: 'ai',
      choiceId: 'listen',
      outcome: 'heard',
      seed: 99,
      deltas: maliciousDeltas,
    })

    expect(runtime.state.variables.san).toBe(7)
    expect(runtime.state.variables.clue).toBe(3)
    expect(runtime.state.variables.hp).toBe(50)
    expect(runtime.state.variables.encounterId).toBe('star-whisper')
    expect(runtime.state.variables.encounterOutcome).toBe('heard')
    expect(runtime.state.variables.encounterHistory).toEqual(['star-whisper'])
    expect(runtime.state.variables.encounter).toMatchObject({
      id: 'star-whisper',
      source: 'ai',
      appliedDeltas: { san: -3, clue: 2 },
    })
    expect(clampVariableDeltas(maliciousDeltas, undefined, 10)).toEqual({ san: -10, clue: 2, hp: -10 })
    expect(clampVariableDeltas({ san: 5 }, [], 10)).toEqual({})

    const normalized = normalizeEncounterEntries(JSON.parse('[{"id":"e1","title":"T","summary":"S","deltas":{"san":-2,"bad":"x","toString":4},"choices":[{"label":"A"},{"id":"choice-2","label":"B"},{"id":"choice-2","label":"C"}]}]'))
    expect(normalized[0].deltas).toEqual({ san: -2 })
    expect(normalized[0].choices?.map(choice => choice.id)).toEqual(['choice-1', 'choice-2', 'choice-2-2'])
  })
})
