import type { Argv } from 'yargs'
import { execFile } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { copyFile, link, mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import process from 'node:process'
import { promisify } from 'node:util'
import { consola } from 'consola'
import { dirname, join, resolve } from 'pathe'
import { t } from './i18n'
import { runCliCommand } from './output'
import { startCapture } from './video/capture'
import { parseRoute, playRoute } from './video/route'

const execute = promisify(execFile)

export function validateTarget(url: string, output: string, width: number, height: number, timeout: number, delay: number, record?: string) {
  const target = new URL(url)
  if (target.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || target.username || target.password)
    throw new Error('Expected a trusted local HTTP player URL')
  if (!output.endsWith('.webm'))
    throw new Error('Expected a .webm output')
  if (record !== undefined && !record.endsWith('.json'))
    throw new Error('Expected a .json record output')
  if (![width, height].every(n => Number.isInteger(n) && n >= 2 && n <= 4096 && n % 2 === 0))
    throw new Error('Expected even dimensions between 2 and 4096')
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 86400 || !Number.isInteger(delay) || delay < 0 || delay > 60000)
    throw new Error('Invalid timeout (1–86400 s) or delay (0–60000 ms)')
}

interface Options {
  url: string
  output: string
  record?: string
  width: number
  height: number
  timeout: number
  delay: number
  route?: string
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
}) {
  const created: Array<{ path: string, ino: bigint, dev: bigint }> = []
  const recordCreated = async (path: string) => {
    const info = await stat(path, { bigint: true })
    created.push({ path, ino: info.ino, dev: info.dev })
  }
  try {
    await publishExclusiveFile(params.videoTemp, params.output)
    await recordCreated(params.output)
    if (params.record && params.recordTemp) {
      await publishExclusiveFile(params.recordTemp, params.record)
      await recordCreated(params.record)
    }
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
  const { url, output, record, width, height, timeout, delay, route, start, until } = options
  validateTarget(url, output, width, height, timeout, delay, record)
  if (!Number.isInteger(options.audioOffset) || Math.abs(options.audioOffset) > 2000)
    throw new Error('Invalid audio offset (±2000 ms)')
  if (existsSync(output))
    throw new Error(`Output already exists: ${output}`)
  if (record && existsSync(record))
    throw new Error(`Record already exists: ${record}`)
  const steps = parseRoute(route ? JSON.parse(await readFile(route, 'utf8')) : [])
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
    let playback: Awaited<ReturnType<typeof playRoute>>
    signal.addEventListener('abort', () => {
      void browser.close()
    }, { once: true })
    try {
      signal.throwIfAborted()
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
      page.setDefaultTimeout(20000)
      page.on('pageerror', error => controller.abort(error))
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
      const finish = await startCapture(page, raw, error => controller.abort(error))
      if (start)
        await page.locator(start).click()
      else if (!await page.evaluate(() => (window as any).$adv.$audio.unlock()))
        throw new Error('Cannot unlock player audio. Use --start from the title page.')
      playback = await playRoute(page, steps, delay, signal, until, { collectRecord: Boolean(record) })
      await finish()
    }
    finally {
      await browser.close()
    }
    const peak = await finalizeVideo(raw, result, options.audioOffset, signal)
    let recordTemp: string | undefined
    if (record) {
      if (!playback.record)
        throw new Error('Missing execution record from playback')
      recordTemp = join(dir, 'record.json')
      await writeFile(recordTemp, `${JSON.stringify(playback.record, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    }
    signal.throwIfAborted()
    await publishExportArtifacts({ videoTemp: result, output, recordTemp, record })
    const { record: _executionRecord, ...summary } = playback
    return {
      output: resolve(output),
      ...(record ? { record: resolve(record) } : {}),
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

export function installExportCommand(cli: Argv) {
  cli.command('export', t('export.desc'), args => args
    .option('url', { type: 'string', demandOption: true, describe: t('export.url') })
    .option('output', { type: 'string', default: 'dist/videos/game.webm' })
    .option('record', { type: 'string', describe: t('export.record') })
    .option('route', { type: 'string', describe: t('export.route') })
    .option('start', { type: 'string', describe: t('export.start') })
    .option('until', { type: 'string', describe: t('export.until') })
    .option('width', { type: 'number', default: 1920 })
    .option('height', { type: 'number', default: 1080 })
    .option('audio-offset', { type: 'number', default: 0, describe: t('export.offset') })
    .option('delay', { type: 'number', default: 2000, describe: t('export.delay') })
    .option('timeout', { type: 'number', default: 3600, describe: t('export.timeout') }), async (argv) => {
    const data = await runCliCommand({ command: 'export', json: !!argv.json, run: () => exportVideo({ ...argv, audioOffset: argv['audio-offset'] }) })
    if (data && !argv.json) {
      consola.success(t('export.video_saved'), data.output)
      if (data.record)
        consola.success(t('export.record_saved'), data.record)
    }
  })
}
