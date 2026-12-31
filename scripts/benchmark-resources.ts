import { strict as assert } from 'node:assert'
import { createChapterCache } from '../packages/assets/src/chapter'

export async function benchmarkResources(chapters: number, samples: number, error: number) {
  const assets = Array.from({ length: chapters }, (_, i) => Array.from({ length: 110 }, (_, j) => `${j < 10 ? 'image' : 'voice'}/${i}/${j}`))
  const budget = 256 * 1024 ** 2
  let live = 0
  let peak = 0
  let estimatedPeak = 0
  let cancelled = 0
  let predictions = 0
  const allocated = (key: string) => key.startsWith('image') ? 1920 * 1080 * 4 : 48000 * 2 * 3
  const estimate = (key: string) => Math.round(allocated(key) * (1 + error))
  let current = new Set<string>()
  const cache = createChapterCache({
    estimate,
    budget,
    async load(key, signal) {
      const stats = cache.stats()
      estimatedPeak = Math.max(estimatedPeak, stats.reserved + stats.bytes)
      if (!current.has(key)) {
        predictions++
        await new Promise<void>(resolve => setImmediate(resolve))
      }
      else {
        await Promise.resolve()
      }
      if (signal.aborted) {
        cancelled++
        signal.throwIfAborted()
      }
      const bytes = allocated(key)
      live += bytes
      peak = Math.max(peak, live)
      return { bytes, value: key, release() {
        live -= bytes
      } }
    },
  })
  for (let i = 0; i < samples; i++) {
    current = new Set(assets[i % chapters])
    // Alternate correct and abandoned predictions. Always let foreground work win.
    const next = assets[(i + (i % 2 ? 2 : 1)) % chapters]
    const result = await cache.enter([...current], next.slice(0, 8))
    assert.equal(result.failures.size, 0)
    assert.equal(cache.stats().overBudget, false)
    if (i % 4 === 0)
      await new Promise<void>(resolve => setImmediate(resolve))
  }
  cache.dispose()
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal(live, 0)
  assert.equal(cache.stats().reserved, 0)
  if (error >= 0)
    assert.ok(peak <= budget)
  return {
    images: chapters * 10,
    voices: chapters * 100,
    samples,
    estimateError: error,
    budget,
    estimatedPeak,
    peakBytes: peak,
    afterDispose: live,
    predictions,
    cancelled,
    skipped: cache.stats().skippedPredictions,
  }
}
