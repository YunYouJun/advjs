import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import Ajv2020 from 'ajv/dist/2020'
import { join, resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { finalizeFrameVideo, validateTarget } from '../../../packages/advjs/node/cli/export'
import { buildCfrFrameTimeline, captureDeterministicFrames, DETERMINISTIC_CLOCK_INIT_SCRIPT, formatFfconcat, writeCfrTimelineFiles } from '../../../packages/advjs/node/cli/video/timeline'

const execute = promisify(execFile)
const tempDirs: string[] = []
async function makeTempDir(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(async () => {
  while (tempDirs.length)
    await rm(tempDirs.pop()!, { recursive: true, force: true })
})

describe('cfr timeline alignment and deterministic frame export', () => {
  it('validates timeline option combinations', () => {
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'frames', timeline: 'deterministic', fps: 10 })).not.toThrow()
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'realtime', timeline: 'deterministic' })).toThrow('--timeline deterministic requires --mode frames')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, 'record.json', { mode: 'frames', timeline: 'deterministic' })).toThrow('--timeline deterministic does not support --record')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'frames', timeline: 'deterministic', stems: 'stems' })).toThrow('does not support realtime WebAudio --stems')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'frames', timeline: 'invalid' })).toThrow('Invalid timeline mode')
  })

  it('builds a non-compressing ffconcat timeline under simulated CPU lag', () => {
    const timeline = buildCfrFrameTimeline({
      fps: 10,
      totalDurationMs: 2000,
      frames: [
        { index: 1, file: 'frame-000001.png', elapsedMs: 0 },
        { index: 2, file: 'frame-000002.png', elapsedMs: 250 },
        { index: 3, file: 'frame-000003.png', elapsedMs: 900 },
        { index: 4, file: 'frame-000004.png', elapsedMs: 1100 },
        { index: 5, file: 'frame-000005.png', elapsedMs: 1500 },
      ],
    })
    const sumSec = timeline.entries.reduce((sum, entry) => sum + entry.durationSec, 0)
    expect(sumSec).toBeCloseTo(2.0, 3)
    expect(timeline.stats.emittedSlots).toBe(20)
    expect(timeline.stats.heldSlots).toBe(15)
    expect(timeline.stats.maxGapMs).toBe(650)

    const manifest = formatFfconcat(timeline)
    expect(manifest).toContain('ffconcat version 1.0')
    expect(manifest).toContain('file \'frame-000001.png\'')
    expect(manifest.trimEnd().endsWith('file \'frame-000005.png\'')).toBe(true)
  })

  it('preserves exact frame count, duration, and frame identity for lagged 10fps and regular 30fps/60fps ffconcat sequences', async () => {
    const dir = await makeTempDir('adv-ffconcat-lag-')
    const framesDir = join(dir, 'frames')
    await mkdir(framesDir, { recursive: true })
    const colors = ['0xff0000', '0x00ff00', '0x0000ff', '0xffff00']
    for (let i = 0; i < colors.length; i++) {
      await execute('ffmpeg', [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${colors[i]}:s=160x90:d=0.1`,
        '-frames:v',
        '1',
        join(framesDir, `frame-${String(i + 1).padStart(6, '0')}.png`),
      ])
    }
    const timeline = buildCfrFrameTimeline({
      fps: 10,
      totalDurationMs: 1200,
      frames: [
        { index: 1, file: 'frame-000001.png', elapsedMs: 0 },
        { index: 2, file: 'frame-000002.png', elapsedMs: 300 },
        { index: 3, file: 'frame-000003.png', elapsedMs: 700 },
        { index: 4, file: 'frame-000004.png', elapsedMs: 900 },
      ],
    })
    const { concatPath } = await writeCfrTimelineFiles(framesDir, timeline)
    const out = join(dir, 'lagged.webm')
    await finalizeFrameVideo({
      framesDir,
      concatPath,
      emittedSlots: timeline.stats.emittedSlots,
      fps: 10,
      result: out,
      signal: new AbortController().signal,
    })

    const { stdout } = await execute('ffprobe', ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', out])
    const probed = JSON.parse(stdout) as { format: { duration: string }, streams: Array<{ codec_type: string, r_frame_rate: string, nb_read_frames: string }> }
    const video = probed.streams.find(s => s.codec_type === 'video')!
    expect(video.r_frame_rate).toBe('10/1')
    expect(Number(video.nb_read_frames)).toBe(12)
    expect(Number(probed.format.duration)).toBeCloseTo(1.2, 1)

    const { stdout: lagRaw } = await execute('ffmpeg', [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      out,
      '-vf',
      'scale=1:1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ], { encoding: 'buffer' as never })
    const lagRgb = lagRaw as unknown as Uint8Array
    const labels: string[] = []
    for (let i = 0; i < lagRgb.length; i += 3) {
      const [r, g, b] = [lagRgb[i]!, lagRgb[i + 1]!, lagRgb[i + 2]!]
      labels.push(r > 180 && g > 180 ? 'Y' : r > 180 ? 'R' : g > 180 ? 'G' : b > 180 ? 'B' : '?')
    }
    expect(labels.join('')).toBe('RRRGGGGBBYYY')

    // Verify 30fps and 60fps regular ffconcat inputs keep exact frame identity with zero drift.
    for (const fps of [30, 60] as const) {
      const subDir = join(dir, `fps-${fps}`)
      await mkdir(subDir, { recursive: true })
      const entries = []
      for (let i = 0; i < fps; i++) {
        const r = (i * 4) % 256
        const g = (i * 7 + 30) % 256
        const hex = `0x${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}80`
        const file = `frame-${String(i + 1).padStart(6, '0')}.png`
        await execute('ffmpeg', [
          '-nostdin',
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          `color=c=${hex}:s=64x64:d=0.1`,
          '-frames:v',
          '1',
          join(subDir, file),
        ])
        entries.push({ index: i + 1, file, elapsedMs: (i * 1000) / fps })
      }
      const seq = buildCfrFrameTimeline({ fps, totalDurationMs: 1000, frames: entries })
      const seqFiles = await writeCfrTimelineFiles(subDir, seq)
      const seqOut = join(dir, `seq-${fps}.webm`)
      await finalizeFrameVideo({
        framesDir: subDir,
        concatPath: seqFiles.concatPath,
        emittedSlots: seq.stats.emittedSlots,
        fps,
        result: seqOut,
        signal: new AbortController().signal,
      })
      const { stdout: seqProbeOut } = await execute('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', seqOut])
      const seqVideo = (JSON.parse(seqProbeOut) as { streams: Array<{ codec_type: string, r_frame_rate: string, nb_read_frames: string }> }).streams.find(s => s.codec_type === 'video')!
      expect(seqVideo.r_frame_rate).toBe(`${fps}/1`)
      expect(Number(seqVideo.nb_read_frames)).toBe(fps)

      const { stdout: seqRaw } = await execute('ffmpeg', [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        seqOut,
        '-vf',
        'scale=1:1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ], { encoding: 'buffer' as never })
      const seqRgb = seqRaw as unknown as Uint8Array
      let mismatches = 0
      for (let i = 0; i < fps; i++) {
        const expR = (i * 4) % 256
        const gotR = seqRgb[i * 3]!
        if (Math.abs(expR - gotR) > 12)
          mismatches++
      }
      expect(mismatches).toBe(0)
    }
  }, 60_000)

  it('boots delayed --start before freezing, advances via runtime.next() at --delay 0, catches a 100ms flash, and matches CLI schema', async () => {
    const dir = await makeTempDir('adv-export-det-')
    const html = `<!doctype html>
<html>
<body style="margin:0;background:#1e3a8a;width:100vw;height:100vh;overflow:hidden;">
  <div id="flash" style="position:fixed;inset:0;background:#dc2626;opacity:0;pointer-events:none;"></div>
  <div id="boot">Loading...</div>
  <script>
    const state = { status: 'idle', cursor: { chapterId: 'det', nodeId: 'n1' } }
    let step = 0
    window.$adv = {
      store: { state },
      $auto: { enabled: { value: false } },
      $audio: { voicePlaying: { value: false } },
      runtime: {
        next: async () => {
          step++
          if (step === 1) {
            state.cursor.nodeId = 'n2'
          } else if (step === 2) {
            state.cursor.nodeId = 'n3'
            document.getElementById('flash').style.opacity = '1'
          } else if (step === 3) {
            state.cursor.nodeId = 'n4'
            document.getElementById('flash').style.opacity = '0'
          } else {
            state.cursor.nodeId = 'end'
            state.status = 'ended'
          }
        }
      }
    }
    // Simulate StartLoading.vue using setTimeout before showing the start button.
    setTimeout(() => {
      const btn = document.createElement('button')
      btn.id = 'start-btn'
      btn.textContent = 'Start'
      btn.onclick = () => {
        btn.remove()
        // Transition out of idle asynchronously to verify exporter waits before freezing.
        setTimeout(() => {
          state.status = 'playing'
        }, 80)
      }
      document.getElementById('boot').replaceWith(btn)
    }, 120)
  </script>
</body>
</html>`
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as { port: number }
    try {
      const output = join(dir, 'det.webm')
      const bin = resolve('packages/advjs/bin/adv.mjs')
      const { stdout } = await execute(process.execPath, [
        bin,
        'export',
        '--url',
        `http://127.0.0.1:${port}/`,
        '--start',
        '#start-btn',
        '--mode',
        'frames',
        '--timeline',
        'deterministic',
        '--fps',
        '10',
        '--keep-frames',
        '--width',
        '160',
        '--height',
        '90',
        '--output',
        output,
        '--delay',
        '0',
        '--timeout',
        '30',
        '--json',
      ], { timeout: 60_000 })
      const payload = JSON.parse(stdout) as { ok: boolean, data: { mode: string, timeline: string, fps: number, frameCount: number, framesDir: string, peak: number | null } }
      expect(payload.ok).toBe(true)
      expect(payload.data.timeline).toBe('deterministic')
      expect(payload.data.fps).toBe(10)
      expect(payload.data.frameCount).toBe(17)
      expect(payload.data.peak).toBeNull()

      // Validate real CLI output against cli-output.schema.json via Ajv.
      const schema = JSON.parse(await readFile(resolve('tests/launch/contracts/cli-output.schema.json'), 'utf8'))
      const ajv = new Ajv2020({ strict: false })
      const validate = ajv.compile({ $ref: 'https://advjs.org/schemas/cli-output.v1.json#/$defs/exportSuccess', ...schema })
      expect(validate(payload), JSON.stringify(validate.errors)).toBe(true)

      const meta = JSON.parse(await readFile(join(payload.data.framesDir, 'timeline.json'), 'utf8')) as { mode: string, droppedSlots: number, totalDurationMs: number }
      expect(meta.mode).toBe('deterministic')
      expect(meta.droppedSlots).toBe(0)
      expect(meta.totalDurationMs).toBe(1700)

      // Frame 3 corresponds to step === 2 where the red flash is strictly visible.
      const { stdout: pixelOut } = await execute('ffmpeg', [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        join(payload.data.framesDir, 'frame-000003.png'),
        '-vf',
        'scale=1:1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ], { encoding: 'buffer' as never })
      const rgb = pixelOut as unknown as Uint8Array
      expect(rgb[0]).toBeGreaterThan(180)
      expect(rgb[2]).toBeLessThan(80)
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 60_000)

  it('fails loudly when runtime enters error state during deterministic export', async () => {
    const dir = await makeTempDir('adv-export-det-err-')
    const html = `<!doctype html><html><body><script>
      window.$adv = {
        store: { state: { status: 'error', cursor: { chapterId: 'bad', nodeId: 'boom' } } },
        $auto: { enabled: { value: false } },
        $audio: { voicePlaying: { value: false } }
      }
    </script></body></html>`
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as { port: number }
    try {
      const output = join(dir, 'err.webm')
      const bin = resolve('packages/advjs/bin/adv.mjs')
      await expect(execute(process.execPath, [
        bin,
        'export',
        '--url',
        `http://127.0.0.1:${port}/`,
        '--mode',
        'frames',
        '--timeline',
        'deterministic',
        '--fps',
        '10',
        '--width',
        '160',
        '--height',
        '90',
        '--output',
        output,
        '--delay',
        '0',
        '--timeout',
        '10',
      ], { timeout: 30_000 })).rejects.toThrow()
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 45_000)

  it('migrates pre-freeze native timers without ID collisions and lets $auto finish typewriter printing before advancing', async () => {
    const { chromium } = await import('@playwright/test')
    const dir = await makeTempDir('adv-export-det-auto-')
    const browser = await chromium.launch({ channel: 'chromium', headless: true })
    try {
      // Part 1: pre-freeze native timer cancellation, ID non-collision, and migration
      const timerPage = await browser.newPage({ viewport: { width: 160, height: 90 } })
      await timerPage.goto('about:blank')
      await timerPage.evaluate(DETERMINISTIC_CLOCK_INIT_SCRIPT)
      const timerResult = await timerPage.evaluate(async () => {
        const log: string[] = []
        const cancelledPreId = window.setTimeout(() => log.push('cancelled-pre'), 100)
        const migratedId = window.setInterval(() => log.push('migrated-int'), 100)
        const clock = (window as any).__advDeterministicClock
        const beforeFreeze = clock.now()
        clock.freeze()
        const afterFreeze = clock.now()
        window.clearTimeout(cancelledPreId)
        const postId = window.setTimeout(() => log.push('post'), 100)
        await clock.advance(220)
        window.clearInterval(migratedId)
        await clock.advance(200)
        return {
          log,
          idsDistinct: cancelledPreId !== postId && migratedId !== postId,
          monotonic: afterFreeze >= beforeFreeze,
        }
      })
      expect(timerResult.idsDistinct).toBe(true)
      expect(timerResult.monotonic).toBe(true)
      expect(timerResult.log).not.toContain('cancelled-pre')
      expect(timerResult.log).toContain('post')
      expect(timerResult.log.filter(item => item === 'migrated-int').length).toBe(2)
      await timerPage.close()

      // Part 2: $auto + PrintWords-style setInterval gating and --until 1.2s tail
      const autoPage = await browser.newPage({ viewport: { width: 160, height: 90 } })
      await autoPage.addInitScript(DETERMINISTIC_CLOCK_INIT_SCRIPT)
      const html = `<!doctype html><html><body style="margin:0;background:#0f172a;color:#fff;">
        <div id="text"></div>
        <script>
          window.__printedHistory = []
          window.__autoStops = 0
          const fullText = 'Hello'
          let printed = 0
          const state = { status: 'playing', cursor: { chapterId: 'ch1', nodeId: 'line1' } }
          let printDone = false
          let autoTimer = null
          const delayRef = { value: 2000 }
          const enabledRef = { value: false }
          function scheduleAuto() {
            if (autoTimer !== null) { clearTimeout(autoTimer); autoTimer = null }
            if (!enabledRef.value || !printDone || state.status !== 'playing') return
            autoTimer = setTimeout(() => {
              autoTimer = null
              state.cursor.chapterId = 'ending'
              state.cursor.nodeId = 'end'
              state.status = 'playing'
            }, delayRef.value)
          }
          // Start typewriter strictly on freeze so CI startup jitter cannot consume a tick early.
          window.__advDeterministicClock.onFreeze(() => {
            const interval = setInterval(() => {
              if (printed < fullText.length) {
                printed++
                document.getElementById('text').textContent = fullText.slice(0, printed)
                window.__printedHistory.push(printed)
              }
              if (printed >= fullText.length) {
                clearInterval(interval)
                printDone = true
                scheduleAuto()
              }
            }, 50)
          })
          window.$adv = {
            store: { state },
            $audio: { voicePlaying: { value: false } },
            $auto: {
              enabled: enabledRef,
              delay: delayRef,
              toggle() { enabledRef.value = !enabledRef.value; scheduleAuto() },
              stop() { enabledRef.value = false; window.__autoStops++; if (autoTimer !== null) { clearTimeout(autoTimer); autoTimer = null } },
            },
            runtime: {
              next: async () => { throw new Error('Should delegate to $auto instead of direct runtime.next()') }
            }
          }
        </script>
      </body></html>`
      const server = createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
      })
      await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
      const { port } = server.address() as { port: number }
      try {
        await autoPage.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
        const res = await captureDeterministicFrames({
          page: autoPage,
          framesDir: join(dir, 'frames'),
          fps: 10,
          steps: [],
          delay: 0,
          until: 'ending',
          timeoutMs: 15_000,
          signal: new AbortController().signal,
        })
        const info = await autoPage.evaluate(() => ({
          printedHistory: (window as any).__printedHistory as number[],
          autoStops: (window as any).__autoStops as number,
        }))
        expect(info.printedHistory).toEqual([1, 2, 3, 4, 5])
        expect(info.autoStops).toBeGreaterThanOrEqual(1)
        expect(res.chapters).toEqual(['ch1', 'ending'])
        // 3 frames for ch1 (t=0,100,200ms while printing 5 chars at 50ms/char) + 13 frames for ending (1.2s tail = 12 intervals)
        expect(res.frameCount).toBe(16)
      }
      finally {
        await new Promise<void>(r => server.close(() => r()))
      }

      // Part 3: onFreeze runs with isFrozen()===true and captureDeterministicFrames waits for loading voice tracks.
      const voicePage = await browser.newPage({ viewport: { width: 160, height: 90 } })
      await voicePage.addInitScript(DETERMINISTIC_CLOCK_INIT_SCRIPT)
      const voiceHtml = `<!doctype html><html><body style="margin:0;background:#111827;color:#fff;">
        <script>
          const state = { status: 'playing', cursor: { chapterId: 'v1', nodeId: 'line1' } }
          const voicePlaying = { value: true }
          let voiceStatus = 'loading'
          let onFreezeSawFrozen = false
          let voiceEndedByVirtualTimer = false
          window.__advDeterministicClock.onFreeze(() => {
            onFreezeSawFrozen = window.__advDeterministicClock.isFrozen()
            // Schedule virtual timer directly from onFreeze (emulating browser.ts voice handoff).
            setTimeout(() => {
              voiceEndedByVirtualTimer = true
              voicePlaying.value = false
              voiceStatus = 'ended'
            }, 300)
          })
          // Driven from Node after 60ms so waitForVoiceLoad genuinely polls while status is 'loading'.
          window.__finishVoiceLoad = () => { voiceStatus = 'playing' }
          window.$adv = {
            store: { state },
            $audio: {
              voicePlaying,
              inspect: () => ({ tracks: [{ bus: 'voice', status: voiceStatus }], errors: [] }),
            },
            $auto: { enabled: { value: false } },
            runtime: {
              next: async () => {
                state.cursor.nodeId = 'end'
                state.status = 'ended'
              }
            }
          }
          window.__voiceDiag = () => ({ onFreezeSawFrozen, voiceEndedByVirtualTimer })
        </script>
      </body></html>`
      const voiceServer = createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(voiceHtml)
      })
      await new Promise<void>(r => voiceServer.listen(0, '127.0.0.1', r))
      const { port: voicePort } = voiceServer.address() as { port: number }
      try {
        await voicePage.goto(`http://127.0.0.1:${voicePort}/`, { waitUntil: 'domcontentloaded' })
        const finishTimer = setTimeout(() => {
          void voicePage.evaluate(() => (window as any).__finishVoiceLoad?.()).catch(() => undefined)
        }, 60)
        try {
          const voiceRes = await captureDeterministicFrames({
            page: voicePage,
            framesDir: join(dir, 'voice-frames'),
            fps: 10,
            steps: [],
            delay: 0,
            timeoutMs: 15_000,
            signal: new AbortController().signal,
          })
          const diag = await voicePage.evaluate(() => (window as any).__voiceDiag())
          expect(diag).toEqual({ onFreezeSawFrozen: true, voiceEndedByVirtualTimer: true })
          // 3 frames while voicePlaying (t=0,100,200ms) + 1 frame advancing at t=300ms + 13 frames for ended (1.2s tail = 12 intervals)
          expect(voiceRes.frameCount).toBe(17)
        }
        finally {
          clearTimeout(finishTimer)
        }
      }
      finally {
        await new Promise<void>(r => voiceServer.close(() => r()))
      }
    }
    finally {
      await browser.close()
    }
  }, 45_000)
})
