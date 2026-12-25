export interface RectBox {
  x: number
  y: number
  width: number
  height: number
}

export type StageVisualWarningCode
  = | 'TACHIE_OVERLAP'
    | 'TACHIE_CLIPPED'
    | 'TACHIE_DIALOG_OCCLUSION'
    | 'STAGE_OVERLAY_BLOCKS_UI'
    | 'BROKEN_STAGE_IMAGE'
    | 'CONSOLE_ERROR'
    | 'EMPTY_STAGE_BACKGROUND'

export interface StageVisualWarning {
  code: StageVisualWarningCode
  severity: 'warning' | 'error'
  message: string
  target?: string
}

export interface RawDomTachieBox {
  characterId: string
  status: string
  position: string
  leaving: boolean
  visible: boolean
  rect: RectBox
  brokenImage: boolean
}

export interface RawDomStageInspection {
  stageRect: RectBox | null
  dialogRect: RectBox | null
  choiceRect: RectBox | null
  fxPreset: string
  cameraTransform: string
  cameraShaking: boolean
  flashVisible: boolean
  dialogOccludedByStage: boolean
  brokenImages: string[]
  tachies: RawDomTachieBox[]
  hasVisualStageContent: boolean
  status: string
}

export interface StageTachieMetrics extends RawDomTachieBox {
  clippedRatio: number
  dialogOcclusionRatio: number
}

export interface TachieOverlapMetric {
  pair: [string, string]
  intersectionArea: number
  overlapRatio: number
}

export interface StageLayoutDiagnostics {
  stageRect: RectBox | null
  dialogRect: RectBox | null
  choiceRect: RectBox | null
  fxPreset: string
  cameraTransform: string
  cameraShaking: boolean
  flashVisible: boolean
  dialogOccludedByStage: boolean
  brokenImages: string[]
  tachies: StageTachieMetrics[]
  tachieOverlaps: TachieOverlapMetric[]
  warnings: StageVisualWarning[]
}

const OVERLAP_WARNING_THRESHOLD = 0.35
const CLIPPED_WARNING_THRESHOLD = 0.25
const BOTTOM_ONLY_CLIPPED_WARNING_THRESHOLD = 0.55
const DIALOG_OCCLUSION_WARNING_THRESHOLD = 0.55
const BENIGN_ACCENT_AREA_RATIO = 0.15
const BENIGN_ACCENT_LOWER_ZONE = 0.35

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function rectArea(rect: RectBox): number {
  if (rect.width <= 0 || rect.height <= 0)
    return 0
  return rect.width * rect.height
}

export function computeIntersectionArea(a: RectBox, b: RectBox): number {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  if (right <= left || bottom <= top)
    return 0
  return (right - left) * (bottom - top)
}

export function computeClippedRatio(box: RectBox, bounds: RectBox): number {
  const area = rectArea(box)
  if (area <= 0)
    return 0
  const inside = computeIntersectionArea(box, bounds)
  const outside = Math.max(0, area - inside)
  return round3(Math.min(1, outside / area))
}

function computeEdgeClippedRatios(box: RectBox, bounds: RectBox): { horizontalOrTop: number, bottomOnly: number } {
  const area = rectArea(box)
  if (area <= 0)
    return { horizontalOrTop: 0, bottomOnly: 0 }
  const extendedBottom: RectBox = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: Math.max(bounds.height, box.y + box.height - bounds.y),
  }
  const insideNoBottom = computeIntersectionArea(box, extendedBottom)
  const horizontalOrTop = round3(Math.max(0, Math.min(1, 1 - insideNoBottom / area)))
  const total = computeClippedRatio(box, bounds)
  return {
    horizontalOrTop,
    bottomOnly: round3(Math.max(0, total - horizontalOrTop)),
  }
}

function isBenignForegroundAccentOverlap(
  a: StageTachieMetrics,
  b: StageTachieMetrics,
  intersectionArea: number,
): boolean {
  const areaA = rectArea(a.rect)
  const areaB = rectArea(b.rect)
  if (areaA <= 0 || areaB <= 0)
    return false
  const [small, large, smallArea, largeArea] = areaA <= areaB
    ? [a, b, areaA, areaB]
    : [b, a, areaB, areaA]
  return (
    smallArea / largeArea < BENIGN_ACCENT_AREA_RATIO
    && intersectionArea / largeArea < BENIGN_ACCENT_AREA_RATIO
    && small.rect.y >= large.rect.y + large.rect.height * BENIGN_ACCENT_LOWER_ZONE
  )
}

