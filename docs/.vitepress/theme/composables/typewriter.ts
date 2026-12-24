export type TypewriterCadence = 'default' | 'book' | 'scifi'

/** Start times in ms, one per Unicode code point. Include the final breath in the duration. */
export function computeTypewriterSchedule(text: string, speed: number, baseDelay = 0, cadence: TypewriterCadence = 'default') {
  const step = speed * (cadence === 'book' ? 1.18 : cadence === 'scifi' ? 0.78 : 1)
  let totalDuration = baseDelay
  const delays = Array.from(text, (char, index) => {
    const delay = totalDuration
    // Equal-length groups of three, with a short rest after each burst.
    const rhythm = cadence === 'scifi' ? (index % 3 === 2 ? 1.16 : 0.92) : 1
    totalDuration += step * rhythm
    if ('。！？.!?…'.includes(char))
      totalDuration += step * (cadence === 'book' ? 3.5 : 3)
    else if ('，、；：,;:'.includes(char))
      totalDuration += step * 1.5
    return delay
  })
  return { delays, totalDuration }
}
