import type { DisplaySpeed } from '../stores/settings/types'

/** Milliseconds per character, shared by the game and host previews. */
export const printIntervals: Record<DisplaySpeed, number> = {
  slow: 100,
  normal: 50,
  fast: 25,
  very_fast: 10,
}
