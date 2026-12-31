import type { RuntimeSnapshot } from '../packages/runtime/src'
import { createBrowserRuntimeStorage } from '../packages/client/runtime/storage'

export async function measure(raw: string) {
  const sample: RuntimeSnapshot = JSON.parse(raw)
  const prefix = `benchmark:${crypto.randomUUID()}:`
  const store = createBrowserRuntimeStorage({ prefix })
  const keys = () => Object.keys(localStorage).filter(key => key.startsWith(prefix))
  try {
    return await exercise()
  }
  finally {
    for (const key of keys())
      localStorage.removeItem(key)
  }

  async function exercise() {
    // The browser's origin-wide estimate is separate from localStorage's
    // actual limit, which the backup loop below probes independently.
    const estimate = await navigator.storage?.estimate().catch(() => undefined)
    const availableOriginBytes = estimate?.quota != null && estimate.usage != null
      ? Math.max(0, estimate.quota - estimate.usage)
      : null
    let sampledHeapPeakBytes: number | null = null
    function sampleHeap() {
      const bytes = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
      if (bytes !== undefined)
        sampledHeapPeakBytes = Math.max(sampledHeapPeakBytes ?? 0, bytes)
    }
    const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    const longTasks: number[] = []
    const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(item => item.duration)))
    if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
      observer.observe({ type: 'longtask' })
    const results = []
    for (const every of [1, 4]) {
      const timings = []
      const recovered: number[] = []
      longTasks.length = 0
      for (let n = 1; n <= 12; n++) {
        // The 4th, 8th and 12th operations are mandatory checkpoints.
        if (n % every)
          continue
        await nextFrame()
        const start = performance.now()
        await store.set({ id: 'active', snapshot: sample, updatedAt: n })
        timings.push(performance.now() - start)
        sampleHeap()
        if (n % 4 === 0) {
          await nextFrame()
          const saved = await store.get('active')
          if (saved?.updatedAt !== n || JSON.stringify(saved.snapshot) !== raw)
            throw new Error(`Missing mandatory checkpoint ${n}`)
          recovered.push(n)
          sampleHeap()
        }
      }
      await nextFrame()
      await nextFrame()
      timings.sort((a, b) => a - b)
      results.push({
        every,
        writes: timings.length,
        recovered,
        totalMs: timings.reduce((a, b) => a + b, 0),
        p95Ms: timings[Math.ceil(timings.length * 0.95) - 1],
        longTasks: longTasks.length,
        longestTaskMs: Math.max(0, ...longTasks),
      })
    }
    observer.disconnect()
    let copies = 0
    let quotaExceeded = false
    // One active generation stays available for recovery throughout the test.
    for (; copies < 32; copies++) {
      try {
        await store.set({ id: String(copies), updatedAt: copies, snapshot: sample })
        sampleHeap()
      }
      catch (cause) {
        if (!(cause instanceof DOMException) || cause.name !== 'QuotaExceededError')
          throw cause
        quotaExceeded = true
        break
      }
    }
    const active = await store.get('active')
    if (JSON.stringify(active?.snapshot) !== raw)
      throw new Error('Quota test changed the active snapshot')
    const usedChars = keys().reduce((sum, key) => sum + key.length + (localStorage.getItem(key)?.length ?? 0), 0)
    // Free one backup if full, then verify that a fresh two-phase commit can replace the active slot.
    if (quotaExceeded && copies)
      await store.remove(String(copies - 1))
    await store.set({ id: 'active', updatedAt: 13, snapshot: sample })
    const retried = await store.get('active')
    if (retried?.updatedAt !== 13 || JSON.stringify(retried.snapshot) !== raw)
      throw new Error('Could not save after releasing a backup')
    sampleHeap()
    return { checkpoints: sample.checkpoints.length, results, availableOriginBytes, sampledHeapPeakBytes, usedChars, backupCopies: copies, quotaExceeded, retryVerified: true }
  }
}
