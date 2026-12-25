import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { join, resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { captureStageReviewFrames, parseStageReviewViewports } from '../../../packages/advjs/node/review/frames'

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

const fixtureHtml = `<!doctype html>
<html>
<head>
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #0f172a; }
  .adv-game-root { position: relative; width: 100vw; height: 100vh; }
  .adv-game { position: absolute; inset: 0; overflow: hidden; isolation: isolate; background: #1e293b; }
  .adv-stage-viewport { position: absolute; inset: 0; transform-origin: center center; }
  .adv-stage-effects { position: absolute; inset: 0; z-index: 7; pointer-events: none; }
  .adv-stage-effects__tint { position: absolute; inset: 0; pointer-events: none; }
  .adv-ui { position: absolute; inset: 0; }
  .adv-dialog-box { position: absolute; left: 40px; right: 40px; bottom: 24px; height: 120px; background: rgba(15,23,42,0.9); color: white; z-index: 2; padding: 12px; }
  .adv-choice { position: absolute; left: 50%; top: 45%; transform: translate(-50%,-50%); z-index: 3; }
  .tachie-slot { position: absolute; bottom: 160px; width: 220px; height: 320px; }
  .tachie-character { width: 100%; height: 100%; display: block; object-fit: contain; background: #38bdf8; }
</style>
</head>
<body>
<div class="adv-game-root" data-adv-ui="game">
  <div class="adv-game">
    <div class="adv-stage-viewport" id="viewport">
      <div class="adv-scene" id="scene"></div>
      <div id="tachies"></div>
    </div>
    <div class="adv-stage-effects">
      <div class="adv-stage-effects__tint" id="fx-tint" data-fx-preset="none"></div>
    </div>
  </div>
  <div class="adv-ui">
    <div class="adv-dialog-box" id="dialog">Step 1: Overlap</div>
    <div class="adv-choice" id="choices" style="display:none;"><button class="adv-option">Go</button></div>
  </div>
</div>
<script>
  const steps = [
    {
      chapterId: 'ch1', nodeId: 'n1', status: 'playing',
      stage: { background: 'room', cg: '', fx: { preset: 'noir' }, camera: { zoom: 1.15 }, tachies: { alice: { status: 'default' }, bob: { status: 'default' } } },
      render() {
        document.getElementById('viewport').style.transform = 'scale(1.15)'
        document.getElementById('fx-tint').dataset.fxPreset = 'noir'
        document.getElementById('dialog').textContent = 'Step 1: ' + (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full')
        document.getElementById('dialog').style.display = 'block'
        document.getElementById('choices').style.display = 'none'
        document.getElementById('tachies').innerHTML =
          '<div class="tachie-slot" data-character-id="alice" data-tachie-status="default" data-position="left" style="left:120px;"><div class="tachie-character"></div></div>' +
          '<div class="tachie-slot" data-character-id="bob" data-tachie-status="smile" data-position="center" style="left:200px;"><div class="tachie-character" style="background:#f97316;"></div></div>'
      }
    },
    {
      chapterId: 'ch1', nodeId: 'n2', status: 'playing',
      stage: { background: 'hall', cg: '', fx: { preset: 'sepia' }, camera: null, tachies: { alice: { status: 'surprised' } } },
      render() {
        document.getElementById('viewport').style.transform = 'none'
        document.getElementById('fx-tint').dataset.fxPreset = 'sepia'
        document.getElementById('dialog').textContent = 'Step 2: Clipped & Broken'
        document.getElementById('tachies').innerHTML =
          '<div class="tachie-slot" data-character-id="alice" data-tachie-status="surprised" data-position="left" style="left:-140px;"><img class="tachie-character" src="/missing-alice.png" alt="alice"></div>'
      }
    },
    {
      chapterId: 'ch1', nodeId: 'n3', status: 'waiting-choice',
      options: [{ id: 'opt-a', label: 'Continue' }],
      stage: { background: 'hall', cg: '', fx: null, camera: null, tachies: {} },
      render() {
        document.getElementById('dialog').style.display = 'none'
        document.getElementById('choices').style.display = 'block'
        document.getElementById('tachies').innerHTML = ''
      }
    },
    {
      chapterId: 'ch1', nodeId: 'end', status: 'ended',
      stage: { background: 'hall', cg: '', fx: null, camera: null, tachies: {} },
      render() {
        document.getElementById('choices').style.display = 'none'
        document.getElementById('dialog').style.display = 'block'
        document.getElementById('dialog').textContent = 'End'
      }
    }
  ]
  let idx = 0
  const state = { status: 'playing', cursor: { chapterId: 'ch1', nodeId: 'n1' }, stage: steps[0].stage }
  const current = { id: 'n1', data: { options: [] } }
  function applyStep(i) {
    idx = i
    const s = steps[idx]
    state.status = s.status
    state.cursor = { chapterId: s.chapterId, nodeId: s.nodeId }
    state.stage = s.stage
    current.id = s.nodeId
    current.data = { options: s.options || [] }
    s.render()
  }
  applyStep(0)
  window.$adv = {
    store: { state, current },
    $auto: { stop() {} },
    $nav: { next: async () => { if (idx + 1 < steps.length) applyStep(idx + 1) } },
    runtime: {
      next: async () => { if (idx + 1 < steps.length) applyStep(idx + 1) },
      choose: async (id) => { if (id === 'opt-a') applyStep(3) }
    }
  }
</script>
</body>
</html>`

describe('stage review keyframe capture', () => {
  it('walks a real route with full motion, captures inline previews, and reports layout/image warnings', async () => {
    const outDir = await makeTempDir('adv-stage-review-')
    const server = createServer((req, res) => {
      if (req.url === '/missing-alice.png') {
        res.writeHead(404).end('not found')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fixtureHtml)
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as { port: number }
    const url = `http://127.0.0.1:${port}/`
    try {
      const result = await captureStageReviewFrames({
        cwd: outDir,
        url,
        outDir,
        route: [{ chapter: 'ch1', choice: 'opt-a' }],
        viewports: parseStageReviewViewports(['desktop']),
        motion: 'full',
        sampleDelayMs: 50,
        inline: true,
      })

      expect(result.motion).toBe('full')
      expect(result.frames.length).toBe(4)
      expect(result.frames[0]?.inline).toBeTruthy()
      expect(result.frames[0]?.metrics.fxPreset).toBe('noir')
      expect(result.frames[0]?.metrics.dialogOccludedByStage).toBe(false)
      expect(result.frames[0]?.metrics.warnings.map(w => w.code)).toContain('TACHIE_OVERLAP')
      expect(result.frames[1]?.metrics.warnings.map(w => w.code)).toContain('TACHIE_CLIPPED')
      expect(result.frames[1]?.metrics.warnings.map(w => w.code)).toContain('BROKEN_STAGE_IMAGE')
      expect(result.summary.overlapCount).toBeGreaterThanOrEqual(1)
      expect(result.summary.clippedCount).toBeGreaterThanOrEqual(1)
      expect(result.summary.brokenImageCount).toBeGreaterThanOrEqual(1)
      expect(existsSync(result.report)).toBe(true)

      const reportJson = JSON.parse(await readFile(result.report, 'utf8'))
      expect(reportJson.frames[0].inline).toBeUndefined()

      // Verify CLI binary contract output end-to-end
      const bin = resolve('packages/advjs/bin/adv.mjs')
      const cliOutDir = join(outDir, 'cli-out')
      const { stdout } = await execute(process.execPath, [
        bin,
        'review',
        'frames',
        '--url',
        url,
        '--out',
        cliOutDir,
        '--viewport',
        'desktop,mobile',
        '--max-frames',
        '2',
        '--sample-delay',
        '20',
        '--json',
      ], { timeout: 60_000 })
      const envelope = JSON.parse(stdout) as { schemaVersion: number, command: string, ok: boolean, data: { motion: string, summary: { totalFrames: number } } }
      expect(envelope.schemaVersion).toBe(1)
      expect(envelope.command).toBe('review.frames')
      expect(envelope.ok).toBe(true)
      expect(envelope.data.motion).toBe('full')
      expect(envelope.data.summary.totalFrames).toBe(4)
    }
    finally {
      await new Promise<void>(r => server.close(() => r()))
    }
  }, 60_000)
})
