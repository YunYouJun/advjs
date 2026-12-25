import type { RuntimeAddress } from '@advjs/types'
import type { Browser, Page } from '@playwright/test'
import type { ViteDevServer } from 'vite'
import type { RouteStep } from '../cli/video/route'
import type { GameUiViewport } from '../game-ui/screenshot'
import type { RawDomStageInspection, StageLayoutDiagnostics } from './metrics'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'pathe'
import { matchStep } from '../cli/video/route'
import { AdvCommandError } from '../commands/errors'
import { parseGameUiViewport } from '../game-ui/screenshot'
import { analyzeStageSnapshot } from './metrics'

export type StageReviewMotion = 'full' | 'reduced' | 'none'

export const defaultStageReviewViewports: GameUiViewport[] = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'mobile', width: 390, height: 844 },
]

const viewportShorthands: Record<string, GameUiViewport> = {
  desktop: { name: 'desktop', width: 1280, height: 720 },
  mobile: { name: 'mobile', width: 390, height: 844 },
  narrow: { name: 'narrow', width: 390, height: 844 },
}

export function parseStageReviewViewports(inputs: readonly string[] | undefined): GameUiViewport[] {
  if (!inputs?.length)
    return defaultStageReviewViewports.map(item => ({ ...item }))
  const tokens = inputs.flatMap(entry => entry.split(',')).map(part => part.trim()).filter(Boolean)
  if (!tokens.length)
    return defaultStageReviewViewports.map(item => ({ ...item }))
  return tokens.map(token => viewportShorthands[token] ? { ...viewportShorthands[token] } : parseGameUiViewport(token))
}

export interface StageFrameReviewOptions {
  cwd: string
  url?: string
  start?: string
  until?: string
  route?: RouteStep[]
  outDir?: string
  viewports?: GameUiViewport[]
  targets?: string[]
  maxFrames?: number
  maxSteps?: number
  motion?: StageReviewMotion
  sampleDelayMs?: number
  colorScheme?: 'light' | 'dark'
  locale?: string
  inline?: boolean
  timeoutMs?: number
}

export interface StageReviewSourceLocation {
  file?: string
  line?: number
  column?: number
}

export interface StageReviewFrame {
  viewport: string
  width: number
  height: number
  index: number
  address: RuntimeAddress
  status: string
  source?: StageReviewSourceLocation
  stage: Record<string, unknown>
  metrics: StageLayoutDiagnostics
  file: string
  inline?: string
  inlineMimeType?: 'image/png'
}

export interface StageReviewSummary {
  totalFrames: number
  errorCount: number
  warningCount: number
  brokenImageCount: number
  overlapCount: number
  clippedCount: number
}

export interface StageFrameReviewResult {
  url: string
  outDir: string
  report: string
  motion: StageReviewMotion
  sampleDelayMs: number
  frames: StageReviewFrame[]
  missingTargets: string[]
  consoleErrors: string[]
  summary: StageReviewSummary
}

interface RuntimeSnapshotPayload {
  chapterId: string
  nodeId: string
  status: string
  stage: Record<string, unknown>
  choices: string[]
  activityType?: string
  activityId?: string
  traceSeq: number
  cueSignature: string
}

function validatePositiveInt(name: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new AdvCommandError('ADV_USAGE', `Invalid ${name} "${value}"; expected an integer between ${min} and ${max}.`)
  return value
}

function sanitizeSegment(value: string): string {
  const cleaned = value.replace(/[^\w-]+/giu, '-').replace(/^-+|-+$/gu, '')
  return cleaned.slice(0, 48) || 'frame'
}

function ensureDeadline(deadlineMs: number) {
  if (Date.now() > deadlineMs)
    throw new AdvCommandError('ADV_INTERNAL', 'Stage review timed out before finishing capture.')
}

function remainingTimeout(deadlineMs: number, capMs = 20_000): number {
  const left = deadlineMs - Date.now()
  if (left <= 0)
    throw new AdvCommandError('ADV_INTERNAL', 'Stage review timed out before finishing capture.')
  return Math.min(capMs, left)
}

