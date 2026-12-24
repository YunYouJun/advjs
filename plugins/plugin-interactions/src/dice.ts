import type { JsonObject, JsonValue } from '@advjs/types'
import type { DiceComparisonMode } from '../client/tabletop-logic'
import { defineAdvPlugin } from '@advjs/core'
import { computeEffectiveModifier, evaluateDiceRoll, isSafeVariableKey, parseDiceNotation } from '../client/tabletop-logic'

export interface DiceOptions {
  defaultNotation?: string
  defaultDc?: number
  defaultMode?: DiceComparisonMode
  resultVariable?: string
  totalVariable?: string
  passedVariable?: string
  outcomeVariable?: string
}

function record(value: JsonValue): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function readCompleteRolls(value: unknown, count: number, sides: number): number[] | undefined {
  if (!Array.isArray(value) || value.length !== count)
    return undefined
  const rolls: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > sides)
      return undefined
    rolls.push(item)
  }
  return rolls
}

function assertSafeOptionKey(name: string, value: string): string {
  if (!isSafeVariableKey(value))
    throw new TypeError(`Unsafe dice plugin option ${name}: ${value}`)
  return value
}

export function dice(options: DiceOptions = {}) {
  const defaultNotation = options.defaultNotation ?? '1d20'
  const defaultDc = options.defaultDc
  const defaultMode: DiceComparisonMode = options.defaultMode === 'lte' ? 'lte' : 'gte'
  const resultVariable = assertSafeOptionKey('resultVariable', options.resultVariable ?? 'diceRoll')
  const totalVariable = assertSafeOptionKey('totalVariable', options.totalVariable ?? 'diceTotal')
  const passedVariable = assertSafeOptionKey('passedVariable', options.passedVariable ?? 'dicePassed')
  const outcomeVariable = assertSafeOptionKey('outcomeVariable', options.outcomeVariable ?? 'diceOutcome')

  return defineAdvPlugin({
    name: 'dice',
    version: '1.0.0',
    client: {
      module: '@advjs/plugin-interactions',
      export: 'dice',
      options: { ...options },
      activities: {
        check: {
          module: '@advjs/plugin-interactions/client/DiceCheckActivity.vue',
          export: 'default',
        },
      },
    },
    nodes: {
      check({ state, node, activity }) {
        const data = node.data ?? {}
        const notation = typeof data.notation === 'string' ? data.notation : defaultNotation
        const parsed = parseDiceNotation(notation)
        const baseModifier = finiteNumber(data.modifier) ?? parsed.modifier
        const modifierVariable = typeof data.modifierVariable === 'string' && isSafeVariableKey(data.modifierVariable)
          ? data.modifierVariable
          : undefined
        const statBonus = modifierVariable && Object.hasOwn(state.variables, modifierVariable)
          ? (finiteNumber(state.variables[modifierVariable]) ?? 0)
          : 0
        const dc = finiteNumber(data.dc) ?? defaultDc
        const mode: DiceComparisonMode = data.mode === 'lte' || data.mode === 'gte' ? data.mode : defaultMode
        const payload: JsonObject = {
          ...data,
          notation: parsed.normalized,
          modifier: baseModifier,
          statBonus,
          mode,
          ...(dc === undefined ? {} : { dc }),
        }
        activity('check', payload)
      },
    },
    activities: {
      check({ state, input }, result) {
        const submitted = record(result)
        const notation = typeof input.notation === 'string' ? input.notation : defaultNotation
        const parsed = parseDiceNotation(notation)
        const baseModifier = finiteNumber(input.modifier) ?? parsed.modifier
        const statBonus = finiteNumber(input.statBonus) ?? 0
        const effectiveModifier = computeEffectiveModifier(baseModifier, statBonus)
        const dc = finiteNumber(input.dc) ?? defaultDc
        const mode: DiceComparisonMode = input.mode === 'lte' || input.mode === 'gte' ? input.mode : defaultMode
        const completeRolls = readCompleteRolls(submitted?.rolls, parsed.count, parsed.sides)
        const seed = finiteNumber(submitted?.seed) ?? finiteNumber(input.seed)

        if (!completeRolls && seed === undefined) {
          throw new Error('ADV_DICE_INVALID_RESULT: dice/check requires complete rolls or an explicit seed')
        }

        const evaluated = evaluateDiceRoll({
          count: parsed.count,
          sides: parsed.sides,
          modifier: effectiveModifier,
          dc,
          mode,
          ...(completeRolls ? { rolls: completeRolls } : {}),
          ...(seed === undefined ? {} : { seed }),
        })

        state.variables[resultVariable] = {
          notation: evaluated.notation,
          count: evaluated.count,
          sides: evaluated.sides,
          modifier: evaluated.modifier,
          rolls: evaluated.rolls,
          rawTotal: evaluated.rawTotal,
          total: evaluated.total,
          ...(evaluated.dc === undefined ? {} : { dc: evaluated.dc }),
          mode: evaluated.mode,
          passed: evaluated.passed,
          outcome: evaluated.outcome,
          ...(evaluated.seed === undefined ? {} : { seed: evaluated.seed }),
        }
        state.variables[totalVariable] = evaluated.total
        state.variables[passedVariable] = evaluated.passed
        state.variables[outcomeVariable] = evaluated.outcome
      },
    },
  })
}
