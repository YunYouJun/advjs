import type { Argv } from 'yargs'
import type { AudioStemBus } from './video/capture'
import type { PostProductionOutputs } from './video/post'
import type { ExecutionRecord, RouteStep } from './video/route'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import process from 'node:process'
import { promisify } from 'node:util'
import { consola } from 'consola'
import { dirname, join, resolve } from 'pathe'
import { t } from './i18n'
import { runCliCommand } from './output'
import { AUDIO_STEM_BUSES, startCapture, startFrameCapture, startStemCapture } from './video/capture'
import { parseBatchRoutes, renderPostProductionSidecars, writePostProductionSidecars } from './video/post'
import { parseRoute, playRoute } from './video/route'
import { captureDeterministicFrames, DETERMINISTIC_CLOCK_INIT_SCRIPT } from './video/timeline'

const execute = promisify(execFile)

export type VideoExportMode = 'realtime' | 'frames'
export type VideoExportTimeline = 'realtime' | 'deterministic'

export interface AudioStemManifestEntry {
  bus: AudioStemBus
  file: string
  mimeType: 'audio/webm'
  bytes: number
  sha256: string
  peakDb: number | null
  silent: boolean
}

export interface AudioStemsManifest {
  schemaVersion: 1
  audioOffsetMs: number
  durationMs: number
  stems: AudioStemManifestEntry[]
}

export function validateTarget(
  url: string,
  output: string,
  width: number,
  height: number,
  timeout: number,
  delay: number,
  record?: string,
  options?: {
    mode?: string
    timeline?: string
    fps?: number
    stems?: string
    keepFrames?: boolean
    srt?: string
    ass?: string
    chapters?: string
    edl?: string
    fcpxml?: string
  },
) {
  const target = new URL(url)
  if (target.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.username || target.password)
    throw new Error('Expected a trusted local HTTP player URL')
  if (!output.endsWith('.webm'))
    throw new Error('Expected a .webm output')
  if (record !== undefined && !record.endsWith('.json'))
    throw new Error('Expected a .json record output')
  if (options?.srt !== undefined && !options.srt.endsWith('.srt'))
    throw new Error('Expected a .srt subtitle output')
  if (options?.ass !== undefined && !options.ass.endsWith('.ass'))
    throw new Error('Expected a .ass subtitle output')
  if (options?.chapters !== undefined && !/\.(?:txt|ffmetadata|ffmeta)$/i.test(options.chapters))
    throw new Error('Expected a .txt, .ffmetadata, or .ffmeta chapters output')
  if (options?.edl !== undefined && !options.edl.endsWith('.edl'))
    throw new Error('Expected a .edl marker output')
  if (options?.fcpxml !== undefined && !options.fcpxml.endsWith('.fcpxml'))
    throw new Error('Expected a .fcpxml marker output')
  if (![width, height].every(n => Number.isInteger(n) && n >= 2 && n <= 4096 && n % 2 === 0))
    throw new Error('Expected even dimensions between 2 and 4096')
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 86400 || !Number.isInteger(delay) || delay < 0 || delay > 60000)
    throw new Error('Invalid timeout (1–86400 s) or delay (0–60000 ms)')
  const mode = options?.mode ?? 'realtime'
  if (mode !== 'realtime' && mode !== 'frames')
    throw new Error('Invalid export mode (expected realtime or frames)')
  const timeline = options?.timeline ?? 'realtime'
  if (timeline !== 'realtime' && timeline !== 'deterministic')
    throw new Error('Invalid timeline mode (expected realtime or deterministic)')
  if (timeline === 'deterministic' && mode !== 'frames')
    throw new Error('--timeline deterministic requires --mode frames')
  if (timeline === 'deterministic' && record !== undefined)
    throw new Error('--timeline deterministic does not support --record; use --timeline realtime with --record')
  const hasPostSidecar = Boolean(options?.srt || options?.ass || options?.chapters || options?.edl || options?.fcpxml)
  if (timeline === 'deterministic' && hasPostSidecar)
    throw new Error('--timeline deterministic does not support subtitle/chapter/NLE sidecars; use --timeline realtime')
  if (timeline === 'deterministic' && options?.stems !== undefined)
    throw new Error('--timeline deterministic does not support realtime WebAudio --stems capture; use --timeline realtime with --stems')
  const fps = options?.fps ?? 30
  if (!Number.isInteger(fps) || fps < 1 || fps > 60)
    throw new Error('Invalid fps (expected integer 1–60)')
  if (options?.stems !== undefined && !options.stems.trim())
    throw new Error('Expected a non-empty stems directory path')
  if (options?.keepFrames && mode !== 'frames')
    throw new Error('--keep-frames requires --mode frames')
}

