/** Only compact checkpoints may refer to a prefix of a full history array. */
export function isHistoryValue(value: unknown, source?: unknown): boolean {
  return Array.isArray(value) || (
    Array.isArray(source) && typeof value === 'number'
    && Number.isSafeInteger(value) && value >= 0 && value <= source.length
  )
}

// Limit the distance to a self-contained pair of variable and stage blocks.
export const TIMELINE_INTERVAL = 32

export function isRouteList(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every(item => typeof item === 'string'))
}