async function importPlaywright(): Promise<typeof import('@playwright/test')> {
  for (const specifier of ['@playwright/test', 'playwright']) {
    try {
      return await import(/* @vite-ignore */ specifier)
    }
    catch {}
  }
  throw new AdvCommandError('ADV_USAGE', 'Stage review screenshots need Playwright. Install it in the project with "npm i -D playwright" and run "npx playwright install chromium".')
}

async function startProjectServer(cwd: string): Promise<{ url: string, server: ViteDevServer }> {
  const { createProjectPreviewServer } = await import('../commands/preview')
  const preview = await createProjectPreviewServer({ userRoot: cwd }, {
    logLevel: 'error',
    clearScreen: false,
    server: { host: '127.0.0.1', port: 0, open: false, watch: null },
  })
  await preview.server.listen()
  const { port } = preview.server.httpServer!.address() as { port: number }
  return { url: `http://127.0.0.1:${port}`, server: preview.server }
}

async function loadSourceLocations(cwd: string): Promise<Map<string, StageReviewSourceLocation>> {
  const map = new Map<string, StageReviewSourceLocation>()
  try {
    const { compileProject } = await import('@advjs/core/project')
    const { loadProject } = await import('../project')
    const loaded = await loadProject({ root: cwd })
    const compiled = await compileProject({ files: loaded.files }, { allowEmptyAssetManifest: true })
    const entries = compiled.sourceMap?.nodes
    if (entries && typeof entries === 'object') {
      for (const [key, loc] of Object.entries(entries)) {
        if (loc && typeof loc === 'object') {
          map.set(key, {
            ...(typeof loc.path === 'string' ? { file: loc.path } : {}),
            ...(typeof loc.line === 'number' ? { line: loc.line } : {}),
            ...(typeof loc.column === 'number' ? { column: loc.column } : {}),
          })
        }
      }
    }
  }
  catch {
    // Best-effort source mapping only; standalone URLs may not have a local project.
  }
  return map
}

async function waitForPlayerReady(page: Page, deadlineMs: number, startSelector?: string): Promise<void> {
  if (startSelector) {
    const startButton = page.locator(startSelector).first()
    await startButton.waitFor({
      state: 'visible',
      timeout: remainingTimeout(deadlineMs, 30_000),
    })
    await startButton.click({ timeout: remainingTimeout(deadlineMs, 10_000) })
    await page.waitForFunction(() => {
      const state = (window as any).$adv?.store?.state
      return Boolean(state?.cursor?.nodeId && state.status !== 'idle')
    }, undefined, { timeout: remainingTimeout(deadlineMs, 30_000) })
    return
  }

  const startMenu = page.locator('[data-adv-ui="game"] .start-menu-item').first()
  const readyPromise = page.waitForFunction(() => {
    const state = (window as any).$adv?.store?.state
    return Boolean(state?.cursor?.nodeId && state.status !== 'idle')
  }, undefined, { timeout: remainingTimeout(deadlineMs, 30_000) }).then(() => 'ready' as const)
  const startPromise = startMenu.waitFor({
    state: 'visible',
    timeout: remainingTimeout(deadlineMs, 30_000),
  }).then(() => 'start' as const, () => 'no-start' as const)

  const winner = await Promise.race([readyPromise, startPromise])
  if (winner === 'start') {
    await startMenu.click({ timeout: remainingTimeout(deadlineMs, 10_000) })
    await page.waitForFunction(() => {
      const state = (window as any).$adv?.store?.state
      return Boolean(state?.cursor?.nodeId && state.status !== 'idle')
    }, undefined, { timeout: remainingTimeout(deadlineMs, 30_000) })
    return
  }
  if (winner === 'no-start') {
    await readyPromise
  }
}