interface Options extends PostProductionOutputs {
  url: string
  output: string
  record?: string
  mode: VideoExportMode
  timeline: VideoExportTimeline
  fps: number
  stems?: string
  keepFrames?: boolean
  width: number
  height: number
  timeout: number
  delay: number
  route?: string
  routeSteps?: RouteStep[]
  start?: string
  until?: string
  audioOffset: number
}

// Remux for seeking, leaving VP9 and Opus packets intact. Decode a separate
// audio output because an audio track can be present but completely silent.
async function finalizeVideo(raw: string, result: string, offset: number, signal: AbortSignal) {
  const inputs = ['-i', raw, '-itsoffset', String(offset / 1000), '-i', raw]
  const copy = ['-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', result]
  const check = ['-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-']
  // Stop decoding video once we have a frame with visible content.
  const visible = 'blackframe=amount=0:threshold=30,metadata=mode=select:key=lavfi.blackframe.pblack:value=99.5:function=less,metadata=mode=print:file=-'
  const frame = ['-map', '0:v:0', '-vf', visible, '-frames:v', '1', '-f', 'null', '-']
  const flags = ['-nostdin', '-hide_banner', '-nostats', '-xerror']
  const { stdout, stderr } = await execute('ffmpeg', [...flags, ...inputs, ...copy, ...check, ...frame], { signal })
  if (!/lavfi\.blackframe\.pblack=\d{1,2}\b/.test(stdout))
    throw new Error('Black or missing tab video')
  const peak = Number(stderr.match(/max_volume: ([-.\d]+) dB/)?.[1])
  if (!(peak > -90))
    throw new Error('Silent or missing tab audio')
  return peak
}

