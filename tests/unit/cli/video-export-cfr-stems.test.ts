import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { join, resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import {
  finalizeFrameVideo,
  finalizeStems,
  publishExportArtifacts,
  validateTarget,
} from '../../../packages/advjs/node/cli/export'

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

describe('video export CFR frames and audio stems', () => {
  it('validates mode, fps, stems, and keepFrames options', () => {
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { mode: 'frames', fps: 24, stems: 'stems', keepFrames: true })).not.toThrow()
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { mode: 'invalid' })).toThrow('Invalid export mode')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { mode: 'frames', fps: 0 })).toThrow('Invalid fps')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { mode: 'frames', fps: 120 })).toThrow('Invalid fps')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { mode: 'realtime', keepFrames: true })).toThrow('--keep-frames requires --mode frames')
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 1280, 720, 60, 0, undefined, { stems: '   ' })).toThrow('non-empty stems')
  })

  it('remuxes active and silent stems into aligned Opus WebM files with manifest metadata', async () => {
    const dir = await makeTempDir('adv-stems-ffmpeg-')
    const rawStemsDir = join(dir, 'raw')
    const outStemsDir = join(dir, 'out')
    await mkdir(rawStemsDir, { recursive: true })

    // Generate a 0.6s 440Hz tone for the `music` stem; leave other 4 buses empty.
    await execute('ffmpeg', [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=0.6',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      join(rawStemsDir, 'raw-music.webm'),
    ])

    const controller = new AbortController()
    const manifest = await finalizeStems({
      rawStemsDir,
      outputStemsDir: outStemsDir,
      durationMs: 600,
      audioOffsetMs: 0,
      signal: controller.signal,
    })

    expect(manifest.schemaVersion).toBe(1)
    expect(manifest.stems).toHaveLength(5)
    const music = manifest.stems.find(stem => stem.bus === 'music')!
    const sfx = manifest.stems.find(stem => stem.bus === 'sfx')!
    expect(music.silent).toBe(false)
    expect(music.peakDb).not.toBeNull()
    expect(music.peakDb!).toBeGreaterThan(-30)
    expect(music.sha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(sfx.silent).toBe(true)
    expect(existsSync(join(outStemsDir, 'sfx.webm'))).toBe(true)
    const onDisk = JSON.parse(await readFile(join(outStemsDir, 'stems.json'), 'utf8'))
    expect(onDisk).toEqual(manifest)
  })

  it('encodes numbered PNG frames into a CFR VP9 WebM with optional muxed stems', async () => {
    const dir = await makeTempDir('adv-frames-ffmpeg-')
    const framesDir = join(dir, 'frames')
    const rawStemsDir = join(dir, 'raw-stems')
    const outStemsDir = join(dir, 'stems')
    await mkdir(framesDir, { recursive: true })
    await mkdir(rawStemsDir, { recursive: true })

    // Generate 6 non-black PNG frames (0.6s @ 10fps).
    await execute('ffmpeg', [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x2a6df4:s=160x90:r=10:d=0.6',
      join(framesDir, 'frame-%06d.png'),
    ])
    await execute('ffmpeg', [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=523.25:duration=0.6',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      join(rawStemsDir, 'raw-voice.webm'),
    ])

    const controller = new AbortController()
    const stemsManifest = await finalizeStems({
      rawStemsDir,
      outputStemsDir: outStemsDir,
      durationMs: 600,
      audioOffsetMs: 0,
      signal: controller.signal,
    })

    const outVideo = join(dir, 'cfr.webm')
    const peak = await finalizeFrameVideo({
      framesDir,
      fps: 10,
      result: outVideo,
      signal: controller.signal,
      stemsDir: outStemsDir,
      stemsManifest,
    })
    expect(peak).not.toBeNull()
    expect(peak!).toBeGreaterThan(-30)

    const { stdout } = await execute('ffprobe', [
      '-v',
      'error',
      '-show_streams',
      '-of',
      'json',
      outVideo,
    ])
    const info = JSON.parse(stdout) as { streams: Array<{ codec_type: string, codec_name: string, r_frame_rate: string }> }
    const video = info.streams.find(stream => stream.codec_type === 'video')!
    const audio = info.streams.find(stream => stream.codec_type === 'audio')!
    expect(video.codec_name).toBe('vp9')
    expect(video.r_frame_rate).toBe('10/1')
    expect(audio.codec_name).toBe('opus')
  })

  it('rolls back video, record, and stems atomically when publishing fails', async () => {
    const dir = await makeTempDir('adv-export-atomic-stems-')
    const stage = join(dir, 'stage')
    const stemsTempDir = join(stage, 'stems')
    const targetStems = join(dir, 'published-stems')
    await mkdir(stemsTempDir, { recursive: true })
    await mkdir(targetStems, { recursive: true })

    const videoTemp = join(stage, 'video.webm')
    const recordTemp = join(stage, 'record.json')
    await writeFile(videoTemp, 'video-bytes')
    await writeFile(recordTemp, '{}')
    await writeFile(join(stemsTempDir, 'music.webm'), 'music-bytes')
    await writeFile(join(stemsTempDir, 'voice.webm'), 'voice-bytes')
    // Pre-create a conflicting file in destination stems directory.
    await writeFile(join(targetStems, 'voice.webm'), 'existing-conflict')

    const output = join(dir, 'out.webm')
    const record = join(dir, 'record.json')
    await expect(publishExportArtifacts({
      videoTemp,
      output,
      recordTemp,
      record,
      stemsTempDir,
      stems: targetStems,
    })).rejects.toThrow()

    expect(existsSync(output)).toBe(false)
    expect(existsSync(record)).toBe(false)
    expect(existsSync(join(targetStems, 'music.webm'))).toBe(false)
    expect(await readFile(join(targetStems, 'voice.webm'), 'utf8')).toBe('existing-conflict')
  })

  it('runs real Chromium adv export --mode frames --fps 5 --stems end-to-end with isolated buses', async () => {
    const dir = await makeTempDir('adv-export-cfr-e2e-')
    const htmlDir = join(dir, 'web')
    await mkdir(htmlDir, { recursive: true })
    const fixtureHtml = `<!doctype html>
<html>
<body style="margin:0;background:#1e40af;color:white;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
  <h1 id="label">Ready</h1>
  <script>
    const ctx = new AudioContext()
    const buses = {}
    const master = ctx.createGain()
    master.connect(ctx.destination)
    for (const name of ['music', 'ambience', 'voice', 'sfx', 'ui']) {
      const gain = ctx.createGain()
      gain.connect(master)
      buses[name] = gain
    }
    const state = { status: 'playing', cursor: { chapterId: 'test', nodeId: 'n1' } }
    window.$adv = {
      store: { state },
      $auto: { enabled: { value: true } },
      $audio: {
        voicePlaying: { value: false },
        unlock: async () => { await ctx.resume(); return true },
        inspect: () => ({ errors: [], unlocked: true }),
        createBusCapture(bus) {
          const dest = ctx.createMediaStreamDestination()
          buses[bus].connect(dest)
          return {
            stream: dest.stream,
            dispose() {
              try { buses[bus].disconnect(dest) } catch {}
              dest.stream.getTracks().forEach(t => t.stop())
            }
          }
        }
      },
      $nav: {
        next: async () => {
          document.getElementById('label').textContent = 'Ending'
          state.status = 'ended'
        }
      }
    }
    // Emit independent tones on music (440Hz) and voice (880Hz); leave ambience/sfx/ui silent.
    const musicOsc = ctx.createOscillator()
    musicOsc.frequency.value = 440
    musicOsc.connect(buses.music)
    musicOsc.start()
    const voiceOsc = ctx.createOscillator()
    voiceOsc.frequency.value = 880
    voiceOsc.connect(buses.voice)
    voiceOsc.start()
    setTimeout(() => {
      musicOsc.stop()
      voiceOsc.stop()
      document.getElementById('label').textContent = 'Done'
      state.status = 'ended'
    }, 1200)
  </script>
</body>
</html>`
    await writeFile(join(htmlDir, 'index.html'), fixtureHtml, 'utf8')
    const server = createServer(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(await readFile(join(htmlDir, 'index.html')))
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as { port: number }
    try {
      const output = join(dir, 'game.webm')
      const stemsDir = join(dir, 'stems')
      const bin = resolve('packages/advjs/bin/adv.mjs')
      let stdout = ''
      try {
        const res = await execute(process.execPath, [
          bin,
          'export',
          '--url',
          `http://127.0.0.1:${port}/`,
          '--mode',
          'frames',
          '--fps',
          '5',
          '--width',
          '320',
          '--height',
          '180',
          '--stems',
          stemsDir,
          '--output',
          output,
          '--delay',
          '200',
          '--timeout',
          '60',
          '--json',
        ], { timeout: 60_000 })
        stdout = res.stdout
      }
      catch (err: any) {
        throw new Error(`adv export failed:\nSTDOUT: ${err.stdout}\nSTDERR: ${err.stderr}`, { cause: err })
      }
      const payload = JSON.parse(stdout) as { ok: boolean, data: { mode: string, fps: number, frameCount: number, stemsCount: number } }
      expect(payload.ok).toBe(true)
      expect(payload.data.mode).toBe('frames')
      expect(payload.data.fps).toBe(5)
      expect(payload.data.frameCount).toBeGreaterThanOrEqual(2)
      expect(payload.data.stemsCount).toBe(5)

      const manifest = JSON.parse(await readFile(join(stemsDir, 'stems.json'), 'utf8')) as { stems: Array<{ bus: string, silent: boolean }> }
      expect(manifest.stems.find(s => s.bus === 'music')?.silent).toBe(false)
      expect(manifest.stems.find(s => s.bus === 'voice')?.silent).toBe(false)
      expect(manifest.stems.find(s => s.bus === 'sfx')?.silent).toBe(true)
      expect(manifest.stems.find(s => s.bus === 'ambience')?.silent).toBe(true)
      expect(manifest.stems.find(s => s.bus === 'ui')?.silent).toBe(true)

      const { stdout: probe } = await execute('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output])
      const streams = (JSON.parse(probe) as { streams: Array<{ codec_type: string, codec_name: string, r_frame_rate: string }> }).streams
      expect(streams.find(s => s.codec_type === 'video')?.r_frame_rate).toBe('5/1')
      expect(streams.find(s => s.codec_type === 'video')?.codec_name).toBe('vp9')
      expect(streams.find(s => s.codec_type === 'audio')?.codec_name).toBe('opus')
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 60_000)

  it('verifies #23 stacking isolation so stage fx overlays never cover dialog UI in real Chromium', async () => {
    const { chromium } = await import('@playwright/test')
    const advGameSource = await readFile(resolve('packages/client/components/game/AdvGame.vue'), 'utf8')
    const stageEffectsSource = await readFile(resolve('packages/client/components/scene/AdvStageEffects.vue'), 'utf8')
    expect(advGameSource).toContain('isolation: isolate;')
    expect(stageEffectsSource).toContain('z-index: 7;')
    // AdvBlack must live inside .adv-ui so .adv-game's isolation boundary never blocks narration clicks.
    const advUiIndex = advGameSource.indexOf('<div class="adv-ui')
    const advBlackIndex = advGameSource.indexOf('<AdvBlack')
    expect(advUiIndex).toBeGreaterThan(-1)
    expect(advBlackIndex).toBeGreaterThan(advUiIndex)

    const browser = await chromium.launch({ channel: 'chromium', headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
      await page.setContent(`<!doctype html>
<html>
<body style="margin:0;">
  <div class="adv-game-root" style="position:relative;width:640px;height:360px;">
    <div class="adv-game" style="position:absolute;inset:0;overflow:hidden;isolation:isolate;background:#000;">
      <div class="adv-stage-viewport" style="position:absolute;inset:0;filter:grayscale(0.8);transform:scale(1.2);">
        <div class="tachie" style="position:absolute;inset:40px 220px;background:#3b82f6;"></div>
      </div>
      <div class="adv-stage-effects" style="position:absolute;inset:0;z-index:7;pointer-events:none;background:rgb(255 0 0 / 35%);"></div>
    </div>
    <div class="adv-ui" style="position:absolute;inset:0;">
      <div class="adv-black" id="narration-hit" style="position:absolute;inset:0;z-index:9;">Narration</div>
      <button id="dialog-hit" style="position:absolute;left:120px;bottom:24px;width:400px;height:80px;z-index:2;display:none;">Dialog</button>
    </div>
  </div>
</body>
</html>`)
      const narrationTopId = await page.evaluate(() => {
        const hit = document.elementFromPoint(320, 180)
        return hit?.id ?? hit?.className ?? ''
      })
      expect(narrationTopId).toBe('narration-hit')

      const dialogTopId = await page.evaluate(() => {
        document.getElementById('narration-hit')!.style.display = 'none'
        const el = document.getElementById('dialog-hit')!
        el.style.display = 'block'
        const rect = el.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return hit?.id ?? hit?.className ?? ''
      })
      expect(dialogTopId).toBe('dialog-hit')
    }
    finally {
      await browser.close()
    }
  }, 30_000)

  it('waits for async __adv__.$audio.createBusCapture before clicking --start with --stems', async () => {
    const dir = await makeTempDir('adv-export-start-stems-')
    const html = `<!doctype html>
<html>
<body style="margin:0;background:#1e3a8a;width:100vw;height:100vh;">
  <button id="start-btn">Start</button>
  <script>
    const ctx = new AudioContext()
    const busStreams = {}
    const createBusCapture = (bus) => {
      if (!busStreams[bus]) {
        const dest = ctx.createMediaStreamDestination()
        if (bus === 'music') {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          gain.gain.value = 0.2
          osc.connect(gain).connect(dest)
          osc.start()
        }
        busStreams[bus] = dest
      }
      return { stream: busStreams[bus].stream, dispose() {} }
    }
    // Expose via __adv__ asynchronously to simulate title-page setup before clicking --start.
    setTimeout(() => {
      window.__adv__ = { $audio: { createBusCapture } }
    }, 80)
    document.getElementById('start-btn').onclick = () => {
      document.getElementById('start-btn').remove()
      window.$adv = {
        store: { state: { status: 'playing', cursor: { chapterId: 'c1', nodeId: 'n1' } } },
        $audio: { createBusCapture, unlock: async () => true, voicePlaying: { value: false }, inspect: () => ({ errors: [] }) },
        $auto: { enabled: { value: false }, delay: { value: 100 }, toggle() { this.enabled.value = true; setTimeout(() => { window.$adv.store.state.status = 'ended' }, 300) }, stop() {} },
      }
    }
  </script>
</body>
</html>`
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as { port: number }
    try {
      const output = join(dir, 'start-stems.webm')
      const stemsDir = join(dir, 'stems')
      const { stdout } = await execute(process.execPath, [
        resolve('packages/advjs/bin/adv.mjs'),
        'export',
        '--url',
        `http://127.0.0.1:${port}/`,
        '--start',
        '#start-btn',
        '--mode',
        'frames',
        '--fps',
        '5',
        '--width',
        '320',
        '--height',
        '180',
        '--stems',
        stemsDir,
        '--output',
        output,
        '--delay',
        '100',
        '--timeout',
        '30',
        '--json',
      ], { timeout: 60_000 })
      const payload = JSON.parse(stdout) as { ok: boolean, data: { stemsCount: number } }
      expect(payload.ok).toBe(true)
      expect(payload.data.stemsCount).toBe(5)
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 60_000)
})
