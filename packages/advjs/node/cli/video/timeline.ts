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
  const totalDurationMs = Math.max(params.totalDurationMs, lastElapsed + frameStepMs)
  const entries: Array<{ file: string, durationSec: number }> = []
  let maxGapMs = 0

  for (let i = 0; i < frames.length; i++) {
    const current = frames[i]!
    const startMs = i === 0 ? 0 : Math.max(0, current.elapsedMs)
    const nextMs = i + 1 < frames.length
      ? Math.max(startMs + 1, frames[i + 1]!.elapsedMs)
      : Math.max(startMs + 1, totalDurationMs)
    const gapMs = Math.max(1, nextMs - startMs)
    if (gapMs > maxGapMs)
      maxGapMs = gapMs
    entries.push({
      file: current.file,
      durationSec: Math.round((gapMs / 1000) * 1_000_000) / 1_000_000,
    })
  }

  const emittedSlots = Math.max(1, Math.round((totalDurationMs * fps) / 1000))
  return {
    entries,
    stats: {
      fps,
      totalDurationMs: Math.round(totalDurationMs),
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
 * Self-contained init script that installs a deterministic virtual clock and
 * locks active Web Animations (`document.getAnimations()`) to virtual ticks.
 */
export const DETERMINISTIC_CLOCK_INIT_SCRIPT = `(() => {
  if (window.__advDeterministicClock) return
  const baseEpoch = Date.now()
  let nowMs = 0
  let nextTimerId = 1
  let nextRafId = 1
  const timers = new Map()
  const rafs = new Map()
  const animStartTime = new WeakMap()

  const origNow = Date.now.bind(Date)
  Date.now = () => Math.round(baseEpoch + nowMs)
  if (typeof performance !== 'undefined') {
    Object.defineProperty(performance, 'now', {
      configurable: true,
      value: () => nowMs,
    })
  }

  const scheduleTimer = (fn, delay, repeat, args) => {
    if (typeof fn !== 'function') return 0
    const ms = Math.max(0, Number(delay) || 0)
    const id = nextTimerId++
    timers.set(id, { id, fn, args, interval: repeat ? Math.max(1, ms) : 0, dueAt: nowMs + ms })
    return id
  }
  window.setTimeout = (fn, delay, ...args) => scheduleTimer(fn, delay, false, args)
  window.clearTimeout = (id) => { timers.delete(Number(id)) }
  window.setInterval = (fn, delay, ...args) => scheduleTimer(fn, delay, true, args)
  window.clearInterval = (id) => { timers.delete(Number(id)) }
  window.requestAnimationFrame = (cb) => {
    if (typeof cb !== 'function') return 0
    const id = nextRafId++
    rafs.set(id, cb)
    return id
  }
  window.cancelAnimationFrame = (id) => { rafs.delete(Number(id)) }

  const syncAnimations = () => {
    let active = 0
    if (typeof document !== 'undefined' && typeof document.getAnimations === 'function') {
      for (const anim of document.getAnimations()) {
        if (!animStartTime.has(anim)) {
          animStartTime.set(anim, nowMs)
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

  const flushAt = (targetMs) => {
    let firedTimers = 0
    let guard = 0
    while (guard++ < 500) {
      let due = null
      for (const entry of timers.values()) {
        if (entry.dueAt <= targetMs && (!due || entry.dueAt < due.dueAt || (entry.dueAt === due.dueAt && entry.id < due.id))) {
          due = entry
        }
      }
      if (!due) break
      nowMs = due.dueAt
      if (due.interval > 0) {
        due.dueAt = nowMs + due.interval
      } else {
        timers.delete(due.id)
      }
      firedTimers++
      try { due.fn(...due.args) } catch (err) { console.error(err) }
    }
    nowMs = targetMs
    const pendingRafs = Array.from(rafs.values())
    rafs.clear()
    for (const cb of pendingRafs) {
      try { cb(nowMs) } catch (err) { console.error(err) }
    }
    const activeAnimations = syncAnimations()
    return { nowMs, firedTimers, firedRafs: pendingRafs.length, activeAnimations }
  }

  window.__advDeterministicClock = {
    originEpoch: baseEpoch,
    realNow: origNow,
    now: () => nowMs,
    pendingTimers: () => timers.size,
    pendingRafs: () => rafs.size,
    syncAnimations,
    advance(deltaMs) {
      const target = nowMs + Math.max(0, Number(deltaMs) || 0)
      return flushAt(target)
    },
  }
})()`

/**
 * Step the virtual clock strictly by `1000 / fps` per frame and capture every PNG
 * deterministically via CDP `Page.captureScreenshot` with zero dropped slots.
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
  let status = 'playing'
  let node = ''

  try {
    // Flush initial queued RAFs / microtasks at virtual t = 0 without advancing past frame 0.
    await page.evaluate(() => {
      (window as any).__advDeterministicClock?.advance(0)
    })

    while (!signal.aborted && frameCount < maxFrames) {
      const state = await page.evaluate(() => {
        const adv = (window as any).$adv
        const storeState = adv?.store?.state ?? {}
        const cursor = storeState.cursor ?? { chapterId: 'unknown', nodeId: 'unknown' }
        const current = adv?.store?.current
        const options = Array.isArray(current?.data?.options) ? current.data.options : []
        return {
          chapter: String(cursor.chapterId ?? 'unknown'),
          node: String(cursor.nodeId ?? 'unknown'),
          status: String(storeState.status ?? 'playing'),
          speaking: Boolean(adv?.$audio?.voicePlaying?.value),
          choices: storeState.status === 'waiting-choice'
            ? options.map((o: { id?: string }) => String(o?.id ?? '')).filter(Boolean)
            : [],
          activity: typeof storeState.pendingActivity?.type === 'string' ? storeState.pendingActivity.type : undefined,
        }
      })

      status = state.status
      node = state.node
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
      if (atTargetEnd && !state.speaking) {
        if (endTailRemainingFrames < 0) {
          if (until && state.chapter !== until)
            throw new Error(`Did not reach ${until}`)
          if (routeIndex !== steps.length)
            throw new Error(`Unused route steps: ${steps.length - routeIndex}`)
          endTailRemainingFrames = Math.max(0, Math.round((Math.min(delay, 200) * fps) / 1000))
        }
        if (endTailRemainingFrames === 0)
          break
        endTailRemainingFrames -= 1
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
      else if (
        !state.speaking
        && state.status === 'playing'
        && delay > 0
        && virtualNowMs - lastAdvanceAtMs >= delay
      ) {
        await page.evaluate(async () => {
          const adv = (window as any).$adv
          if (typeof adv?.$nav?.next === 'function')
            await adv.$nav.next()
        })
        lastAdvanceAtMs = virtualNowMs
      }

      const tick = await page.evaluate((deltaMs: number) => {
        return (window as any).__advDeterministicClock.advance(deltaMs)
      }, stepMs)
      virtualNowMs = Number(tick.nowMs)
    }

    if (frameCount < 1)
      throw new Error('No frames captured during deterministic frame export')

    const timelinePath = join(framesDir, 'timeline.json')
    await writeFile(timelinePath, `${JSON.stringify({
      mode: 'deterministic',
      fps,
      totalDurationMs: Math.round(virtualNowMs),
      capturedFrames: frameCount,
      emittedSlots: frameCount,
      droppedSlots: 0,
    }, null, 2)}\n`, 'utf8')

    return {
      frameCount,
      fps,
      durationMs: Math.max(1, Math.round(virtualNowMs)),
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