function parsePeakDb(stderr: string): number | null {
  const raw = stderr.match(/max_volume: ([-.\d]+|-inf) dB/)?.[1]
  if (!raw || raw === '-inf')
    return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

/**
 * Remux raw per-bus Opus WebM stems, generate aligned silent Opus tracks for quiet/empty buses,
 * compute peak dBFS + SHA-256, and emit `stems.json`.
 */
export async function finalizeStems(params: {
  rawStemsDir: string
  outputStemsDir: string
  durationMs: number
  audioOffsetMs: number
  signal: AbortSignal
}): Promise<AudioStemsManifest> {
  await mkdir(params.outputStemsDir, { recursive: true })
  const stems: AudioStemManifestEntry[] = []
  const durationSec = Math.max(0.1, params.durationMs / 1000).toFixed(3)
  const flags = ['-nostdin', '-hide_banner', '-nostats', '-xerror']

  for (const bus of AUDIO_STEM_BUSES) {
    const rawFile = join(params.rawStemsDir, `raw-${bus}.webm`)
    const outFileName = `${bus}.webm`
    const outFile = join(params.outputStemsDir, outFileName)
    const rawStat = await stat(rawFile).catch(() => undefined)
    let peakDb: number | null = null

    if (rawStat && rawStat.size > 0) {
      const remuxArgs = [
        ...flags,
        ...(params.audioOffsetMs ? ['-itsoffset', String(params.audioOffsetMs / 1000)] : []),
        '-i',
        rawFile,
        '-map',
        '0:a:0',
        '-c:a',
        'copy',
        outFile,
        '-map',
        '0:a:0',
        '-af',
        'volumedetect',
        '-f',
        'null',
        '-',
      ]
      try {
        const { stderr } = await execute('ffmpeg', remuxArgs, { signal: params.signal })
        peakDb = parsePeakDb(stderr)
      }
      catch {
        // If MediaRecorder emitted only header bytes for an unused bus, emit a valid aligned silent stem.
        await unlink(outFile).catch(() => undefined)
        await execute('ffmpeg', [...flags, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', durationSec, '-c:a', 'libopus', '-b:a', '128k', outFile], { signal: params.signal })
        peakDb = null
      }
    }
    else {
      await execute('ffmpeg', [...flags, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', durationSec, '-c:a', 'libopus', '-b:a', '128k', outFile], { signal: params.signal })
      peakDb = null
    }

    const bytes = await readFile(outFile)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    stems.push({
      bus,
      file: outFileName,
      mimeType: 'audio/webm',
      bytes: bytes.byteLength,
      sha256,
      peakDb,
      silent: peakDb === null || !(peakDb > -90),
    })
  }

  const manifest: AudioStemsManifest = {
    schemaVersion: 1,
    audioOffsetMs: params.audioOffsetMs,
    durationMs: params.durationMs,
    stems,
  }
  await writeFile(join(params.outputStemsDir, 'stems.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

/**
 * Encode numbered PNG frames into a constant-frame-rate VP9 WebM.
 * Optionally mixes active stem audio tracks into the output container using `amix=normalize=0`.
 */
export async function finalizeFrameVideo(params: {
  framesDir: string
  concatPath?: string
  emittedSlots?: number
  fps: number
  result: string
  signal: AbortSignal
  stemsDir?: string
  stemsManifest?: AudioStemsManifest
}): Promise<number | null> {
  const flags = ['-nostdin', '-hide_banner', '-nostats', '-xerror']
  const activeStems = params.stemsDir && params.stemsManifest
    ? params.stemsManifest.stems.filter(stem => !stem.silent)
    : []
  const inputs = params.concatPath
    ? ['-f', 'concat', '-safe', '0', '-i', params.concatPath]
    : ['-framerate', String(params.fps), '-i', join(params.framesDir, 'frame-%06d.png')]
  const args = [...flags, ...inputs]

  if (activeStems.length > 0 && params.stemsDir) {
    for (const stem of activeStems)
      args.push('-i', join(params.stemsDir, stem.file))
    if (activeStems.length === 1) {
      args.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'libopus', '-b:a', '160k')
    }
    else {
      const labels = activeStems.map((_, idx) => `[${idx + 1}:a:0]`).join('')
      args.push('-filter_complex', `${labels}amix=inputs=${activeStems.length}:normalize=0:duration=longest[aout]`, '-map', '0:v:0', '-map', '[aout]', '-c:a', 'libopus', '-b:a', '160k')
    }
  }
  else {
    args.push('-map', '0:v:0', '-an')
  }

  if (params.concatPath)
    args.push('-vf', `fps=${params.fps}`, '-fps_mode', 'cfr')
  else
    args.push('-r', String(params.fps), '-fps_mode', 'cfr')
  if (params.concatPath && params.emittedSlots && params.emittedSlots > 0)
    args.push('-frames:v', String(params.emittedSlots))
  args.push('-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-crf', '24', '-b:v', '0', params.result)
  await execute('ffmpeg', args, { signal: params.signal })

  // Verify video contains at least one visible non-black frame.
  const visible = 'blackframe=amount=0:threshold=30,metadata=mode=select:key=lavfi.blackframe.pblack:value=99.5:function=less,metadata=mode=print:file=-'
  const { stdout } = await execute('ffmpeg', [...flags, '-i', params.result, '-map', '0:v:0', '-vf', visible, '-frames:v', '1', '-f', 'null', '-'], { signal: params.signal })
  if (!/lavfi\.blackframe\.pblack=\d{1,2}\b/.test(stdout))
    throw new Error('Black or missing frame video')

  if (activeStems.length > 0) {
    const { stderr } = await execute('ffmpeg', [...flags, '-i', params.result, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { signal: params.signal })
    return parsePeakDb(stderr)
  }
  return null
}

async function publishExclusiveFile(source: string, target: string) {
  await mkdir(dirname(target), { recursive: true })
  try {
    await link(source, target)
  }
  catch (error: any) {
    if (error?.code === 'EXDEV') {
      // Stage inside the target directory so rename/link never exposes partial bytes.
      const staged = join(dirname(target), `.adv-stage-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
      try {
        await copyFile(source, staged, constants.COPYFILE_EXCL)
        await link(staged, target)
      }
      finally {
        await unlink(staged).catch(() => undefined)
      }
    }
    else {
      throw error
    }
  }
}

export async function publishExportArtifacts(params: {
  videoTemp: string
  output: string
  recordTemp?: string
  record?: string
  sidecars?: Array<{ key: string, temp: string, target: string }>
  stemsTempDir?: string
  stems?: string
  framesTempDir?: string
  framesDir?: string
}) {
  const created: Array<{ path: string, ino: bigint, dev: bigint }> = []
  const recordCreated = async (path: string) => {
    const info = await stat(path, { bigint: true })
    created.push({ path, ino: info.ino, dev: info.dev })
  }
  const publishDirectoryFiles = async (srcDir: string, dstDir: string) => {
    const entries = await readdir(srcDir, { withFileTypes: true })
    await mkdir(dstDir, { recursive: true })
    for (const entry of entries) {
      if (!entry.isFile())
        continue
      const dst = join(dstDir, entry.name)
      await publishExclusiveFile(join(srcDir, entry.name), dst)
      await recordCreated(dst)
    }
  }
  const reserved = new Set<string>()
  const assertUniqueTarget = (target: string) => {
    const full = resolve(target)
    if (reserved.has(full))
      throw new Error(`Duplicate export output destination: ${full}`)
    reserved.add(full)
  }
  try {
    assertUniqueTarget(params.output)
    if (params.record)
      assertUniqueTarget(params.record)
    for (const sidecar of params.sidecars ?? [])
      assertUniqueTarget(sidecar.target)

    await publishExclusiveFile(params.videoTemp, params.output)
    await recordCreated(params.output)
    if (params.record && params.recordTemp) {
      await publishExclusiveFile(params.recordTemp, params.record)
      await recordCreated(params.record)
    }
    for (const sidecar of params.sidecars ?? []) {
      await publishExclusiveFile(sidecar.temp, sidecar.target)
      await recordCreated(sidecar.target)
    }
    if (params.stems && params.stemsTempDir)
      await publishDirectoryFiles(params.stemsTempDir, params.stems)
    if (params.framesDir && params.framesTempDir)
      await publishDirectoryFiles(params.framesTempDir, params.framesDir)
  }
  catch (error) {
    const cleanupErrors: string[] = []
    for (const entry of created.reverse()) {
      try {
        const current = await stat(entry.path, { bigint: true })
        // Only remove the exact inode we created; never delete a file replaced concurrently.
        if (current.ino === entry.ino && current.dev === entry.dev)
          await unlink(entry.path)
      }
      catch (cleanupError: any) {
        if (cleanupError?.code !== 'ENOENT')
          cleanupErrors.push(`${entry.path}: ${cleanupError?.message ?? String(cleanupError)}`)
      }
    }
    if (cleanupErrors.length > 0)
      throw new Error(`${error instanceof Error ? error.message : String(error)} (rollback warnings: ${cleanupErrors.join('; ')})`, { cause: error })
    throw error
  }
}

async function exportVideo(options: Options) {
  const { url, output, record, mode, timeline, fps, stems, keepFrames, width, height, timeout, delay, route, routeSteps, start, until, srt, ass, chapters, edl, fcpxml } = options
  validateTarget(url, output, width, height, timeout, delay, record, { mode, timeline, fps, stems, keepFrames, srt, ass, chapters, edl, fcpxml })
  if (!Number.isInteger(options.audioOffset) || Math.abs(options.audioOffset) > 2000)
    throw new Error('Invalid audio offset (±2000 ms)')
  if (existsSync(output))
    throw new Error(`Output already exists: ${output}`)
  if (record && existsSync(record))
    throw new Error(`Record already exists: ${record}`)
  const requestedSidecars = [srt, ass, chapters, edl, fcpxml].filter((p): p is string => Boolean(p))
  const seenSidecars = new Set<string>([resolve(output), ...(record ? [resolve(record)] : [])])
  for (const sidecarPath of requestedSidecars) {
    const resolvedSidecar = resolve(sidecarPath)
    if (seenSidecars.has(resolvedSidecar))
      throw new Error(`Duplicate export output destination: ${resolvedSidecar}`)
    if (existsSync(resolvedSidecar))
      throw new Error(`Sidecar output already exists: ${resolvedSidecar}`)
    seenSidecars.add(resolvedSidecar)
  }
  if (stems && existsSync(stems)) {
    const existing = await readdir(stems)
    if (existing.length > 0)
      throw new Error(`Stems directory is not empty: ${stems}`)
  }
  const framesTargetDir = keepFrames ? `${output.slice(0, -5)}.frames` : undefined
  if (framesTargetDir && existsSync(framesTargetDir))
    throw new Error(`Frames directory already exists: ${framesTargetDir}`)

  const wantsPost = Boolean(srt || ass || chapters || edl || fcpxml)
  const shouldCollectRecord = Boolean(record) || wantsPost
  const steps = routeSteps !== undefined
    ? parseRoute(routeSteps)
    : parseRoute(route ? JSON.parse(await readFile(route, 'utf8')) : [])
  const require = createRequire(resolve('package.json'))
  let chromium: typeof import('@playwright/test').chromium
  try {
    chromium = require('@playwright/test').chromium
  }
  catch (cause) {
    throw new Error('Install @playwright/test in the project and run pnpm exec playwright install chromium', { cause })
  }
  await execute('ffmpeg', ['-version'])
  await mkdir(dirname(output), { recursive: true })
  const dir = await mkdtemp(join(dirname(output), '.adv-export-'))
  const raw = join(dir, 'raw.webm')
  const rawStemsDir = join(dir, 'raw-stems')
  const stemsTempDir = stems ? join(dir, 'stems') : undefined
  const framesTempDir = mode === 'frames' ? join(dir, 'frames') : undefined
  const result = join(dir, 'video.webm')
  const controller = new AbortController()
  const interrupt = () => controller.abort(new Error('Export interrupted'))
  const timer = setTimeout(() => controller.abort(new Error(`Export timed out after ${timeout}s`)), timeout * 1000)
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    const browser = await chromium.launch({
      channel: 'chromium',
      ignoreDefaultArgs: ['--mute-audio'],
      handleSIGINT: false,
      handleSIGTERM: false,
      args: ['--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'],
    })
    const { signal } = controller
    let playback: Awaited<ReturnType<typeof playRoute>> | undefined
    let durationMs = 0
    let frameCount: number | undefined
    let concatPath: string | undefined
    let emittedSlots: number | undefined
    let deterministicSummary: { chapters: string[], steps: number, status: string, node: string } | undefined
    signal.addEventListener('abort', () => {
      void browser.close()
    }, { once: true })
    try {
      signal.throwIfAborted()
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
      page.setDefaultTimeout(20000)
      page.on('pageerror', error => controller.abort(error))
      if (mode === 'frames' && timeline === 'deterministic')
        await page.addInitScript(DETERMINISTIC_CLOCK_INIT_SCRIPT)
      await page.goto(url, { waitUntil: 'domcontentloaded' })
      if (new URL(page.url()).origin !== new URL(url).origin)
        throw new Error('Player redirected to a different origin')
      if (start) {
        await page.locator(start).waitFor()
      }
      else {
        await page.waitForFunction(() => {
          const state = (window as any).$adv?.store?.state
          return state?.cursor?.nodeId && state.status !== 'idle'
        })
      }
      await page.addStyleTag({ content: '#__advjs-devtools-container__ { display: none !important }' })
      if (mode === 'frames' && timeline === 'deterministic' && framesTempDir) {
        if (start) {
          await page.locator(start).click()
        }
        else {
          await page.evaluate(async () => {
            await (window as any).$adv?.$audio?.unlock?.()
          })
        }
        await page.waitForFunction(() => {
          const state = (window as any).$adv?.store?.state
          return Boolean(state?.cursor?.nodeId && state.status !== 'idle')
        })
        const det = await captureDeterministicFrames({
          page,
          framesDir: framesTempDir,
          fps,
          steps,
          delay,
          until,
          timeoutMs: timeout * 1000,
          signal,
        })
        frameCount = det.frameCount
        durationMs = det.durationMs
        deterministicSummary = {
          chapters: det.chapters,
          steps: det.steps,
          status: det.status,
          node: det.node,
        }
      }
      else {
        const finishVideo = mode === 'realtime'
          ? await startCapture(page, raw, error => controller.abort(error))
          : undefined
        let captureStartedAt = finishVideo ? Date.now() : 0
        if (stems) {
          await page.waitForFunction(() => {
            const host = window as any
            const audio = host.$adv?.$audio ?? host.__adv__?.$audio
            return typeof audio?.createBusCapture === 'function'
          })
        }
        const finishStems = stems
          ? await startStemCapture(page, rawStemsDir, error => controller.abort(error))
          : undefined
        const finishFrames = mode === 'frames' && framesTempDir
          ? await startFrameCapture(page, framesTempDir, fps, signal)
          : undefined
        if (!captureStartedAt)
          captureStartedAt = Date.now()

        if (start)
          await page.locator(start).click()
        else if (!await page.evaluate(() => (window as any).$adv.$audio.unlock()))
          throw new Error('Cannot unlock player audio. Use --start from the title page.')
        playback = await playRoute(page, steps, delay, signal, until, { collectRecord: shouldCollectRecord, startedAt: captureStartedAt })
        if (finishFrames) {
          const frames = await finishFrames()
          frameCount = frames.frameCount
          concatPath = frames.concatPath
          emittedSlots = frames.timelineStats.emittedSlots
        }
        if (finishStems)
          await finishStems()
        if (finishVideo)
          await finishVideo()
        durationMs = Math.max(1, Date.now() - captureStartedAt)
      }
    }
    finally {
      await browser.close()
    }

    let stemsManifest: AudioStemsManifest | undefined
    if (stemsTempDir) {
      stemsManifest = await finalizeStems({
        rawStemsDir,
        outputStemsDir: stemsTempDir,
        durationMs,
        audioOffsetMs: options.audioOffset,
        signal,
      })
    }

    const peak = mode === 'frames' && framesTempDir
      ? await finalizeFrameVideo({ framesDir: framesTempDir, concatPath, emittedSlots, fps, result, signal, stemsDir: stemsTempDir, stemsManifest })
      : await finalizeVideo(raw, result, options.audioOffset, signal)

    let recordTemp: string | undefined
    if (record) {
      if (!playback?.record)
        throw new Error('Missing execution record from playback')
      recordTemp = join(dir, 'record.json')
      await writeFile(recordTemp, `${JSON.stringify(playback.record, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    }
    let sidecarsToPublish: Array<{ key: string, temp: string, target: string }> | undefined
    let postSidecars: Record<string, string> | undefined
    if (wantsPost) {
      if (!playback?.record)
        throw new Error('Missing execution record required for post-production sidecars')
      const renderedSidecars = renderPostProductionSidecars(
        playback.record,
        { srt, ass, chapters, edl, fcpxml },
        {
          fps,
          width,
          height,
          mediaPath: resolve(output),
          excludePaths: [resolve(output), ...(record ? [resolve(record)] : [])],
        },
      )
      sidecarsToPublish = []
      postSidecars = {}
      for (const item of renderedSidecars) {
        const tempPath = join(dir, `sidecar-${item.key}.tmp`)
        await writeFile(tempPath, item.content, { encoding: 'utf8', flag: 'wx' })
        sidecarsToPublish.push({ key: item.key, temp: tempPath, target: item.target })
        postSidecars[item.key] = item.target
      }
    }
    signal.throwIfAborted()
    await publishExportArtifacts({
      videoTemp: result,
      output,
      recordTemp,
      record,
      sidecars: sidecarsToPublish,
      stemsTempDir,
      stems,
      framesTempDir: framesTargetDir ? framesTempDir : undefined,
      framesDir: framesTargetDir,
    })
    const summary = playback
      ? (({ record: _executionRecord, ...rest }) => rest)(playback)
      : deterministicSummary!
    return {
      output: resolve(output),
      ...(record ? { record: resolve(record) } : {}),
      ...(postSidecars ? { post: postSidecars } : {}),
      ...(stems ? { stems: resolve(stems), stemsCount: stemsManifest?.stems.length ?? 0 } : {}),
      ...(framesTargetDir ? { framesDir: resolve(framesTargetDir) } : {}),
      mode,
      timeline,
      ...(frameCount !== undefined ? { fps, frameCount } : {}),
      width,
      height,
      peak,
      ...summary,
    }
  }
  catch (error) {
    throw controller.signal.reason ?? error
  }
  finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
    clearTimeout(timer)
    await rm(dir, { recursive: true, force: true })
  }
}

async function runBatchExport(options: Options & { routes: string }) {
  if (options.route)
    throw new Error('Cannot combine --route and --routes')
  const manifest = parseBatchRoutes(JSON.parse(await readFile(options.routes, 'utf8')))
  const outDir = options.output.endsWith('.webm') ? dirname(options.output) : options.output
  await mkdir(outDir, { recursive: true })
  const results = []
  for (const entry of manifest) {
    const entryOutput = join(outDir, `${entry.name}.webm`)
    const entryRecord = options.record ? join(outDir, `${entry.name}.record.json`) : undefined
    const entryStems = options.stems ? join(outDir, `${entry.name}.stems`) : undefined
    const res = await exportVideo({
      ...options,
      output: entryOutput,
      record: entryRecord,
      stems: entryStems,
      srt: options.srt ? join(outDir, `${entry.name}.srt`) : undefined,
      ass: options.ass ? join(outDir, `${entry.name}.ass`) : undefined,
      chapters: options.chapters ? join(outDir, `${entry.name}.${options.chapters.endsWith('.ffmetadata') || options.chapters.endsWith('.ffmeta') ? 'ffmetadata' : 'chapters.txt'}`) : undefined,
      edl: options.edl ? join(outDir, `${entry.name}.edl`) : undefined,
      fcpxml: options.fcpxml ? join(outDir, `${entry.name}.fcpxml`) : undefined,
      route: undefined,
      routeSteps: entry.route ?? [],
      start: entry.start ?? options.start,
      until: entry.until ?? options.until,
    })
    results.push({ name: entry.name, ...res })
  }
  return { batch: true as const, total: results.length, routes: results }
}

function parseExecutionRecord(raw: unknown): ExecutionRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new TypeError('Expected a JSON execution record object')
  const rec = raw as Record<string, unknown>
  if (rec.schemaVersion !== 1 || !Array.isArray(rec.timeline))
    throw new TypeError('Expected execution record with schemaVersion: 1 and timeline array')
  return raw as ExecutionRecord
}

export function installExportCommand(cli: Argv) {
  cli.command('export', t('export.desc'), args => args
    .command('post', t('export.post_desc'), postArgs => postArgs
      .option('record', { type: 'string', demandOption: true, describe: t('export.record') })
      .option('srt', { type: 'string', describe: t('export.srt') })
      .option('ass', { type: 'string', describe: t('export.ass') })
      .option('chapters', { type: 'string', describe: t('export.chapters') })
      .option('edl', { type: 'string', describe: t('export.edl') })
      .option('fcpxml', { type: 'string', describe: t('export.fcpxml') })
      .option('media', { type: 'string', describe: 'Optional recorded video path referenced by FCPXML media-rep' })
      .option('fps', { type: 'number', default: 30, describe: t('export.fps') })
      .option('width', { type: 'number', default: 1920 })
      .option('height', { type: 'number', default: 1080 })
      .option('title', { type: 'string' }), async (argv) => {
      const data = await runCliCommand({
        command: 'export',
        json: !!argv.json,
        run: async () => {
          const outputs: PostProductionOutputs = {
            srt: argv.srt,
            ass: argv.ass,
            chapters: argv.chapters,
            edl: argv.edl,
            fcpxml: argv.fcpxml,
          }
          if (!Object.values(outputs).some(Boolean))
            throw new Error('Specify at least one output: --srt, --ass, --chapters, --edl, or --fcpxml')
          const recordPath = resolve(argv.record)
          const record = parseExecutionRecord(JSON.parse(await readFile(recordPath, 'utf8')))
          const written = await writePostProductionSidecars(record, outputs, {
            fps: argv.fps,
            width: argv.width,
            height: argv.height,
            title: argv.title,
            mediaPath: argv.media,
            excludePaths: [recordPath],
          })
          return { record: recordPath, written }
        },
      })
      if (data && !argv.json)
        consola.success(t('export.post_saved'), Object.values(data.written).join(', '))
    })
    .option('url', { type: 'string', describe: t('export.url') })
    .option('output', { type: 'string', default: 'dist/videos/game.webm' })
    .option('mode', { type: 'string', default: 'realtime', choices: ['realtime', 'frames'] as const, describe: t('export.mode') })
    .option('timeline', { type: 'string', default: 'realtime', choices: ['realtime', 'deterministic'] as const, describe: t('export.timeline') })
    .option('fps', { type: 'number', default: 30, describe: t('export.fps') })
    .option('stems', { type: 'string', describe: t('export.stems') })
    .option('keep-frames', { type: 'boolean', default: false, describe: t('export.keep_frames') })
    .option('record', { type: 'string', describe: t('export.record') })
    .option('srt', { type: 'string', describe: t('export.srt') })
    .option('ass', { type: 'string', describe: t('export.ass') })
    .option('chapters', { type: 'string', describe: t('export.chapters') })
    .option('edl', { type: 'string', describe: t('export.edl') })
    .option('fcpxml', { type: 'string', describe: t('export.fcpxml') })
    .option('route', { type: 'string', describe: t('export.route') })
    .option('routes', { type: 'string', describe: t('export.routes') })
    .option('start', { type: 'string', describe: t('export.start') })
    .option('until', { type: 'string', describe: t('export.until') })
    .option('width', { type: 'number', default: 1920 })
    .option('height', { type: 'number', default: 1080 })
    .option('audio-offset', { type: 'number', default: 0, describe: t('export.offset') })
    .option('delay', { type: 'number', default: 2000, describe: t('export.delay') })
    .option('timeout', { type: 'number', default: 3600, describe: t('export.timeout') })
    .check((argv) => {
      if (argv._[1] === 'post')
        return true
      if (!argv.url || !String(argv.url).trim())
        throw new Error('Missing required argument: url')
      return true
    }), async (argv) => {
    if (argv._[1] === 'post')
      return
    const opts: Options = {
      ...argv,
      url: String(argv.url),
      mode: argv.mode as VideoExportMode,
      timeline: argv.timeline as VideoExportTimeline,
      keepFrames: argv['keep-frames'],
      audioOffset: argv['audio-offset'],
    }
    type SingleExportResult = Awaited<ReturnType<typeof exportVideo>>
    type BatchExportResult = Awaited<ReturnType<typeof runBatchExport>>
    const data = await runCliCommand<SingleExportResult | BatchExportResult>({
      command: 'export',
      json: !!argv.json,
      run: () => argv.routes ? runBatchExport({ ...opts, routes: argv.routes }) : exportVideo(opts),
    })
    if (data && !argv.json) {
      if ('batch' in data) {
        consola.success(`Exported ${data.total} routes`)
      }
      else {
        consola.success(t('export.video_saved'), data.output)
        if (data.record)
          consola.success(t('export.record_saved'), data.record)
        if (data.stems)
          consola.success(t('export.stems_saved'), data.stems)
        if (data.post)
          consola.success(t('export.post_saved'), Object.values(data.post).join(', '))
      }
    }
  })
}