export function computeTachieOverlaps(tachies: readonly StageTachieMetrics[]): TachieOverlapMetric[] {
  const active = tachies.filter(item => item.visible && !item.leaving && rectArea(item.rect) > 0)
  const overlaps: TachieOverlapMetric[] = []
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]
      const intersectionArea = computeIntersectionArea(a.rect, b.rect)
      if (intersectionArea <= 0)
        continue
      const minArea = Math.min(rectArea(a.rect), rectArea(b.rect))
      if (minArea <= 0)
        continue
      overlaps.push({
        pair: [a.characterId, b.characterId],
        intersectionArea: Math.round(intersectionArea),
        overlapRatio: round3(Math.min(1, intersectionArea / minArea)),
      })
    }
  }
  return overlaps
}

export function analyzeStageSnapshot(raw: RawDomStageInspection): StageLayoutDiagnostics {
  const brokenImages = [...new Set(raw.brokenImages)]
  const tachies: StageTachieMetrics[] = raw.tachies.map((tachie) => {
    const area = rectArea(tachie.rect)
    const clippedRatio = raw.stageRect && tachie.visible && !tachie.leaving
      ? computeClippedRatio(tachie.rect, raw.stageRect)
      : 0
    let dialogOcclusionRatio = 0
    if (area > 0 && tachie.visible && !tachie.leaving) {
      const dialogOverlap = raw.dialogRect ? computeIntersectionArea(tachie.rect, raw.dialogRect) / area : 0
      const choiceOverlap = raw.choiceRect ? computeIntersectionArea(tachie.rect, raw.choiceRect) / area : 0
      dialogOcclusionRatio = round3(Math.min(1, Math.max(dialogOverlap, choiceOverlap)))
    }
    return {
      ...tachie,
      clippedRatio,
      dialogOcclusionRatio,
    }
  })

  const tachieOverlaps = computeTachieOverlaps(tachies)
  const warnings: StageVisualWarning[] = []

  if (raw.dialogOccludedByStage) {
    warnings.push({
      code: 'STAGE_OVERLAY_BLOCKS_UI',
      severity: 'error',
      message: 'Stage effect overlay covers dialog or choice UI.',
    })
  }

  for (const image of brokenImages) {
    warnings.push({
      code: 'BROKEN_STAGE_IMAGE',
      severity: 'error',
      message: `Stage image failed to load: ${image}`,
      target: image,
    })
  }

  for (const overlap of tachieOverlaps) {
    if (overlap.overlapRatio < OVERLAP_WARNING_THRESHOLD)
      continue
    const first = tachies.find(item => item.characterId === overlap.pair[0] && item.visible && !item.leaving)
    const second = tachies.find(item => item.characterId === overlap.pair[1] && item.visible && !item.leaving)
    if (first && second && isBenignForegroundAccentOverlap(first, second, overlap.intersectionArea))
      continue
    warnings.push({
      code: 'TACHIE_OVERLAP',
      severity: 'warning',
      message: `Tachies "${overlap.pair[0]}" and "${overlap.pair[1]}" overlap by ${(overlap.overlapRatio * 100).toFixed(1)}%.`,
      target: `${overlap.pair[0]},${overlap.pair[1]}`,
    })
  }

  for (const tachie of tachies) {
    if (raw.stageRect && tachie.visible && !tachie.leaving) {
      const { horizontalOrTop, bottomOnly } = computeEdgeClippedRatios(tachie.rect, raw.stageRect)
      if (horizontalOrTop >= CLIPPED_WARNING_THRESHOLD) {
        warnings.push({
          code: 'TACHIE_CLIPPED',
          severity: 'warning',
          message: `Tachie "${tachie.characterId}" is clipped by ${(horizontalOrTop * 100).toFixed(1)}% outside the stage.`,
          target: tachie.characterId,
        })
      }
      else if (bottomOnly >= BOTTOM_ONLY_CLIPPED_WARNING_THRESHOLD) {
        warnings.push({
          code: 'TACHIE_CLIPPED',
          severity: 'warning',
          message: `Tachie "${tachie.characterId}" is clipped by ${(bottomOnly * 100).toFixed(1)}% below the stage bottom.`,
          target: tachie.characterId,
        })
      }
    }
    if (tachie.dialogOcclusionRatio >= DIALOG_OCCLUSION_WARNING_THRESHOLD) {
      warnings.push({
        code: 'TACHIE_DIALOG_OCCLUSION',
        severity: 'warning',
        message: `Dialog/choice UI covers ${(tachie.dialogOcclusionRatio * 100).toFixed(1)}% of tachie "${tachie.characterId}".`,
        target: tachie.characterId,
      })
    }
  }

  if ((raw.status === 'playing' || raw.status === 'waiting-choice') && !raw.hasVisualStageContent) {
    warnings.push({
      code: 'EMPTY_STAGE_BACKGROUND',
      severity: 'warning',
      message: 'Active stage has no visible background, CG, tachie, or canvas content.',
    })
  }

  return {
    stageRect: raw.stageRect,
    dialogRect: raw.dialogRect,
    choiceRect: raw.choiceRect,
    fxPreset: raw.fxPreset,
    cameraTransform: raw.cameraTransform,
    cameraShaking: raw.cameraShaking,
    flashVisible: raw.flashVisible,
    dialogOccludedByStage: raw.dialogOccludedByStage,
    brokenImages,
    tachies,
    tachieOverlaps,
    warnings,
  }
}

