import { describe, expect, it } from 'vitest'
import { computeTypewriterSchedule } from '../../../docs/.vitepress/theme/composables/typewriter'

describe('typewriter cadence', () => {
  it('keeps the initial delay and counts Unicode code points', () => {
    expect(computeTypewriterSchedule('', 40, 150)).toEqual({ delays: [], totalDuration: 150 })
    expect(computeTypewriterSchedule('A☔𠮷', 40, 10)).toEqual({ delays: [10, 50, 90], totalDuration: 130 })
  })

  it.each(Array.from('。！？.!?…'))('adds three steps after %s, including at the end', (mark) => {
    expect(computeTypewriterSchedule(`风${mark}雨${mark}`, 10)).toEqual({ delays: [0, 10, 50, 60], totalDuration: 100 })
  })

  it.each(Array.from('，、；：,;:'))('adds a step and a half after %s', (mark) => {
    expect(computeTypewriterSchedule(`风${mark}雨`, 10)).toEqual({ delays: [0, 10, 35], totalDuration: 45 })
  })

  it('varies rhythm without reordering letters', () => {
    const [book, normal, scifi] = (['book', 'default', 'scifi'] as const).map((cadence) => {
      const schedule = computeTypewriterSchedule('风起，雨落。', 100, 0, cadence)
      const times = [...schedule.delays, schedule.totalDuration]
      expect(times.every((time, i) => !i || time > times[i - 1])).toBe(true)
      return schedule.totalDuration
    })
    expect(book).toBeCloseTo(11 * 118)
    expect(normal).toBe(1050)
    expect(scifi).toBeCloseTo(10.5 * 78)
  })
})
