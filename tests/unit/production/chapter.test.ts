import { describe, expect, it, vi } from 'vitest'
import { createChapterCache } from '../../../packages/assets/src/chapter'

describe('chapter cache', () => {
  it('shares, pins, evicts and releases once', async () => {
    const release = vi.fn()
    const load = vi.fn(async (key: string) => ({ value: key, bytes: 5, release }))
    const cache = createChapterCache({ load, budget: 8 })
    const progress = vi.fn()
    await cache.enter(['a', 'a', 'b'], [], progress)
    expect(progress).toHaveBeenLastCalledWith(2, 2)
    expect(cache.stats().overBudget).toBe(true)
    await cache.enter(['b'], ['c'])
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('b')).toBe('b')
    expect(load).toHaveBeenCalledTimes(3)
    cache.dispose()
    expect(release).toHaveBeenCalledTimes(3)
    expect(cache.stats().bytes).toBe(0)
  })

  it('ignores a late A after A → B → A even when the loader does not abort', async () => {
    const release = vi.fn()
    let finish!: () => void
    let n = 0
    const cache = createChapterCache({
      budget: 20,
      async load(key, signal) {
        const id = ++n
        if (id === 1) {
          await new Promise<void>((resolve) => {
            finish = resolve
          })
          expect(signal.aborted).toBe(true)
        }
        return { value: key + id, bytes: 1, release }
      },
    })
    const old = cache.enter(['a'])
    await cache.enter(['b'])
    await cache.enter(['a'])
    expect((await old).stale).toBe(true)
    finish()
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    expect(cache.get('a')).toBe('a3')
    cache.dispose()
  })

  it('bounds concurrency, retries failures and accepts a later retry', async () => {
    let calls = 0
    const cache = createChapterCache({
      concurrency: 1,
      retries: 1,
      budget: 8,
      async load(key) {
        if (++calls <= 2)
          throw new Error('offline')
        return { value: key, bytes: 1 }
      },
    })
    expect((await cache.enter(['a', 'b'])).failures.has('a')).toBe(true)
    expect((await cache.enter(['a'])).failures.size).toBe(0)
    expect(calls).toBe(4)
    cache.dispose()
  })
})

it('reserves concurrent decodes before allocating and promotes an in-flight prediction', async () => {
  let live = 0
  let peak = 0
  const load = vi.fn(async (key: string) => {
    live += 5
    peak = Math.max(peak, live)
    return {
      bytes: 5,
      value: key,
      release() {
        live -= 5
      },
    }
  })
  const cache = createChapterCache({ budget: 10, concurrency: 2, estimate: () => 5, load })
  await cache.enter(['a', 'b'])
  await cache.enter(['c'], ['d'])
  await cache.enter(['d'])
  expect(peak).toBe(10)
  expect(load).toHaveBeenCalledTimes(4)
  expect(cache.stats().reserved).toBe(0)
  cache.dispose()
  expect(live).toBe(0)
})

it('skips prediction when the current resource consumes the entire budget', async () => {
  let live = 0
  let peak = 0
  const load = vi.fn(async (key: string) => {
    live += 8
    peak = Math.max(peak, live)
    return {
      value: key,
      bytes: 8,
      release() {
        live -= 8
      },
    }
  })
  const cache = createChapterCache({ budget: 8, concurrency: 1, estimate: () => 8, load })
  await cache.enter(['current'], ['future'])
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(load.mock.calls.map(([key]) => key)).toEqual(['current'])
  expect(peak).toBe(8)
  await cache.enter(['future'])
  expect(cache.get('future')).toBe('future')
  cache.dispose()
  expect(live).toBe(0)
})

it('reserves foreground work before admitting predictions and releases a timed-out late result', async () => {
  vi.useFakeTimers()
  try {
    const release = vi.fn()
    let finish!: () => void
    const started: string[] = []
    const cache = createChapterCache({
      budget: 8,
      concurrency: 1,
      timeoutMs: 50,
      estimate: () => 8,
      async load(key) {
        started.push(key)
        if (key === 'stuck')
          await new Promise<void>((resolve) => { finish = resolve })
        return { value: key, bytes: 8, release }
      },
    })
    const old = cache.enter(['stuck'])
    const next = cache.enter(['next'], ['later'])
    expect((await old).stale).toBe(true)
    await vi.advanceTimersByTimeAsync(50)
    expect((await next).failures.size).toBe(0)
    expect(started).toEqual(['stuck', 'next'])
    expect(cache.stats()).toMatchObject({ reserved: 0, skippedPredictions: 1, bytes: 8 })
    finish()
    await vi.advanceTimersByTimeAsync(1)
    expect(cache.get('stuck')).toBeUndefined()
    expect(release).toHaveBeenCalledTimes(1)
    cache.dispose()
    expect(release).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  }
  finally {
    vi.useRealTimers()
  }
})

it('drops expired reservations and permits retry after a current decode timed out', async () => {
  const cache = createChapterCache({
    budget: 8,
    timeoutMs: 15,
    estimate: () => 8,
    load: vi.fn().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue({ value: 'ok', bytes: 8 }),
  })
  const result = await cache.enter(['a'])
  expect(result.failures.get('a')).toMatchObject({ name: 'TimeoutError' })
  expect(cache.stats().reserved).toBe(0)
  expect((await cache.enter(['a'])).failures.size).toBe(0)
  expect(cache.get('a')).toBe('ok')
  cache.dispose()
})

it('does not evict a warm entry for a prediction that cannot fit even in an empty cache', async () => {
  const load = vi.fn(async (key: string) => ({ value: key, bytes: 4 }))
  const cache = createChapterCache({ budget: 8, concurrency: 3, estimate: k => k === 'big' ? 10 : 4, load })
  await cache.enter(['cold'])
  await cache.enter(['hot'], ['big'])
  expect(cache.get('cold')).toBe('cold')
  expect(load).toHaveBeenCalledTimes(2)
  expect(cache.stats().skippedPredictions).toBe(1)
  cache.dispose()
})

it('accounts for underestimation separately from unavoidable foreground overflow', async () => {
  const cache = createChapterCache({
    budget: 10,
    estimate: () => 5,
    load: async key => ({ value: key, bytes: 7 }),
  })
  await cache.enter(['one', 'two'], ['never'])
  expect(cache.stats()).toMatchObject({ overBudget: true, pinnedBytes: 14, underestimatedBytes: 4, skippedPredictions: 1 })
  cache.dispose()
})
