/** Use immutable, revision-qualified keys. Only the host knows how to release decoded resources. */
export interface ChapterResource<T> {
  value: T
  bytes: number
  release?: () => void
}

export interface ChapterCacheOptions<T> {
  budget: number
  concurrency?: number
  retries?: number
  /** Entire job including retries. A loader may ignore AbortSignal while decoding. */
  timeoutMs?: number
  /** Evict cold entries before starting a decode when its size is predictable. */
  estimate?: (key: string) => number
  load: (key: string, signal: AbortSignal) => Promise<ChapterResource<T>>
}

interface Job {
  controller: AbortController
  promise: Promise<void>
  resolve: () => void
  reject: (error: unknown) => void
  started: boolean
  expire?: () => void
}

/** One active chapter per cache. The budget is soft only for pinned resources. */
export function createChapterCache<T>(options: ChapterCacheOptions<T>) {
  const { budget, concurrency = 4, retries = 0, timeoutMs = 30_000 } = options
  if (![budget, concurrency, retries].every(Number.isSafeInteger) || budget < 0 || concurrency < 1 || retries < 0)
    throw new RangeError('Invalid resource budget, concurrency or retry count')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647)
    throw new RangeError('Invalid chapter load timeout')
  const cache = new Map<string, ChapterResource<T>>()
  const jobs = new Map<string, Job>()
  let pinned = new Set<string>()
  let bytes = 0
  let reserved = 0
  const active = new Set<Job>()
  let skippedPredictions = 0
  let underestimatedBytes = 0
  let timeouts = 0
  let revision = 0
  let closed = false

  function drop(key: string) {
    const item = cache.get(key)!
    cache.delete(key)
    bytes -= item.bytes
    item.release?.()
  }

  function trim() {
    for (const key of cache.keys()) {
      if (bytes + reserved <= budget)
        break
      if (!pinned.has(key))
        drop(key)
    }
  }

  function pinnedBytes() {
    let total = 0
    for (const key of pinned)
      total += cache.get(key)?.bytes ?? 0
    return total
  }

  async function run(key: string, job: Job) {
    const estimate = options.estimate?.(key) ?? 0
    if (!Number.isSafeInteger(estimate) || estimate < 0)
      throw new RangeError(`Invalid resource estimate for ${key}`)
    // Check the best case before evicting anything. A miss here must not
    // consume network, discard warm entries or block a subsequent promotion.
    if (!pinned.has(key) && pinnedBytes() + reserved + (options.estimate ? estimate : 1) > budget) {
      skippedPredictions++
      jobs.delete(key)
      return
    }
    reserved += estimate
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      trim()
      const deadline = new Promise<never>((_, reject) => {
        job.expire = () => reject(job.controller.signal.reason)
        timer = setTimeout(() => {
          timeouts++
          const error = new Error(`Chapter load timed out: ${key}`)
          error.name = 'TimeoutError'
          job.controller.abort(error)
          reject(error)
        }, timeoutMs)
      })
      const item = await Promise.race([load(key, job), deadline])
      if (job.controller.signal.aborted) {
        item.release?.()
        job.controller.signal.throwIfAborted()
      }
      if (options.estimate)
        underestimatedBytes += Math.max(0, item.bytes - estimate)
      cache.set(key, item)
      bytes += item.bytes
    }
    finally {
      clearTimeout(timer)
      job.expire = undefined
      reserved -= estimate
      trim()
    }
  }

  async function load(key: string, job: Job) {
    const signal = job.controller.signal
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      let item: ChapterResource<T>
      try {
        item = await options.load(key, signal)
      }
      catch (error) {
        if (attempt >= retries || signal.aborted)
          throw error
        continue
      }
      if (signal.aborted || !Number.isSafeInteger(item.bytes) || item.bytes < 0) {
        item.release?.()
        signal.throwIfAborted()
        throw new RangeError(`Invalid resource size for ${key}`)
      }
      return item
    }
  }

  function pump() {
    for (const [key, job] of jobs) {
      if (active.size >= concurrency)
        break
      if (job.started)
        continue
      job.started = true
      active.add(job)
      void run(key, job).then(job.resolve, job.reject).finally(() => {
        if (jobs.get(key) === job)
          jobs.delete(key)
        active.delete(job)
        pump()
      })
    }
  }

  function request(key: string) {
    const item = cache.get(key)
    if (item) {
      cache.delete(key)
      cache.set(key, item)
      return Promise.resolve()
    }
    let job = jobs.get(key)
    if (!job) {
      let resolve!: () => void
      let reject!: (error: unknown) => void
      const promise = new Promise<void>((yes, no) => {
        resolve = yes
        reject = no
      })
      job = { controller: new AbortController(), started: false, promise, resolve, reject }
    }
    // Reorder queued work when a prefetch becomes a foreground request.
    jobs.delete(key)
    jobs.set(key, job)
    return job.promise
  }

  function cancelExcept(keep: Set<string>) {
    for (const [key, job] of jobs) {
      if (keep.has(key))
        continue
      jobs.delete(key)
      job.controller.abort()
      job.reject(job.controller.signal.reason)
    }
  }

  async function enter(required: string[], predicted: string[] = [], progress?: (done: number, total: number) => void) {
    if (closed)
      throw new Error('Chapter cache disposed')
    const mine = ++revision
    pinned = new Set(required)
    const total = pinned.size
    const failures = new Map<string, unknown>()
    let done = 0
    const ahead = new Set(predicted.filter(key => !pinned.has(key)))
    cancelExcept(new Set([...pinned, ...ahead]))
    trim()
    const tasks = Array.from(pinned, async (key) => {
      try {
        await request(key)
      }
      catch (error) {
        failures.set(key, error)
      }
      if (mine === revision)
        progress?.(++done, total)
    })
    for (const key of ahead)
      void request(key).catch(() => {})
    pump()
    await Promise.all(tasks)
    return { stale: mine !== revision, failures }
  }

  /** Observe one foreground load without serializing independent renderers on a slow sibling. */
  async function whenReady(key: string) {
    if (closed || !pinned.has(key))
      return
    const job = jobs.get(key)
    if (job)
      await job.promise
    return pinned.has(key) ? cache.get(key)?.value : undefined
  }

  function dispose() {
    closed = true
    revision++
    pinned.clear()
    cancelExcept(pinned)
    for (const job of active)
      job.expire?.()
    for (const key of cache.keys())
      drop(key)
  }

  return {
    enter,
    whenReady,
    dispose,
    get: (key: string) => cache.get(key)?.value,
    stats: () => ({
      bytes,
      reserved,
      entries: cache.size,
      pending: jobs.size,
      overBudget: bytes > budget,
      pinnedBytes: pinnedBytes(),
      skippedPredictions,
      underestimatedBytes,
      timeouts,
    }),
  }
}
