import type { JsonObject, JsonValue } from '@advjs/types'
import { defineAdvPlugin } from '@advjs/core'
import { clampVariableDeltas, isSafeVariableKey } from '../client/tabletop-logic'

export interface RandomEncounterOptions {
  resultVariable?: string
  idVariable?: string
  outcomeVariable?: string
  historyVariable?: string
  allowedVariables?: readonly string[]
  maxDelta?: number
}

function record(value: JsonValue): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function readAllowedArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value))
    return undefined
  return value.filter((item): item is string => typeof item === 'string' && isSafeVariableKey(item))
}

function intersectAllowed(hostAllowed: string[] | undefined, nodeAllowed: string[] | undefined): string[] | undefined {
  if (hostAllowed === undefined && nodeAllowed === undefined)
    return undefined
  if (hostAllowed === undefined)
    return [...nodeAllowed!]
  if (nodeAllowed === undefined)
    return [...hostAllowed]
  const hostSet = new Set(hostAllowed)
  return nodeAllowed.filter(key => hostSet.has(key))
}

function buildContextVariables(variables: JsonObject, allowed?: readonly string[]): JsonObject {
  const snapshot: JsonObject = {}
  const keys = allowed !== undefined ? allowed : Object.keys(variables)
  for (const key of keys) {
    if (!isSafeVariableKey(key) || !Object.hasOwn(variables, key))
      continue
    const value = variables[key]
    if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || value === null)
      snapshot[key] = value
  }
  return snapshot
}

function assertSafeOptionKey(name: string, value: string): string {
  if (!isSafeVariableKey(value))
    throw new TypeError(`Unsafe encounter plugin option ${name}: ${value}`)
  return value
}

export function randomEncounter(options: RandomEncounterOptions = {}) {
  const resultVariable = assertSafeOptionKey('resultVariable', options.resultVariable ?? 'encounter')
  const idVariable = assertSafeOptionKey('idVariable', options.idVariable ?? 'encounterId')
  const outcomeVariable = assertSafeOptionKey('outcomeVariable', options.outcomeVariable ?? 'encounterOutcome')
  const historyVariable = assertSafeOptionKey('historyVariable', options.historyVariable ?? 'encounterHistory')
  const hostAllowed = options.allowedVariables !== undefined
    ? options.allowedVariables.filter(key => isSafeVariableKey(key))
    : undefined
  const hostMaxDelta = options.maxDelta !== undefined && Number.isFinite(options.maxDelta) && options.maxDelta >= 0
    ? options.maxDelta
    : 10
  const { allowedVariables: _allowedVariables, ...restOptions } = options

  return defineAdvPlugin({
    name: 'encounter',
    version: '1.0.0',
    client: {
      module: '@advjs/plugin-interactions',
      export: 'randomEncounter',
      options: {
        ...restOptions,
        ...(hostAllowed !== undefined ? { allowedVariables: [...hostAllowed] } : {}),
        maxDelta: hostMaxDelta,
      },
      activities: {
        random: {
          module: '@advjs/plugin-interactions/client/RandomEncounterActivity.vue',
          export: 'default',
        },
      },
    },
    nodes: {
      random({ state, node, activity }) {
        const data = node.data ?? {}
        const nodeAllowed = readAllowedArray(data.allowedVariables)
        const effectiveAllowed = intersectAllowed(hostAllowed, nodeAllowed)
        const nodeMaxDelta = typeof data.maxDelta === 'number' && Number.isFinite(data.maxDelta) && data.maxDelta >= 0
          ? data.maxDelta
          : undefined
        const effectiveMaxDelta = nodeMaxDelta !== undefined
          ? Math.min(nodeMaxDelta, hostMaxDelta)
          : hostMaxDelta
        const payload: JsonObject = {
          ...data,
          ...(effectiveAllowed !== undefined ? { allowedVariables: effectiveAllowed } : {}),
          maxDelta: effectiveMaxDelta,
          contextVariables: buildContextVariables(state.variables, effectiveAllowed),
        }
        activity('random', payload)
      },
    },
    activities: {
      random({ state, input }, result) {
        const data = record(result)
        const id = typeof data?.id === 'string' && data.id.trim() ? data.id.trim() : 'encounter'
        const title = typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : id
        const summary = typeof data?.summary === 'string' ? data.summary.trim() : ''
        const source = data?.source === 'ai' || data?.source === 'manual' ? data.source : 'deck'
        const choiceId = typeof data?.choiceId === 'string' && data.choiceId.trim() ? data.choiceId.trim() : undefined
        const outcome = typeof data?.outcome === 'string' && data.outcome.trim() ? data.outcome.trim() : ''
        const seed = typeof data?.seed === 'number' && Number.isFinite(data.seed) ? (Math.trunc(data.seed) >>> 0) : undefined
        const inputAllowed = readAllowedArray(input.allowedVariables)
        const effectiveAllowed = intersectAllowed(hostAllowed, inputAllowed)
        const inputMaxDelta = typeof input.maxDelta === 'number' && Number.isFinite(input.maxDelta) && input.maxDelta >= 0
          ? input.maxDelta
          : undefined
        const effectiveMaxDelta = inputMaxDelta !== undefined
          ? Math.min(inputMaxDelta, hostMaxDelta)
          : hostMaxDelta
        const appliedDeltas = clampVariableDeltas(data?.deltas, effectiveAllowed, effectiveMaxDelta)

        for (const key of Object.keys(appliedDeltas)) {
          if (!isSafeVariableKey(key))
            continue
          const current = Object.hasOwn(state.variables, key) ? state.variables[key] : undefined
          state.variables[key] = (typeof current === 'number' && Number.isFinite(current) ? current : 0) + appliedDeltas[key]
        }

        state.variables[resultVariable] = {
          id,
          title,
          summary,
          source,
          ...(choiceId ? { choiceId } : {}),
          ...(outcome ? { outcome } : {}),
          ...(seed === undefined ? {} : { seed }),
          deltas: appliedDeltas,
          appliedDeltas,
        }
        state.variables[idVariable] = id
        state.variables[outcomeVariable] = outcome
        const history = Object.hasOwn(state.variables, historyVariable) ? state.variables[historyVariable] : undefined
        if (Array.isArray(history))
          history.push(id)
        else
          state.variables[historyVariable] = [id]
      },
    },
  })
}
