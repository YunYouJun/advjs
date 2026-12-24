export type DiceComparisonMode = 'gte' | 'lte'

export type DiceOutcome
  = | 'critical-success'
    | 'success'
    | 'failure'
    | 'critical-failure'

export interface ParsedDiceNotation {
  count: number
  sides: number
  modifier: number
  normalized: string
}

export interface EvaluateDiceRollInput {
  notation?: string
  count?: number
  sides?: number
  modifier?: number
  dc?: number
  mode?: DiceComparisonMode
  rolls?: readonly number[]
  seed?: number
}

export interface DiceRollResult {
  notation: string
  count: number
  sides: number
  modifier: number
  rolls: number[]
  rawTotal: number
  total: number
  dc?: number
  mode: DiceComparisonMode
  passed: boolean
  outcome: DiceOutcome
  seed?: number
}

export type RandomEncounterTone = 'neutral' | 'boon' | 'hazard' | 'mystery'

export interface RandomEncounterChoice {
  id: string
  label: string
  outcome?: string
  deltas?: Record<string, number>
}

export interface RandomEncounterEntry {
  id: string
  title: string
  summary: string
  weight?: number
  tone?: RandomEncounterTone
  deltas?: Record<string, number>
  choices?: RandomEncounterChoice[]
}

export interface WeightedEncounterPick {
  entry: RandomEncounterEntry
  seed: number
  index: number
}

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const DICE_NOTATION_RE = /^\s*(\d*)d(\d+)(?:\s*([+-])\s*(\d+))?\s*$/iu

export function isSafeVariableKey(key: string): boolean {
  return Boolean(key) && !BLOCKED_KEYS.has(key) && !(key in Object.prototype)
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value))
    return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

export function computeEffectiveModifier(baseModifier: number, statBonus: number): number {
  const base = Number.isFinite(baseModifier) ? baseModifier : 0
  const bonus = Number.isFinite(statBonus) ? statBonus : 0
  return clampInt(Math.trunc(base + bonus), -999, 999)
}

/**
 * Deterministic Mulberry32 PRNG step (returns value in [0, 1) and next uint32 seed).
 */
export function nextSeededRandom(seed: number): { value: number, seed: number } {
  const nextSeed = (Math.trunc(seed) + 0x6D2B79F5) >>> 0
  let t = nextSeed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296
  return { value, seed: nextSeed }
}

export function createInitialSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0
}

export function formatDiceNotation(count: number, sides: number, modifier: number): string {
  const base = `${count}d${sides}`
  if (modifier === 0)
    return base
  return modifier > 0 ? `${base}+${modifier}` : `${base}${modifier}`
}

export function parseDiceNotation(notation?: string): ParsedDiceNotation {
  if (typeof notation === 'string') {
    const match = DICE_NOTATION_RE.exec(notation)
    if (match) {
      const rawCount = match[1] ? Number.parseInt(match[1], 10) : 1
      const rawSides = Number.parseInt(match[2], 10)
      const rawModifier = match[3] && match[4]
        ? Number.parseInt(`${match[3]}${match[4]}`, 10)
        : 0
      const count = clampInt(rawCount, 1, 20)
      const sides = clampInt(rawSides, 2, 1000)
      const modifier = clampInt(rawModifier, -999, 999)
      return { count, sides, modifier, normalized: formatDiceNotation(count, sides, modifier) }
    }
  }
  return { count: 1, sides: 20, modifier: 0, normalized: '1d20' }
}

export function evaluateDiceRoll(input: EvaluateDiceRollInput = {}): DiceRollResult {
  const parsed = parseDiceNotation(input.notation)
  const count = input.count !== undefined ? clampInt(input.count, 1, 20) : parsed.count
  const sides = input.sides !== undefined ? clampInt(input.sides, 2, 1000) : parsed.sides
  const modifier = input.modifier !== undefined ? clampInt(input.modifier, -999, 999) : parsed.modifier
  const mode: DiceComparisonMode = input.mode === 'lte' ? 'lte' : 'gte'
  const dc = typeof input.dc === 'number' && Number.isFinite(input.dc) ? Math.trunc(input.dc) : undefined
  const initialSeed = typeof input.seed === 'number' && Number.isFinite(input.seed) ? (Math.trunc(input.seed) >>> 0) : undefined
  const supplied = Array.isArray(input.rolls) ? input.rolls : []
  const needsRng = Array.from({ length: count }).some((_, i) => typeof supplied[i] !== 'number' || !Number.isFinite(supplied[i]))
  const resolvedSeed = initialSeed ?? (needsRng ? createInitialSeed() : undefined)

  let seed = resolvedSeed ?? 0
  const rolls: number[] = []
  for (let i = 0; i < count; i++) {
    const candidate = supplied[i]
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      rolls.push(clampInt(candidate, 1, sides))
    }
    else {
      const step = nextSeededRandom(seed)
      seed = step.seed
      rolls.push(1 + Math.floor(step.value * sides))
    }
  }

  const rawTotal = rolls.reduce((sum, value) => sum + value, 0)
  const total = rawTotal + modifier

  let passed = dc === undefined ? true : (mode === 'lte' ? total <= dc : total >= dc)
  let outcome: DiceOutcome
  if (count === 1 && sides === 20 && mode === 'gte' && rolls[0] === 20) {
    passed = true
    outcome = 'critical-success'
  }
  else if (count === 1 && sides === 20 && mode === 'gte' && rolls[0] === 1) {
    passed = false
    outcome = 'critical-failure'
  }
  else if (count === 1 && sides === 100 && mode === 'lte' && rolls[0] <= 5) {
    passed = true
    outcome = 'critical-success'
  }
  else if (count === 1 && sides === 100 && mode === 'lte' && rolls[0] >= 96) {
    passed = false
    outcome = 'critical-failure'
  }
  else if (dc !== undefined && passed && rawTotal === (mode === 'lte' ? count : count * sides)) {
    outcome = 'critical-success'
  }
  else if (dc !== undefined && !passed && rawTotal === (mode === 'lte' ? count * sides : count)) {
    outcome = 'critical-failure'
  }
  else {
    outcome = passed ? 'success' : 'failure'
  }

  return {
    notation: formatDiceNotation(count, sides, modifier),
    count,
    sides,
    modifier,
    rolls,
    rawTotal,
    total,
    ...(dc === undefined ? {} : { dc }),
    mode,
    passed,
    outcome,
    ...(resolvedSeed === undefined ? {} : { seed: resolvedSeed }),
  }
}

