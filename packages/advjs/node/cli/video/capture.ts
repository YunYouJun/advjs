import type { Page } from '@playwright/test'
import type { CapturedFrameEntry, CfrFrameTimelineStats } from './timeline'
import { Buffer } from 'node:buffer'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'pathe'
import { buildCfrFrameTimeline, writeCfrTimelineFiles } from './timeline'

export const AUDIO_STEM_BUSES = ['music', 'ambience', 'voice', 'sfx', 'ui'] as const
export type AudioStemBus = typeof AUDIO_STEM_BUSES[number]

export interface FrameCaptureResult {
  frameCount: number
  fps: number
  durationMs: number
  framesDir: string
  concatPath: string
  timelineStats: CfrFrameTimelineStats
}

export async function startCapture(page: Page, file: string, abort: (error: Error) => void) {
  await page.exposeFunction('captureFailed', (message: string) => abort(new Error(message)))
  await page.exposeFunction('writeVideoChunk', async (data: string) => {
    await appendFile(file, Buffer.from(data, 'base64'))
  })
  await page.evaluate(async () => {
    const host = window as any
    const stream = await navigator.mediaDevices.getDisplayMedia({
      preferCurrentTab: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      video: { width: innerWidth, height: innerHeight, frameRate: 30 },
    } as DisplayMediaStreamOptions)
    const settings = stream.getVideoTracks()[0]?.getSettings()
    if (settings?.displaySurface !== 'browser' || settings.width !== innerWidth || settings.height !== innerHeight || !stream.getAudioTracks().length)
      throw new Error(`Expected a ${innerWidth}x${innerHeight} tab with audio, got ${settings?.displaySurface} ${settings?.width}x${settings?.height}`)
    const recorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp9,opus',
      videoBitsPerSecond: 8000000,
      audioBitsPerSecond: 160000,
    })
    let pending = Promise.resolve()
    let backlog = 0
    let failure: Error | undefined
    function fail(error: Error) {
      failure = error
      void host.captureFailed(error.message)
    }
    recorder.onerror = () => fail(new Error('MediaRecorder failed'))
    for (const track of stream.getTracks())
      track.onended = () => fail(new Error('Tab capture track ended'))
    recorder.ondataavailable = ({ data }) => {
      if (failure)
        return
      if (++backlog > 8) {
        fail(new Error('Video writer fell behind'))
        return
      }
      pending = pending.then(async () => {
        const bytes = new Uint8Array(await data.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 32768)
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
        await host.writeVideoChunk(btoa(binary))
        backlog--
      }).catch(fail)
    }
    host.finishCapture = async () => {
      if (recorder.state !== 'recording' || stream.getTracks().some(track => track.readyState !== 'live'))
        throw new Error('Capture ended prematurely')
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
        recorder.stop()
      })
      stream.getTracks().forEach(track => track.stop())
      await pending
      if (failure)
        throw failure
    }
    recorder.start(500)
  })
  return () => page.evaluate(() => (window as any).finishCapture())
}

/**
 * Tap each browser audio bus (`music`, `ambience`, `voice`, `sfx`, `ui`) independently
 * into its own Opus WebM raw file without changing main playback routing.
 */