async function installTraceCounter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const host = window as any
    host.__advReviewSeq = 0
    host.__advReviewTraceCleanup?.()
    delete host.__advReviewTraceCleanup
    const subscribe = host.$adv?.runtime?.subscribeTrace
    if (typeof subscribe === 'function') {
      host.__advReviewTraceCleanup = subscribe((entry: { sequence?: number }) => {
        if (entry && typeof entry.sequence === 'number' && entry.sequence > host.__advReviewSeq)
          host.__advReviewSeq = entry.sequence
      })
    }
  })
}

async function readRuntimeSnapshot(page: Page): Promise<RuntimeSnapshotPayload> {
  return await page.evaluate(() => {
    const host = window as any
    const adv = host.$adv
    const state = adv?.store?.state ?? {}
    const cursor = state.cursor ?? { chapterId: 'unknown', nodeId: 'unknown' }
    const current = adv?.store?.current
    const options = Array.isArray(current?.data?.options) ? current.data.options : []
    const resources = adv?.resources
    const cueSignature = JSON.stringify({
      fx: resources?.stageFxCueRef?.value?.sequence ?? 0,
      camera: resources?.cameraCueRef?.value?.sequence ?? 0,
      shake: resources?.cameraShakeCueRef?.value?.sequence ?? 0,
      flash: resources?.cameraFlashCueRef?.value?.sequence ?? 0,
    })
    return {
      chapterId: String(cursor.chapterId ?? 'unknown'),
      nodeId: String(cursor.nodeId ?? 'unknown'),
      status: String(state.status ?? 'playing'),
      stage: state.stage ? JSON.parse(JSON.stringify(state.stage)) as Record<string, unknown> : {},
      choices: state.status === 'waiting-choice'
        ? options.map((opt: { id?: string }) => String(opt?.id ?? '')).filter(Boolean)
        : [],
      activityType: typeof state.pendingActivity?.type === 'string' ? state.pendingActivity.type : undefined,
      activityId: typeof state.pendingActivity?.id === 'string' ? state.pendingActivity.id : undefined,
      traceSeq: Number(host.__advReviewSeq ?? 0),
      cueSignature,
    }
  })
}

