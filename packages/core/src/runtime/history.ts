/** Only compact checkpoints may refer to a prefix of a full history array. */
export function isHistoryValue(value: unknown, source?: unknown): boolean {
  return Array.isArray(value) || (
    Array.isArray(source) && typeof value === 'number'
    && Number.isSafeInteger(value) && value >= 0 && value <= source.length
  )
}