export function pickWeightedEncounter(
  entries: readonly RandomEncounterEntry[],
  seed: number,
): WeightedEncounterPick | undefined {
  if (!entries.length)
    return undefined
  const weights = entries.map(entry => (typeof entry.weight === 'number' && Number.isFinite(entry.weight) && entry.weight > 0) ? entry.weight : 1)
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const step = nextSeededRandom(seed)
  let target = step.value * totalWeight
  for (let i = 0; i < entries.length; i++) {
    target -= weights[i]
    if (target <= 0)
      return { entry: entries[i], seed: Math.trunc(seed) >>> 0, index: i }
  }
  const lastIndex = entries.length - 1
  return { entry: entries[lastIndex], seed: Math.trunc(seed) >>> 0, index: lastIndex }
}

export function clampVariableDeltas(
  deltas: unknown,
  allowedVariables?: readonly string[],
  maxDelta = 10,
): Record<string, number> {
  if (!deltas || typeof deltas !== 'object' || Array.isArray(deltas))
    return {}
  const limit = Number.isFinite(maxDelta) && maxDelta >= 0 ? maxDelta : 10
  // Distinguish undefined (unrestricted, safe keys only) from an explicit array (including [] = allow none).
  const whitelist = allowedVariables !== undefined
    ? new Set(allowedVariables.filter(key => typeof key === 'string' && isSafeVariableKey(key)))
    : undefined
  const result: Record<string, number> = {}
  const source = deltas as Record<string, unknown>
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(source, key) || !isSafeVariableKey(key))
      continue
    if (whitelist && !whitelist.has(key))
      continue
    const raw = source[key]
    if (typeof raw !== 'number' || !Number.isFinite(raw))
      continue
    const clamped = Math.min(limit, Math.max(-limit, raw))
    if (clamped !== 0)
      result[key] = clamped
  }
  return result
}

export function normalizeEncounterEntries(raw: unknown): RandomEncounterEntry[] {
  if (!Array.isArray(raw))
    return []
  const result: RandomEncounterEntry[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object' || Array.isArray(item))
      continue
    const record = item as Record<string, unknown>
    const title = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : ''
    const summary = typeof record.summary === 'string' ? record.summary.trim() : ''
    if (!title)
      continue
    const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `event-${i + 1}`
    const tone: RandomEncounterTone = record.tone === 'boon' || record.tone === 'hazard' || record.tone === 'mystery' || record.tone === 'neutral'
      ? record.tone
      : 'neutral'
    const weight = typeof record.weight === 'number' && Number.isFinite(record.weight) && record.weight > 0 ? record.weight : 1
    const entryDeltas = clampVariableDeltas(record.deltas, undefined, Number.MAX_SAFE_INTEGER)
    const choices: RandomEncounterChoice[] = []
    if (Array.isArray(record.choices)) {
      const usedChoiceIds = new Set<string>()
      for (let c = 0; c < record.choices.length; c++) {
        const rawChoice = record.choices[c]
        if (!rawChoice || typeof rawChoice !== 'object' || Array.isArray(rawChoice))
          continue
        const choiceRecord = rawChoice as Record<string, unknown>
        const label = typeof choiceRecord.label === 'string' && choiceRecord.label.trim() ? choiceRecord.label.trim() : ''
        if (!label)
          continue
        const rawId = typeof choiceRecord.id === 'string' && choiceRecord.id.trim() ? choiceRecord.id.trim() : ''
        let id = rawId || `choice-${c + 1}`
        if (usedChoiceIds.has(id)) {
          let suffix = 2
          while (usedChoiceIds.has(`${id}-${suffix}`))
            suffix++
          id = `${id}-${suffix}`
        }
        usedChoiceIds.add(id)
        const choiceDeltas = clampVariableDeltas(choiceRecord.deltas, undefined, Number.MAX_SAFE_INTEGER)
        choices.push({
          id,
          label,
          ...(typeof choiceRecord.outcome === 'string' && choiceRecord.outcome.trim() ? { outcome: choiceRecord.outcome.trim() } : {}),
          ...(Object.keys(choiceDeltas).length > 0 ? { deltas: choiceDeltas } : {}),
        })
      }
    }
    result.push({
      id,
      title,
      summary,
      weight,
      tone,
      ...(Object.keys(entryDeltas).length > 0 ? { deltas: entryDeltas } : {}),
      ...(choices.length > 0 ? { choices } : {}),
    })
  }
  return result
}