async function inspectDomStage(page: Page, status: string): Promise<RawDomStageInspection> {
  return await page.evaluate((currentStatus: string) => {
    const toBox = (rect: DOMRect | null | undefined) => {
      if (!rect || rect.width <= 0 || rect.height <= 0)
        return null
      return {
        x: Math.round(rect.x * 100) / 100,
        y: Math.round(rect.y * 100) / 100,
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      }
    }
    const isVisibleElement = (el: Element | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement))
        return false
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden' || Number.parseFloat(style.opacity || '1') <= 0)
        return false
      const rect = el.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }

    const stageEl = document.querySelector<HTMLElement>('.adv-game')
    const viewportEl = document.querySelector<HTMLElement>('.adv-stage-viewport')
    const dialogEl = document.querySelector<HTMLElement>('.adv-dialog-box')
    const choiceEl = document.querySelector<HTMLElement>('.adv-choice')
    const tintEl = document.querySelector<HTMLElement>('.adv-stage-effects__tint')
    const flashEl = document.querySelector<HTMLElement>('.adv-stage-effects__flash')

    const stageRect = stageEl ? toBox(stageEl.getBoundingClientRect()) : null
    const dialogRect = isVisibleElement(dialogEl) ? toBox(dialogEl.getBoundingClientRect()) : null
    // Use tight bounds of visible .adv-option buttons so a full-screen .adv-choice wrapper
    // does not report false-positive occlusion over side-positioned tachies.
    let choiceRect: { x: number, y: number, width: number, height: number } | null = null
    let choiceHitEl: HTMLElement | null = null
    if (isVisibleElement(choiceEl)) {
      const visibleOptions = Array.from(choiceEl.querySelectorAll<HTMLElement>('.adv-option')).filter(isVisibleElement)
      if (visibleOptions.length > 0) {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const opt of visibleOptions) {
          const r = opt.getBoundingClientRect()
          minX = Math.min(minX, r.left)
          minY = Math.min(minY, r.top)
          maxX = Math.max(maxX, r.right)
          maxY = Math.max(maxY, r.bottom)
        }
        if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
          choiceRect = {
            x: Math.round(minX * 100) / 100,
            y: Math.round(minY * 100) / 100,
            width: Math.round((maxX - minX) * 100) / 100,
            height: Math.round((maxY - minY) * 100) / 100,
          }
        }
        choiceHitEl = visibleOptions[0]
      }
      else {
        const container = choiceEl.querySelector<HTMLElement>('.adv-options-container')
        if (isVisibleElement(container)) {
          choiceRect = toBox(container.getBoundingClientRect())
          choiceHitEl = container
        }
        else {
          choiceRect = toBox(choiceEl.getBoundingClientRect())
          choiceHitEl = choiceEl
        }
      }
    }

    const checkOccluded = (el: HTMLElement | null) => {
      if (!isVisibleElement(el))
        return false
      const rect = el.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight)
        return false
      const hit = document.elementFromPoint(cx, cy)
      if (!hit)
        return false
      if (hit.closest('.adv-ui'))
        return false
      return Boolean(hit.closest('.adv-stage-effects') || hit.closest('.adv-game'))
    }
    const dialogOccludedByStage = checkOccluded(dialogEl) || checkOccluded(choiceHitEl)

    const brokenImages: string[] = []
    const rootForImages = stageEl ?? document.body
    for (const img of Array.from(rootForImages.querySelectorAll('img'))) {
      if (img.complete && img.naturalWidth === 0) {
        const label = img.getAttribute('src') || img.getAttribute('alt') || 'img'
        brokenImages.push(label)
      }
    }
    for (const bgErr of Array.from(rootForImages.querySelectorAll<HTMLElement>('[data-bg-error], [data-image-error]'))) {
      const value = bgErr.dataset.bgError || bgErr.dataset.imageError
      if (value)
        brokenImages.push(value)
    }

    const stageState = ((window as any).$adv?.store?.state?.stage ?? {}) as Record<string, unknown>
    const rawBg = typeof stageState.background === 'string' ? stageState.background.trim() : ''
    const rawCg = typeof stageState.cg === 'string' ? stageState.cg.trim() : ''
    const sceneConfigs = ((window as any).$adv?.gameConfig?.value?.scenes ?? []) as Array<{ id?: string, name?: string, src?: string }>
    const matchedScene = rawBg && Array.isArray(sceneConfigs)
      ? sceneConfigs.find(entry => entry && (entry.id === rawBg || entry.name === rawBg))
      : undefined
    const resolvedBg = typeof matchedScene?.src === 'string' && matchedScene.src.trim()
      ? matchedScene.src.trim()
      : rawBg

    const diagnostics = ((window as any).$adv?.compileDiagnostics?.value ?? []) as Array<{ code?: string, message?: string }>
    const bgFailedDiag = rawBg
      ? diagnostics.find(diagnostic => (
          diagnostic?.code === 'ADV_RUNTIME_RESOURCE_LOAD_FAILED'
          && typeof diagnostic.message === 'string'
          && (diagnostic.message.includes(resolvedBg) || diagnostic.message.includes(rawBg))
        ))
      : undefined
    if (bgFailedDiag?.message)
      brokenImages.push(bgFailedDiag.message)

    const cgFailedDiag = rawCg
      ? diagnostics.find(diagnostic => (
          diagnostic?.code === 'ADV_RUNTIME_RESOURCE_LOAD_FAILED'
          && typeof diagnostic.message === 'string'
          && diagnostic.message.includes(rawCg)
        ))
      : undefined
    if (cgFailedDiag?.message)
      brokenImages.push(cgFailedDiag.message)

    const tachies = Array.from(document.querySelectorAll<HTMLElement>('.tachie-slot')).map((slot) => {
      const charEl = slot.querySelector<HTMLElement>('.tachie-character') ?? slot
      const imgEl = slot.querySelector<HTMLImageElement>('img')
      const style = getComputedStyle(slot)
      const rect = toBox(charEl.getBoundingClientRect()) ?? { x: 0, y: 0, width: 0, height: 0 }
      const visible = style.display !== 'none' && style.visibility !== 'hidden' && Number.parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0
      return {
        characterId: slot.dataset.characterId || imgEl?.alt || charEl.getAttribute('aria-label') || 'unknown',
        status: slot.dataset.tachieStatus || 'default',
        position: slot.dataset.position || 'center',
        leaving: slot.classList.contains('is-leaving'),
        visible,
        rect,
        brokenImage: Boolean(imgEl && imgEl.complete && imgEl.naturalWidth === 0),
      }
    })

    const bgLayers = Array.from(document.querySelectorAll<HTMLElement>('.adv-background__layer--current, .adv-background__layer, .adv-scene .adv-bg, .adv-scene [data-bg-layer], .adv-game .bg-image'))
    const hasLoadedCssBackground = !bgFailedDiag && bgLayers.some((el) => {
      const style = getComputedStyle(el)
      return style.backgroundImage && style.backgroundImage !== 'none' && !el.dataset.bgError
    })
    const bgCanvasOrImg = Boolean(
      document.querySelector('.adv-cg img, .adv-pixi-canvas canvas')
      || Array.from(document.querySelectorAll<HTMLImageElement>('.adv-scene img')).some(img => img.complete && img.naturalWidth > 0),
    )
    const hasVisualStageContent = Boolean(
      hasLoadedCssBackground
      || bgCanvasOrImg
      || tachies.some(item => item.visible && !item.leaving && !item.brokenImage)
      || (Boolean(rawCg) && !cgFailedDiag),
    )

    return {
      stageRect,
      dialogRect,
      choiceRect,
      fxPreset: tintEl?.dataset.fxPreset || (stageState.fx as { preset?: string } | undefined)?.preset || 'none',
      cameraTransform: viewportEl ? getComputedStyle(viewportEl).transform || 'none' : 'none',
      cameraShaking: Boolean(viewportEl?.classList.contains('is-camera-shaking')),
      flashVisible: isVisibleElement(flashEl),
      dialogOccludedByStage,
      brokenImages,
      tachies,
      hasVisualStageContent,
      status: currentStatus,
    }
  }, status)
}

