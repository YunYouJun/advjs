import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { join, resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { finalizeFrameVideo, validateTarget } from '../../../packages/advjs/node/cli/export'
import { buildCfrFrameTimeline, formatFfconcat, writeCfrTimelineFiles } from '../../../packages/advjs/node/cli/video/timeline'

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

describe('cFR timeline alignment and deterministic frame export', () => {
  it('validates timeline option combinations', () => {
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'frames', timeline: 'deterministic', fps: 10 })).not.toThrow()
    expect(() => validateTarget('http://127.0.0.1:3333', 'out.webm', 320, 180, 60, 0, undefined, { mode: 'realtime', timeline: 'deterministic' })).toThrow('--timeline deterministic requires --mode frames')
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

  it('preserves full wall-clock duration when FFmpeg encodes a lagged ffconcat sequence', async () => {
    const dir = await makeTempDir('adv-ffconcat-lag-')
    const framesDir = join(dir, 'frames')
    await mkdir(framesDir, { recursive: true })
    await execute('ffmpeg', [
      '-nostdin',
      '-hide_banner',
      '-nostats',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1d4ed8:s=160x90:r=10:d=0.4',
      join(framesDir, 'frame-%06d.png'),
    ])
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
      fps: 10,
      result: out,
      signal: new AbortController().signal,
    })

    const { stdout } = await execute('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', out])
    const probed = JSON.parse(stdout) as { format: { duration: string }, streams: Array<{ codec_type: string, r_frame_rate: string }> }
    expect(probed.streams.find(s => s.codec_type === 'video')?.r_frame_rate).toBe('10/1')
    expect(Number(probed.format.duration)).toBeGreaterThanOrEqual(1.0)
  })

  it('captures a 100ms flash deterministically via virtual clock stepping in real Chromium', async () => {
    const dir = await makeTempDir('adv-export-det-')
    const html = `<!doctype html>
<html>
<body style="margin:0;background:#1e3a8a;width:100vw;height:100vh;overflow:hidden;">
  <div id="flash" style="position:fixed;inset:0;background:#dc2626;opacity:0;"></div>
  <script>
    const state = { status: 'playing', cursor: { chapterId: 'det', nodeId: 'n1' } }
    window.$adv = {
      store: { state },
      $auto: { enabled: { value: true } },
      $audio: { voicePlaying: { value: false } },
      $nav: { next: async () => {} }
    }
    setTimeout(() => {
      document.getElementById('flash').style.opacity = '1'
    }, 200)
    setTimeout(() => {
      document.getElementById('flash').style.opacity = '0'
    }, 300)
    setTimeout(() => {
      state.status = 'ended'
    }, 500)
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
      const payload = JSON.parse(stdout) as { ok: boolean, data: { mode: string, timeline: string, fps: number, frameCount: number, framesDir: string } }
      expect(payload.ok).toBe(true)
      expect(payload.data.timeline).toBe('deterministic')
      expect(payload.data.fps).toBe(10)
      expect(payload.data.frameCount).toBeGreaterThanOrEqual(6)

      const meta = JSON.parse(await readFile(join(payload.data.framesDir, 'timeline.json'), 'utf8')) as { mode: string, droppedSlots: number }
      expect(meta.mode).toBe('deterministic')
      expect(meta.droppedSlots).toBe(0)

      // Frame 3 corresponds to virtual t = 200ms where the 100ms red flash is strictly visible.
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

      const { stdout: probe } = await execute('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', output])
      const streams = (JSON.parse(probe) as { streams: Array<{ codec_type: string, codec_name: string, r_frame_rate: string }> }).streams
      expect(streams.find(s => s.codec_type === 'video')?.r_frame_rate).toBe('10/1')
      expect(streams.find(s => s.codec_type === 'video')?.codec_name).toBe('vp9')
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 60_000)
})
