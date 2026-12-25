import type { StoryAdvanceContext, StoryAdvanceResult, StoryModeSpec } from '@advjs/ai'
import { seededRandom } from '../../../../../../../packages/ai/src/story/random'

/**
 * Deterministic annual mortality probability for the Life Simulator (§7).
 * - `health <= 0` or `age >= 100`: guaranteed final year (1).
 * - `age < 60`: 0.
 * - `60 <= age < 100`: gentle ramp by age and low health.
 */
export function mortalityProbability(age: number, health: number): number {
  if (health <= 0 || age >= 100)
    return 1
  if (age < 60)
    return 0
  return Math.min(0.95, 0.015 + ((age - 60) / 40) ** 2 * 0.28 + Math.max(0, 5 - health) * 0.04)
}

export function evaluateLifeAdvance({ index, variables, seed }: StoryAdvanceContext): StoryAdvanceResult {
  const age = index
  const health = typeof variables.health === 'number' ? variables.health : 7
  const prob = mortalityProbability(age, health)
  const last = prob >= 1 || (prob > 0 && seededRandom(seed, age) < prob)
  return { overrides: { age, alive: !last }, last }
}

/**
 * Life Simulator: one year per segment, optional choices every 2–3 years, engine-owned `age`/`alive`,
 * bounded attributes (`health`, `wealth`, `mood` in 0–10), `bonds` (max 8) and `traits` (max 6).
 */
export const lifeSim: StoryModeSpec = {
  id: 'life-sim',
  chapterId: index => `y${index}`,
  choices: { min: 2, max: 3, optional: true },
  maxNodes: 10,
  limits: {
    zh: {
      title: 12,
      plotSummary: 40,
      text: 240,
      freeInput: 60,
      values: { bonds: 12, traits: 12 },
    },
    en: {
      title: 32,
      plotSummary: 120,
      text: 720,
      freeInput: 120,
      values: { bonds: 32, traits: 32 },
    },
  },
  variables: {
    age: { actions: [] },
    alive: { actions: [] },
    health: { actions: ['variables/increment', 'variables/decrement'], maxStep: 2, range: [0, 10] },
    wealth: { actions: ['variables/increment', 'variables/decrement'], maxStep: 2, range: [0, 10] },
    mood: { actions: ['variables/increment', 'variables/decrement'], maxStep: 2, range: [0, 10] },
    bonds: { actions: ['variables/push-unique', 'variables/remove'], keep: 8 },
    traits: { actions: ['variables/push-unique'], keep: 6 },
  },
  advance: evaluateLifeAdvance,
  continueLabel: { zh: '进入下一年', en: 'Next year' },
  rules: `This story is the Life Simulator. Each segment is a single year of one ordinary, grounded life (age is given in the "age" variable).
- The title is a short memory label for this year (never repeat a previous title).
- Write in the second person ("you"), quiet and observant, like entries in a personal chronicle.
- Offer choices roughly every 2–3 years; on quieter years omit choices and write only 2–3 concise narration lines.
- Adjust "health", "wealth", and "mood" sparingly (at most ±2 per action). Add short phrases to "bonds" for important people (may remove if drifted apart) and "traits" for lasting habits or character notes.
- Do not include dialogue with "@Name"; describe people in narration.
- Illness, loss, and old age are always handled gently and with dignity.`,
  examples: ['adv/chapters/sketch/01-sketch.adv.md'],
  temperature: 0.8,
  maxTokens: 600,
}