async function advanceNode(
  page: Page,
  snapshot: RuntimeSnapshotPayload,
  route: RouteStep[] | undefined,
  routeState: { index: number },
  deadlineMs: number,
): Promise<boolean> {
  if (snapshot.status === 'ended' || snapshot.status === 'error')
    return false

  if (snapshot.status === 'waiting-choice') {
    if (route?.length) {
      const step = matchStep(route[routeState.index++], snapshot.chapterId, snapshot.choices)
      if (!('choice' in step))
        return false
      await page.evaluate(id => (window as any).$adv?.runtime?.choose?.(id), step.choice)
      return true
    }
    if (snapshot.choices.length > 0) {
      const usedRuntime = await page.evaluate((id) => {
        const choose = (window as any).$adv?.runtime?.choose
        if (typeof choose === 'function')
          return choose(id).then(() => true)
        return false
      }, snapshot.choices[0])
      if (usedRuntime)
        return true
      const option = page.locator('.adv-option').first()
      if (await option.isVisible().catch(() => false)) {
        await option.click({ timeout: remainingTimeout(deadlineMs, 10_000) })
        return true
      }
    }
    return false
  }

  if (snapshot.status === 'waiting-activity') {
    if (!route?.length)
      return false
    const step = matchStep(route[routeState.index++], snapshot.chapterId, [], snapshot.activityType)
    if ('result' in step) {
      await page.evaluate(result => (window as any).$adv?.runtime?.completeActivity?.(result), step.result as unknown)
      return true
    }
    if ('actions' in step) {
      for (const action of step.actions) {
        const target = page.locator(action.selector)
        const actionTimeout = remainingTimeout(deadlineMs, 10_000)
        if (action.fill === undefined)
          await target.click({ timeout: actionTimeout })
        else
          await target.fill(action.fill, { timeout: actionTimeout })
      }
      return true
    }
    return false
  }

  return await page.evaluate(async () => {
    const adv = (window as any).$adv
    if (typeof adv?.$nav?.next === 'function') {
      await adv.$nav.next()
      return true
    }
    if (typeof adv?.runtime?.next === 'function') {
      await adv.runtime.next()
      return true
    }
    return false
  })
}