export async function startStemCapture(page: Page, rawStemsDir: string, abort: (error: Error) => void) {
  await mkdir(rawStemsDir, { recursive: true })
  const rawPaths = Object.fromEntries(AUDIO_STEM_BUSES.map(bus => [bus, join(rawStemsDir, `raw-${bus}.webm`)])) as Record<AudioStemBus, string>
  await page.exposeFunction('writeStemChunk', async (bus: string, data: string) => {
    if (!(AUDIO_STEM_BUSES as readonly string[]).includes(bus))
      throw new Error(`Unsupported audio stem bus: ${bus}`)
    await appendFile(rawPaths[bus as AudioStemBus], Buffer.from(data, 'base64'))
  })
  await page.exposeFunction('stemCaptureFailed', (message: string) => abort(new Error(message)))
  await page.evaluate((buses) => {
    const host = window as any
    const audio = host.$adv?.$audio ?? host.__adv__?.$audio
    if (!audio || typeof audio.createBusCapture !== 'function')
      throw new Error('Stem capture requires a player exposing $adv.$audio.createBusCapture')

    const entries: Array<{
      bus: string
      capture: { stream: MediaStream, dispose: () => void }
      recorder: MediaRecorder
      pending: Promise<void>
      backlog: number
    }> = []
    let failure: Error | undefined
    function fail(error: Error) {
      if (failure)
        return
      failure = error
      void host.stemCaptureFailed(error.message)
    }

    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
    for (const bus of buses) {
      const capture = audio.createBusCapture(bus)
      if (!capture?.stream)
        throw new Error(`Audio bus capture unavailable: ${bus}`)
      const recorder = new MediaRecorder(capture.stream, { mimeType, audioBitsPerSecond: 160000 })
      const entry = { bus, capture, recorder, pending: Promise.resolve(), backlog: 0 }
      recorder.onerror = () => fail(new Error(`Stem MediaRecorder failed for ${bus}`))
      recorder.ondataavailable = ({ data }) => {
        if (failure || data.size === 0)
          return
        if (++entry.backlog > 16) {
          fail(new Error(`Audio stem writer fell behind on ${bus}`))
          return
        }
        entry.pending = entry.pending.then(async () => {
          const bytes = new Uint8Array(await data.arrayBuffer())
          let binary = ''
          for (let i = 0; i < bytes.length; i += 32768)
            binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
          await host.writeStemChunk(bus, btoa(binary))
          entry.backlog--
        }).catch(fail)
      }
      entries.push(entry)
    }

    for (const entry of entries)
      entry.recorder.start(500)

    host.finishStemCapture = async () => {
      await Promise.all(entries.map(async (entry) => {
        if (entry.recorder.state === 'recording') {
          await new Promise<void>((resolve) => {
            entry.recorder.onstop = () => resolve()
            entry.recorder.stop()
          })
        }
        await entry.pending
        entry.capture.dispose()
      }))
      if (failure)
        throw failure
    }
  }, [...AUDIO_STEM_BUSES])
  return async () => {
    await page.evaluate(() => (window as any).finishStemCapture())
    return rawPaths
  }
}

/**
 * Sample wall-clock timestamped PNG frames via CDP `Page.captureScreenshot` at the target FPS.
 * Frames are written sequentially as `frame-000001.png` ... alongside `frames.ffconcat` for CFR alignment.
 */
export async function startFrameCapture(page: Page, framesDir: string, fps: number, signal: AbortSignal) {
  await mkdir(framesDir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const intervalMs = 1000 / fps
  const startedAt = Date.now()
  const startPerf = performance.now()
  const stopController = new AbortController()
  const activeSignal = AbortSignal.any([signal, stopController.signal])
  const captured: CapturedFrameEntry[] = []
  let frameCount = 0
  let loopError: unknown

  const loop = (async () => {
    let nextTick = performance.now()
    while (!activeSignal.aborted) {
      const targetWait = nextTick - performance.now()
      if (targetWait > 0) {
        await new Promise<void>(resolve => setTimeout(resolve, targetWait))
        if (activeSignal.aborted)
          break
      }
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      if (activeSignal.aborted)
        break
      const elapsedMs = Math.max(0, performance.now() - startPerf)
      frameCount += 1
      const name = `frame-${String(frameCount).padStart(6, '0')}.png`
      await writeFile(join(framesDir, name), Buffer.from(data, 'base64'))
      captured.push({ index: frameCount, file: name, elapsedMs })
      nextTick += intervalMs
    }
  })().catch((error) => {
    if (!activeSignal.aborted)
      loopError = error
  })

  return async (): Promise<FrameCaptureResult> => {
    stopController.abort()
    await loop
    await cdp.detach().catch(() => undefined)
    if (loopError)
      throw loopError
    if (frameCount < 1)
      throw new Error('No frames captured during offline frame export')
    const durationMs = Math.max(1, Date.now() - startedAt)
    const timeline = buildCfrFrameTimeline({ frames: captured, fps, totalDurationMs: durationMs })
    const { concatPath } = await writeCfrTimelineFiles(framesDir, timeline)
    return {
      frameCount,
      fps,
      durationMs,
      framesDir,
      concatPath,
      timelineStats: timeline.stats,
    }
  }
}
