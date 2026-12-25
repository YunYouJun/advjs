import type { Page } from '@playwright/test'
import type { RouteStep } from './route'
import { Buffer } from 'node:buffer'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'pathe'
import { matchStep } from './route'

export interface CapturedFrameEntry {
  index: number
  file: string
  elapsedMs: number
}

export interface CfrFrameTimelineStats {
  fps: number
  totalDurationMs: number
  capturedFrames: number
  emittedSlots: number
  heldSlots: number
  maxGapMs: number
}

export interface CfrFrameTimeline {
  entries: Array<{ file: string, durationSec: number }>
  stats: CfrFrameTimelineStats
}

export interface DeterministicCaptureResult {
  frameCount: number
  fps: number
  durationMs: number
  framesDir: string
  timelinePath: string
  chapters: string[]
  steps: number
  status: string
  node: string
}

/**
 * Build a timestamped FFmpeg concat timeline from monotonically captured frames so
 * host CPU lag holds prior frames instead of compressing total video duration.
 * Durations are normalized to exactly `emittedSlots / fps`.
 */
export function buildCfrFrameTimeline(params: {
  frames: readonly CapturedFrameEntry[]
  fps: number
  totalDurationMs: number
}): CfrFrameTimeline {
  const { frames, fps } = params
  if (!frames.length)
    throw new Error('Cannot build CFR frame timeline without captured frames')
  const frameStepMs = 1000 / fps
  const lastElapsed = Math.max(0, frames.at(-1)!.elapsedMs)
  const rawTotalDurationMs = Math.max(params.totalDurationMs, lastElapsed + frameStepMs)
  const emittedSlots = Math.max(frames.length, Math.round((rawTotalDurationMs * fps) / 1000))
  const exactTotalDurationMs = (emittedSlots * 1000) / fps

  const entries: Array<{ file: string, durationSec: number }> = []
  let maxGapMs = 0
  let consumedMs = 0

  for (let i = 0; i < frames.length; i++) {
    const current = frames[i]!
    const startMs = i === 0 ? 0 : Math.max(consumedMs, current.elapsedMs)
    const remainingFrames = frames.length - i - 1
    const maxAllowedEnd = Math.max(startMs + 1, exactTotalDurationMs - remainingFrames)
    const rawNextMs = i + 1 < frames.length
      ? Math.min(maxAllowedEnd, Math.max(startMs + 1, frames[i + 1]!.elapsedMs))
      : exactTotalDurationMs
    const gapMs = Math.max(1, rawNextMs - startMs)
    consumedMs = startMs + gapMs
    if (gapMs > maxGapMs)
      maxGapMs = gapMs
    entries.push({
      file: current.file,
      durationSec: Math.round((gapMs / 1000) * 1_000_000) / 1_000_000,
    })
  }

  return {
    entries,
    stats: {
      fps,
      totalDurationMs: Math.round(exactTotalDurationMs),
      capturedFrames: frames.length,
      emittedSlots,
      heldSlots: Math.max(0, emittedSlots - frames.length),
      maxGapMs: Math.round(maxGapMs),
    },
  }
}

function escapeConcatPath(value: string): string {
  return value.replaceAll('\\', '/').replaceAll('\'', '\'\\\'\'')
}

/** Standard FFmpeg ffconcat v1.0 manifest with trailing file repeat to hold final duration. */
export function formatFfconcat(timeline: CfrFrameTimeline): string {
  const lines = ['ffconcat version 1.0']
  for (const entry of timeline.entries) {
    lines.push(`file '${escapeConcatPath(entry.file)}'`)
    lines.push(`duration ${entry.durationSec.toFixed(6)}`)
  }
  const last = timeline.entries.at(-1)
  if (last)
    lines.push(`file '${escapeConcatPath(last.file)}'`)
  return `${lines.join('\n')}\n`
}