async function launchBrowser(playwright: typeof import('@playwright/test')): Promise<Browser> {
  try {
    return await playwright.chromium.launch({ channel: 'chromium', headless: true })
  }
  catch {
    return await playwright.chromium.launch({ headless: true }).catch((error: unknown) => {
      throw new AdvCommandError('ADV_USAGE', `Chromium could not start (${error instanceof Error ? error.message.split('\n')[0] : String(error)}). Run "npx playwright install chromium".`)
    })
  }
}

export async function captureStageReviewFrames(options: StageFrameReviewOptions): Promise<StageFrameReviewResult> {
  const maxFrames = validatePositiveInt('maxFrames', options.maxFrames ?? 12, 1, 40)
  const maxSteps = validatePositiveInt('maxSteps', options.maxSteps ?? 120, 1, 500)
  const sampleDelayMs = validatePositiveInt('sampleDelayMs', options.sampleDelayMs ?? 250, 0, 5000)
  const timeoutMs = validatePositiveInt('timeoutMs', options.timeoutMs ?? 90_000, 1000, 600_000)
  const motion: StageReviewMotion = options.motion ?? 'full'
  if (!['full', 'reduced', 'none'].includes(motion))
    throw new AdvCommandError('ADV_USAGE', `Invalid motion "${motion}"; expected full, reduced, or none.`)

  const deadlineMs = Date.now() + timeoutMs
  const viewports = options.viewports?.length ? options.viewports : defaultStageReviewViewports
  const seenViewportNames = new Set<string>()
  for (const viewport of viewports) {
    if (seenViewportNames.has(viewport.name))
      throw new AdvCommandError('ADV_USAGE', `Duplicate viewport name "${viewport.name}"; give each viewport a unique name.`)
    seenViewportNames.add(viewport.name)
  }
  const startSelector = options.start?.trim() || undefined
  const untilChapter = options.until?.trim() || undefined
  const targets = options.targets?.map(item => item.trim()).filter(Boolean) ?? []
  const targetSet = new Set(targets)
  const outDir = resolve(options.cwd, options.outDir ?? '.adv/stage-review')

  const sourceLocations = await loadSourceLocations(options.cwd)
  const playwright = await importPlaywright()
  const started = options.url ? undefined : await startProjectServer(options.cwd)
  const url = (options.url ?? started!.url).replace(/\/+$/u, '')

  const frames: StageReviewFrame[] = []
  const consoleErrors: string[] = []
  const matchedByViewport = new Map<string, Set<string>>()
  let browser: Browser | undefined

  try {
    browser = await launchBrowser(playwright)
    for (const viewport of viewports) {
      ensureDeadline(deadlineMs)
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        locale: options.locale ?? 'zh-CN',
        reducedMotion: motion === 'none' ? 'reduce' : 'no-preference',
        colorScheme: options.colorScheme,
      })
      const page = await context.newPage()
      page.setDefaultTimeout(remainingTimeout(deadlineMs, 20_000))
      if (motion === 'reduced') {
        await page.addInitScript(() => {
          document.documentElement?.setAttribute('data-adv-review-motion', 'reduced')
          try {
            const raw = localStorage.getItem('advjs:settings:global:v1')
            const parsed = raw ? JSON.parse(raw) : {}
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              parsed.motion = 'reduced'
              localStorage.setItem('advjs:settings:global:v1', JSON.stringify(parsed))
            }
          }
          catch {}
        })
      }
      page.on('pageerror', error => consoleErrors.push(`[${viewport.name}] ${error.message}`))
      page.on('console', (message) => {
        if (message.type() === 'error')
          consoleErrors.push(`[${viewport.name}] ${message.text()}`)
      })

      const viewportDir = join(outDir, viewport.name)
      mkdirSync(viewportDir, { recursive: true })
      const routeState = { index: 0 }
      let previousSignature = ''
      let previousCueSignature = ''
      let previousChapter = ''
      let lastChapter = ''
      let reachedUntil = false
      let viewportFrames = 0
      const viewportMatched = new Set<string>()
      matchedByViewport.set(viewport.name, viewportMatched)

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: remainingTimeout(deadlineMs, 30_000) })
        await waitForPlayerReady(page, deadlineMs, startSelector)
        await installTraceCounter(page)
        await page.evaluate(() => {
          (window as any).$adv?.$auto?.stop?.()
        })

        for (let step = 0; step < maxSteps; step++) {
          ensureDeadline(deadlineMs)
          const snapshot = await readRuntimeSnapshot(page)
          if (snapshot.status === 'error')
            throw new AdvCommandError('ADV_INTERNAL', `Runtime error at ${snapshot.chapterId}#${snapshot.nodeId}`)
          lastChapter = snapshot.chapterId
          if (untilChapter && snapshot.chapterId === untilChapter)
            reachedUntil = true

          const fullAddress = `${snapshot.chapterId}#${snapshot.nodeId}`
          const signature = JSON.stringify({
            background: snapshot.stage.background ?? '',
            cg: snapshot.stage.cg ?? '',
            fx: snapshot.stage.fx ?? null,
            camera: snapshot.stage.camera ?? null,
            tachies: snapshot.stage.tachies ?? {},
          })

          let matchesTarget = false
          if (targetSet.size > 0)
            matchesTarget = targetSet.has(fullAddress) || targetSet.has(snapshot.nodeId)

          const shouldCapture = targetSet.size > 0
            ? matchesTarget
            : (step === 0
              || snapshot.chapterId !== previousChapter
              || signature !== previousSignature
              || snapshot.cueSignature !== previousCueSignature
              || snapshot.status === 'waiting-choice'
              || snapshot.status === 'ended')

          if (shouldCapture && viewportFrames < maxFrames) {
            viewportFrames++
            await page.mouse.move(0, 0)
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.())
            if (viewportFrames === 1) {
              const fontsBudgetMs = remainingTimeout(deadlineMs, 10_000)
              await page.evaluate(async (budget: number) => {
                if (!document.fonts?.ready)
                  return
                await Promise.race([
                  document.fonts.ready,
                  new Promise<void>(resolve => setTimeout(resolve, budget)),
                ])
              }, fontsBudgetMs).catch(() => {})
            }
            if (sampleDelayMs > 0)
              await page.waitForTimeout(Math.min(sampleDelayMs, remainingTimeout(deadlineMs, sampleDelayMs)))

            const metrics = analyzeStageSnapshot(await inspectDomStage(page, snapshot.status))
            const padded = String(viewportFrames).padStart(2, '0')
            const file = join(viewportDir, `${padded}-${sanitizeSegment(snapshot.chapterId)}-${sanitizeSegment(snapshot.nodeId)}.png`)
            // Single capture ensures disk PNG and inline MCP preview are bit-for-bit identical.
            const pngBuffer = await page.screenshot({ timeout: remainingTimeout(deadlineMs, 20_000) })
            writeFileSync(file, pngBuffer)
            const inline = options.inline ? pngBuffer.toString('base64') : undefined

            if (targetSet.has(fullAddress))
              viewportMatched.add(fullAddress)
            if (targetSet.has(snapshot.nodeId))
              viewportMatched.add(snapshot.nodeId)

            frames.push({
              viewport: viewport.name,
              width: viewport.width,
              height: viewport.height,
              index: viewportFrames,
              address: { chapterId: snapshot.chapterId, nodeId: snapshot.nodeId },
              status: snapshot.status,
              ...(sourceLocations.get(fullAddress) ? { source: sourceLocations.get(fullAddress) } : {}),
              stage: snapshot.stage,
              metrics,
              file,
              ...(inline ? { inline, inlineMimeType: 'image/png' as const } : {}),
            })
          }

          previousChapter = snapshot.chapterId
          previousSignature = signature
          previousCueSignature = snapshot.cueSignature

          if (snapshot.status === 'ended' || reachedUntil)
            break
          if (targetSet.size > 0 && viewportMatched.size >= targetSet.size)
            break
          if (viewportFrames >= maxFrames)
            break

          const beforeKey = `${snapshot.chapterId}#${snapshot.nodeId}:${snapshot.status}`
          const beforeSeq = snapshot.traceSeq
          const moved = await advanceNode(page, snapshot, options.route, routeState, deadlineMs)
          if (!moved)
            break
          await page.waitForFunction((expected: { key: string, seq: number }) => {
            const host = window as any
            const state = host.$adv?.store?.state
            if (!state?.cursor)
              return true
            const nextKey = `${state.cursor.chapterId}#${state.cursor.nodeId}:${state.status}`
            if (nextKey !== expected.key)
              return true
            return Number(host.__advReviewSeq ?? 0) !== expected.seq
          }, { key: beforeKey, seq: beforeSeq }, { timeout: remainingTimeout(deadlineMs, 5_000) }).catch(() => {
            throw new AdvCommandError('ADV_INTERNAL', `Stage review timed out advancing past ${beforeKey}`)
          })
          // Catch runtime errors triggered by the final permitted step as well.
          const afterAdvance = await readRuntimeSnapshot(page)
          if (afterAdvance.status === 'error')
            throw new AdvCommandError('ADV_INTERNAL', `Runtime error at ${afterAdvance.chapterId}#${afterAdvance.nodeId}`)
        }
        if (untilChapter && !reachedUntil && viewportFrames < maxFrames)
          throw new AdvCommandError('ADV_INTERNAL', `Stage review did not reach chapter "${untilChapter}" (stopped at "${lastChapter || 'unknown'}")`)
      }
      finally {
        await page.evaluate(() => {
          (window as any).__advReviewTraceCleanup?.()
          delete (window as any).__advReviewTraceCleanup
          delete (window as any).__advReviewSeq
        }).catch(() => undefined)
        await context.close()
      }
    }
  }
  finally {
    await browser?.close()
    await started?.server.close()
  }

  const missingTargets = targets.filter(target => (
    viewports.some(vp => !matchedByViewport.get(vp.name)?.has(target))
  ))
  const summary: StageReviewSummary = {
    totalFrames: frames.length,
    errorCount: frames.reduce((sum, frame) => sum + frame.metrics.warnings.filter(w => w.severity === 'error').length, 0) + consoleErrors.length,
    warningCount: frames.reduce((sum, frame) => sum + frame.metrics.warnings.filter(w => w.severity === 'warning').length, 0),
    brokenImageCount: frames.reduce((sum, frame) => sum + frame.metrics.brokenImages.length, 0),
    overlapCount: frames.reduce((sum, frame) => sum + frame.metrics.warnings.filter(w => w.code === 'TACHIE_OVERLAP').length, 0),
    clippedCount: frames.reduce((sum, frame) => sum + frame.metrics.warnings.filter(w => w.code === 'TACHIE_CLIPPED').length, 0),
  }

  const report = join(outDir, 'report.json')
  mkdirSync(outDir, { recursive: true })
  writeFileSync(report, `${JSON.stringify({
    url,
    motion,
    sampleDelayMs,
    frames: frames.map(({ inline: _inline, inlineMimeType: _mime, ...frame }) => frame),
    missingTargets,
    consoleErrors,
    summary,
  }, null, 2)}\n`, 'utf8')

  return {
    url,
    outDir,
    report,
    motion,
    sampleDelayMs,
    frames,
    missingTargets,
    consoleErrors,
    summary,
  }
}
