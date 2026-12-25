/**
 * Deterministic pseudo-random helper for story runs (e.g. seeded life-sim mortality checks).
 * Same `(seed, step)` always yields the same float in `[0, 1)`.
 */
export function seededRandom(seed: number, step: number): number {
  let state = (Math.trunc(seed) ^ Math.imul(Math.trunc(step) + 0x9E3779B9, 0x85EBCA6B)) >>> 0
  state = (state + 0x6D2B79F5) >>> 0
  let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
}