export async function writeCfrTimelineFiles(
  framesDir: string,
  timeline: CfrFrameTimeline,
): Promise<{ concatPath: string, metadataPath: string }> {
  const concatPath = join(framesDir, 'frames.ffconcat')
  const metadataPath = join(framesDir, 'timeline.json')
  await writeFile(concatPath, formatFfconcat(timeline), 'utf8')
  await writeFile(metadataPath, `${JSON.stringify({ mode: 'realtime', ...timeline.stats }, null, 2)}\n`, 'utf8')
  return { concatPath, metadataPath }
}

/**
 * Self-contained init script that delegates to native browser clocks during initial boot
 * so loading screens and `--start` work normally, then switches cleanly to a virtual clock
 * with Vue microtask flushing and Web Animations synchronization once `freeze()` is called.
 */
export const DETERMINISTIC_CLOCK_INIT_SCRIPT = `(() => {
  if (window.__advDeterministicClock) return
  const origDateNow = Date.now.bind(Date)
  const origPerfNow = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now.bind(performance)
    : () => origDateNow()
  const origSetTimeout = window.setTimeout.bind(window)
  const origClearTimeout = window.clearTimeout.bind(window)
  const origSetInterval = window.setInterval.bind(window)
  const origClearInterval = window.clearInterval.bind(window)
  const origRaf = window.requestAnimationFrame.bind(window)
  const origCancelRaf = window.cancelAnimationFrame.bind(window)

  let frozen = false
  let baseEpoch = origDateNow()
  let nowMs = 0
  let nextTimerId = 1_000_000
  let nextRafId = 1_000_000
  const timers = new Map()
  const rafs = new Map()
  const nativeRafs = new Map()
  const freezeListeners = new Set()
  const animStartTime = new WeakMap()
  const errors = []

  Date.now = () => (frozen ? Math.round(baseEpoch + nowMs) : origDateNow())
  if (typeof performance !== 'undefined') {
    Object.defineProperty(performance, 'now', {
      configurable: true,
      value: () => (frozen ? nowMs : origPerfNow()),
    })
  }

  const clearTimerEntry = (id) => {
    const key = Number(id)
    const entry = timers.get(key)
    if (!entry) {
      if (!frozen) {
        origClearTimeout(id)
        origClearInterval(id)
      }
      return
    }
    timers.delete(key)
    if (entry.nativeTimeoutId !== undefined) origClearTimeout(entry.nativeTimeoutId)
    if (entry.nativeIntervalId !== undefined) origClearInterval(entry.nativeIntervalId)
  }

  const scheduleTimer = (fn, delay, repeat, args) => {
    const ms = Math.max(0, Number(delay) || 0)
    const interval = repeat ? Math.max(1, ms) : 0
    if (!frozen) {
      if (typeof fn !== 'function') {
        return repeat ? origSetInterval(fn, delay, ...args) : origSetTimeout(fn, delay, ...args)
      }
      const id = nextTimerId++
      const entry = { id, fn, args, interval, dueAt: 0, dueRealMs: origPerfNow() + ms }
      if (repeat) {
        entry.nativeIntervalId = origSetInterval(() => {
          if (!timers.has(id)) return
          entry.dueRealMs = origPerfNow() + interval
          fn(...args)
        }, ms)
      } else {
        entry.nativeTimeoutId = origSetTimeout(() => {
          if (!timers.has(id)) return
          timers.delete(id)
          fn(...args)
        }, ms)
      }
      timers.set(id, entry)
      return id
    }
    if (typeof fn !== 'function') return 0
    const id = nextTimerId++
    timers.set(id, { id, fn, args, interval, dueAt: nowMs + ms })
    return id
  }
  window.setTimeout = (fn, delay, ...args) => scheduleTimer(fn, delay, false, args)
  window.clearTimeout = clearTimerEntry
  window.setInterval = (fn, delay, ...args) => scheduleTimer(fn, delay, true, args)
  window.clearInterval = clearTimerEntry
  window.requestAnimationFrame = (cb) => {
    if (typeof cb !== 'function') return frozen ? 0 : origRaf(cb)
    const id = nextRafId++
    if (!frozen) {
      const nativeId = origRaf((ts) => {
        if (!nativeRafs.has(id)) return
        nativeRafs.delete(id)
        cb(ts)
      })
      nativeRafs.set(id, { nativeId, cb })
      return id
    }
    rafs.set(id, cb)
    return id
  }
  window.cancelAnimationFrame = (id) => {
    const key = Number(id)
    const nativeEntry = nativeRafs.get(key)
    if (nativeEntry) {
      nativeRafs.delete(key)
      origCancelRaf(nativeEntry.nativeId)
    }
    rafs.delete(key)
  }

  const syncAnimations = () => {
    let active = 0
    if (typeof document !== 'undefined' && typeof document.getAnimations === 'function') {
      for (const anim of document.getAnimations()) {
        if (!animStartTime.has(anim)) {
          const existing = typeof anim.currentTime === 'number' && Number.isFinite(anim.currentTime)
            ? anim.currentTime
            : 0
          animStartTime.set(anim, nowMs - existing)
        }
        const elapsed = Math.max(0, nowMs - animStartTime.get(anim))
        try {
          if (anim.playState !== 'paused') anim.pause()
          anim.currentTime = elapsed
          active++
        } catch {}
      }
    }
    return active
  }

  const drainMicrotasks = async () => {
    await Promise.resolve()
    await Promise.resolve()
  }

  const flushAt = async (targetMs) => {
    const safeTarget = Math.max(nowMs, targetMs)
    let firedTimers = 0
    let guard = 0
    while (true) {
      let due = null
      for (const entry of timers.values()) {
        if (entry.dueAt <= safeTarget && (!due || entry.dueAt < due.dueAt || (entry.dueAt === due.dueAt && entry.id < due.id))) {
          due = entry
        }
      }
      if (!due) break
      if (guard++ >= 500) {
        errors.push('Deterministic timer storm exceeded 500 callbacks in one tick')
        break
      }
      nowMs = Math.max(nowMs, due.dueAt)
      if (due.interval > 0) {
        due.dueAt = nowMs + due.interval
      } else {
        timers.delete(due.id)
      }
      firedTimers++
      try { due.fn(...due.args) } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err))
      }
    }
    nowMs = Math.max(nowMs, safeTarget)
    const pendingRafs = Array.from(rafs.values())
    rafs.clear()
    for (const cb of pendingRafs) {
      try { cb(nowMs) } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err))
      }
    }
    await drainMicrotasks()
    const activeAnimations = syncAnimations()
    return { nowMs, firedTimers, firedRafs: pendingRafs.length, activeAnimations, errors: errors.slice() }
  }

  window.__advDeterministicClock = {
    isFrozen: () => frozen,
    realNow: origDateNow,
    now: () => (frozen ? nowMs : origPerfNow()),
    pendingTimers: () => timers.size,
    pendingRafs: () => rafs.size,
    errors: () => errors.slice(),
    onFreeze(cb) {
      if (typeof cb !== 'function' || frozen) return () => {}
      freezeListeners.add(cb)
      return () => freezeListeners.delete(cb)
    },
    freeze() {
      if (!frozen) {
        const realNow = origPerfNow()
        frozen = true
        nowMs = realNow
        baseEpoch = origDateNow() - nowMs
        for (const entry of timers.values()) {
          if (entry.nativeTimeoutId !== undefined) {
            origClearTimeout(entry.nativeTimeoutId)
            delete entry.nativeTimeoutId
            entry.dueAt = Math.max(nowMs, entry.dueRealMs ?? realNow)
          }
          if (entry.nativeIntervalId !== undefined) {
            origClearInterval(entry.nativeIntervalId)
            delete entry.nativeIntervalId
            entry.dueAt = Math.max(nowMs, entry.dueRealMs ?? realNow)
          }
        }
        for (const [id, entry] of nativeRafs.entries()) {
          origCancelRaf(entry.nativeId)
          rafs.set(id, entry.cb)
        }
        nativeRafs.clear()
        const listeners = Array.from(freezeListeners)
        freezeListeners.clear()
        for (const cb of listeners) {
          try { cb() } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
      }
      return { frozen, nowMs }
    },
    syncAnimations,
    async advance(deltaMs) {
      if (!frozen) this.freeze()
      const target = nowMs + Math.max(0, Number(deltaMs) || 0)
      return await flushAt(target)
    },
  }
})()`

