import { describe, expect, it } from 'vitest'
import { summarize } from '../../../scripts/benchmark-report'

function measure(advance: number) {
  return { environment: { node: 'test', nodes: 50000 }, ms: { advance } }
}

describe('story performance report', () => {
  it('uses the middle of five runs and flags only regressions exceeding 20%', () => {
    const samples = [150, 1, 60, 59, 61].map(measure)
    expect(summarize(samples, measure(50))).toMatchObject({ ms: { advance: 60 }, review: [] })
    expect(summarize(samples, measure(49)).review).toEqual([{ key: 'advance', previousMs: 49, currentMs: 60 }])
    expect(summarize(samples, measure(0)).review).toHaveLength(1)
  })

  it('rejects mixed workloads, incomplete samples and mismatched baselines', () => {
    const samples = [0, 1, 2, 3, 4].map(measure)
    expect(() => summarize(samples.slice(1))).toThrow('five independent')
    expect(() => summarize(samples, { ...measure(1), environment: { node: 'other' } })).toThrow('environments')
    expect(() => summarize(samples, { ...measure(1), ms: {} })).toThrow('metrics')
    samples[0].ms.advance = Number.NaN
    expect(() => summarize(samples)).toThrow('duration')
  })
})