/**
 * Browser-safe DOM inspection mirroring `adv review frames` selectors and bounding rules.
 * Safe in jsdom where `document.elementFromPoint` may be absent.
 */
export function inspectStageDom(root: ParentNode, status: string): RawDomStageInspection {
  const toBox = (rect: DOMRect | null | undefined): RectBox | null => {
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

  const stageEl = root.querySelector<HTMLElement>('.adv-game')
  const viewportEl = root.querySelector<HTMLElement>('.adv-stage-viewport')
  const dialogEl = root.querySelector<HTMLElement>('.adv-dialog-box')
  const choiceEl = root.querySelector<HTMLElement>('.adv-choice')
  const tintEl = root.querySelector<HTMLElement>('.adv-stage-effects__tint')
  const flashEl = root.querySelector<HTMLElement>('.adv-stage-effects__flash')

  const stageRect = stageEl ? toBox(stageEl.getBoundingClientRect()) : null
  const dialogRect = isVisibleElement(dialogEl) ? toBox(dialogEl.getBoundingClientRect()) : null

  let choiceRect: RectBox | null = null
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
    if (!isVisibleElement(el) || typeof document.elementFromPoint !== 'function')
      return false
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight)
      return false
    const hit = document.elementFromPoint(cx, cy)
    if (!hit || hit.closest('.adv-ui'))
      return false
    return Boolean(hit.closest('.adv-stage-effects') || hit.closest('.adv-game'))
  }
  const dialogOccludedByStage = checkOccluded(dialogEl) || checkOccluded(choiceHitEl)

  const brokenImages: string[] = []
  const rootForImages: ParentNode = stageEl ?? root
  for (const img of Array.from(rootForImages.querySelectorAll('img'))) {
    if ((img.complete && img.naturalWidth === 0) || img.hasAttribute('data-adv-broken-image')) {
      brokenImages.push(img.getAttribute('src') || img.getAttribute('alt') || 'img')
    }
  }
  for (const bgErr of Array.from(rootForImages.querySelectorAll<HTMLElement>('[data-bg-error], [data-image-error]'))) {
    const value = bgErr.dataset.bgError || bgErr.dataset.imageError
    if (value)
      brokenImages.push(value)
  }

  const tachies: RawDomTachieBox[] = Array.from(root.querySelectorAll<HTMLElement>('.tachie-slot')).map((slot) => {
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
      brokenImage: Boolean(imgEl && ((imgEl.complete && imgEl.naturalWidth === 0) || imgEl.hasAttribute('data-adv-broken-image'))),
    }
  })

  const bgLayers = Array.from(root.querySelectorAll<HTMLElement>('.adv-background__layer--current, .adv-background__layer, .adv-scene .adv-bg, .adv-scene [data-bg-layer], .adv-game .bg-image'))
  const hasLoadedCssBackground = bgLayers.some((el) => {
    const style = getComputedStyle(el)
    return Boolean(style.backgroundImage && style.backgroundImage !== 'none' && !el.dataset.bgError)
  })
  const bgCanvasOrImg = Boolean(
    root.querySelector('.adv-cg img, .adv-pixi-canvas canvas')
    || Array.from(root.querySelectorAll<HTMLImageElement>('.adv-scene img')).some(img => img.complete && img.naturalWidth > 0),
  )
  const hasVisualStageContent = hasLoadedCssBackground || bgCanvasOrImg || tachies.some(t => t.visible && !t.brokenImage)

  const fxPreset = tintEl?.dataset.fxPreset || 'none'
  const cameraTransform = viewportEl ? (getComputedStyle(viewportEl).transform || 'none') : 'none'
  const cameraShaking = Boolean(
    viewportEl?.classList.contains('is-camera-shaking')
    || viewportEl?.classList.contains('is-shaking')
    || stageEl?.classList.contains('is-camera-shaking')
    || stageEl?.classList.contains('is-shaking'),
  )
  const flashVisible = Boolean(flashEl && isVisibleElement(flashEl))

  return {
    stageRect,
    dialogRect,
    choiceRect,
    fxPreset,
    cameraTransform,
    cameraShaking,
    flashVisible,
    dialogOccludedByStage,
    brokenImages,
    tachies,
    hasVisualStageContent,
    status,
  }
}

export function inspectAndAnalyzeStageDom(root: ParentNode, status: string): StageLayoutDiagnostics {
  return analyzeStageSnapshot(inspectStageDom(root, status))
}