async function waitForVoiceLoad(page: Page, signal: AbortSignal, maxWaitMs: number): Promise<void> {
  const deadline = Date.now() + maxWaitMs
  while (true) {
    signal.throwIfAborted()
    const loading = await page.evaluate(() => {
      const tracks = (window as any).$adv?.$audio?.inspect?.()?.tracks
      return Array.isArray(tracks) && tracks.some((track: { bus?: string, status?: string }) => track?.bus === 'voice' && track?.status === 'loading')
    })
    if (!loading)
      return
    if (Date.now() >= deadline)
      throw new Error(`Timed out waiting for voice track to finish loading after ${maxWaitMs}ms`)
    await new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>
      const onAbort = () => {
        clearTimeout(timer)
        reject(signal.reason ?? new Error('Aborted'))
      }
      timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }, 10)
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
}

/**
 * Freeze the virtual clock at recording start, step strictly by `1000 / fps` per frame,
 * and capture every PNG deterministically via CDP `Page.captureScreenshot`.
 */
export async function captureDeterministicFrames(params: {
  page: Page
  framesDir: string
  fps: number
  steps: RouteStep[]
  delay: number
  until?: string
  timeoutMs: number
  signal: AbortSignal
}): Promise<DeterministicCaptureResult> {
  const { page, framesDir, fps, steps, delay, until, signal } = params
  await mkdir(framesDir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const stepMs = 1000 / fps
  const maxFrames = Math.max(10, Math.ceil((params.timeoutMs / 1000) * fps))
  const chapters: string[] = []
  let routeIndex = 0
  let frameCount = 0
  let lastKey = ''
  let lastAdvanceAtMs = 0
  let virtualNowMs = 0
  let endTailRemainingFrames = -1
  let finished = false
  let status = 'playing'
  let node = ''

  try {
    await page.waitForFunction(() => {
      const state = (window as any).$adv?.store?.state
      return Boolean(state?.cursor?.nodeId && state.status !== 'idle')
    }, undefined, { timeout: Math.max(1000, params.timeoutMs) })
    const initialTick = await page.evaluate(async () => {
      const clock = (window as any).__advDeterministicClock
      clock?.freeze()
      return await clock?.advance(0)
    })
    if (initialTick && Number.isFinite(Number(initialTick.nowMs))) {
      virtualNowMs = Number(initialTick.nowMs)
      lastAdvanceAtMs = virtualNowMs
    }

    while (!signal.aborted && frameCount < maxFrames) {
      await waitForVoiceLoad(page, signal, Math.min(10_000, params.timeoutMs))
      const state = await page.evaluate(() => {
        const adv = (window as any).$adv
        const storeState = adv?.store?.state ?? {}
        const cursor = storeState.cursor ?? { chapterId: 'unknown', nodeId: 'unknown' }
        const current = adv?.store?.current
        const options = Array.isArray(current?.data?.options) ? current.data.options : []
        const audioError = typeof adv?.$audio?.inspect === 'function'
          ? adv.$audio.inspect()?.errors?.[0]
          : undefined
        return {
          chapter: String(cursor.chapterId ?? 'unknown'),
          node: String(cursor.nodeId ?? 'unknown'),
          status: String(storeState.status ?? 'playing'),
          speaking: Boolean(adv?.$audio?.voicePlaying?.value),
          audioError: audioError ? `${audioError.assetId}: ${audioError.message}` : undefined,
          hasAuto: Boolean(typeof adv?.$auto?.toggle === 'function' && adv?.$auto?.delay && 'value' in adv.$auto.delay),
          choices: storeState.status === 'waiting-choice'
            ? options.map((o: { id?: string }) => String(o?.id ?? '')).filter(Boolean)
            : [],
          activity: typeof storeState.pendingActivity?.type === 'string' ? storeState.pendingActivity.type : undefined,
        }
      })

      status = state.status
      node = state.node
      if (state.audioError)
        throw new Error(`Audio failed for ${state.audioError}`)
      if (state.status === 'error')
        throw new Error(`Runtime error at ${state.chapter}/${state.node}`)
      if (chapters.at(-1) !== state.chapter)
        chapters.push(state.chapter)

      const key = `${state.chapter}/${state.node}/${state.status}`
      if (key !== lastKey) {
        lastKey = key
        lastAdvanceAtMs = virtualNowMs
      }

      // Capture exact virtual frame BEFORE advancing the clock to the next tick.
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      frameCount += 1
      await writeFile(join(framesDir, `frame-${String(frameCount).padStart(6, '0')}.png`), Buffer.from(data, 'base64'))

      const atTargetEnd = state.status === 'ended' || Boolean(until && state.chapter === until)
      if (atTargetEnd) {
        if (state.hasAuto)
          await page.evaluate(() => (window as any).$adv?.$auto?.stop?.())
        if (!state.speaking) {
          if (endTailRemainingFrames < 0) {
            if (until && state.chapter !== until)
              throw new Error(`Did not reach ${until}`)
            if (routeIndex !== steps.length)
              throw new Error(`Unused route steps: ${steps.length - routeIndex}`)
            endTailRemainingFrames = Math.round((1200 * fps) / 1000)
          }
          if (endTailRemainingFrames === 0) {
            finished = true
            break
          }
          endTailRemainingFrames -= 1
        }
      }
      else if (!state.speaking && (state.status === 'waiting-choice' || state.status === 'waiting-activity')) {
        const step = matchStep(steps[routeIndex++], state.chapter, state.choices, state.activity)
        if ('choice' in step) {
          await page.evaluate(id => (window as any).$adv?.runtime?.choose?.(id), step.choice)
        }
        else if ('result' in step) {
          await page.evaluate(result => (window as any).$adv?.runtime?.completeActivity?.(result), step.result as unknown)
        }
        else {
          for (const action of step.actions) {
            const target = page.locator(action.selector)
            if (action.fill === undefined)
              await target.click()
            else
              await target.fill(action.fill)
          }
        }
      }
      else if (state.hasAuto && state.status === 'playing') {
        // Delegate typewriter completion, pagination, and voice gating to $auto under the virtual clock.
        await page.evaluate((nextDelay: number) => {
          const auto = (window as any).$adv?.$auto
          if (!auto)
            return
          if (auto.delay)
            auto.delay.value = nextDelay
          if (!auto.enabled?.value)
            auto.toggle()
        }, delay)
      }
      else if (
        !state.speaking
        && state.status === 'playing'
        && virtualNowMs - lastAdvanceAtMs >= delay
      ) {
        await page.evaluate(async () => {
          const adv = (window as any).$adv
          if (typeof adv?.runtime?.next === 'function')
            await adv.runtime.next()
          else if (typeof adv?.$nav?.next === 'function')
            await adv.$nav.next()
        })
        lastAdvanceAtMs = virtualNowMs
      }

      const tick = await page.evaluate(async (deltaMs: number) => {
        return await (window as any).__advDeterministicClock.advance(deltaMs)
      }, stepMs)
      if (Array.isArray(tick.errors) && tick.errors.length > 0)
        throw new Error(`Deterministic clock callback error: ${tick.errors[0]}`)
      virtualNowMs = Number(tick.nowMs)
    }

    if (!finished) {
      signal.throwIfAborted()
      throw new Error(`Deterministic export did not reach end before limit (${frameCount} frames, status=${status}, node=${node})`)
    }
    if (frameCount < 1)
      throw new Error('No frames captured during deterministic frame export')

    const totalDurationMs = Math.max(1, Math.round(frameCount * stepMs))
    const timelinePath = join(framesDir, 'timeline.json')
    await writeFile(timelinePath, `${JSON.stringify({
      mode: 'deterministic',
      fps,
      totalDurationMs,
      capturedFrames: frameCount,
      emittedSlots: frameCount,
      droppedSlots: 0,
    }, null, 2)}\n`, 'utf8')

    return {
      frameCount,
      fps,
      durationMs: totalDurationMs,
      framesDir,
      timelinePath,
      chapters,
      steps: routeIndex,
      status,
      node,
    }
  }
  finally {
    await cdp.detach().catch(() => undefined)
  }
}
