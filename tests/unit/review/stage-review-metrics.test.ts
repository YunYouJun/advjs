import type { RawDomStageInspection } from '../../../packages/advjs/node/review/metrics'
import { describe, expect, it } from 'vitest'
import { parseStageReviewViewports } from '../../../packages/advjs/node/review/frames'
import {
  analyzeStageSnapshot,
  computeClippedRatio,
  computeIntersectionArea,
  computeTachieOverlaps,
} from '../../../packages/advjs/node/review/metrics'

function baseInspection(overrides: Partial<RawDomStageInspection> = {}): RawDomStageInspection {
  return {
    stageRect: { x: 0, y: 0, width: 1280, height: 720 },
    dialogRect: { x: 100, y: 520, width: 1080, height: 180 },
    choiceRect: null,
    fxPreset: 'none',
    cameraTransform: 'none',
    cameraShaking: false,
    flashVisible: false,
    dialogOccludedByStage: false,
    brokenImages: [],
    tachies: [],
    hasVisualStageContent: true,
    status: 'playing',
    ...overrides,
  }
}

describe('stage review geometry metrics', () => {
  it('computes intersection area, clipped ratio, and tachie overlap cleanly', () => {
    expect(computeIntersectionArea(
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 50, y: 50, width: 100, height: 100 },
    )).toBe(2500)
    expect(computeIntersectionArea(
      { x: 0, y: 0, width: 50, height: 50 },
      { x: 60, y: 0, width: 50, height: 50 },
    )).toBe(0)

    expect(computeClippedRatio(
      { x: -50, y: 0, width: 100, height: 100 },
      { x: 0, y: 0, width: 1000, height: 600 },
    )).toBe(0.5)

    const overlaps = computeTachieOverlaps([
      {
        characterId: 'alice',
        status: 'default',
        position: 'left',
        leaving: false,
        visible: true,
        rect: { x: 200, y: 100, width: 200, height: 400 },
        brokenImage: false,
        clippedRatio: 0,
        dialogOcclusionRatio: 0,
      },
      {
        characterId: 'bob',
        status: 'smile',
        position: 'center',
        leaving: false,
        visible: true,
        rect: { x: 300, y: 100, width: 200, height: 400 },
        brokenImage: false,
        clippedRatio: 0,
        dialogOcclusionRatio: 0,
      },
      {
        characterId: 'ghost',
        status: 'default',
        position: 'left',
        leaving: true,
        visible: true,
        rect: { x: 200, y: 100, width: 200, height: 400 },
        brokenImage: false,
        clippedRatio: 0,
        dialogOcclusionRatio: 0,
      },
    ])
    expect(overlaps).toEqual([{
      pair: ['alice', 'bob'],
      intersectionArea: 40000,
      overlapRatio: 0.5,
    }])
  })

  it('emits structured warnings for clean, overlapped, clipped, occluded, broken, and empty stages', () => {
    const clean = analyzeStageSnapshot(baseInspection({
      tachies: [{
        characterId: 'hero',
        status: 'default',
        position: 'center',
        leaving: false,
        visible: true,
        rect: { x: 500, y: 80, width: 240, height: 480 },
        brokenImage: false,
      }],
    }))
    expect(clean.warnings).toEqual([])

    const issues = analyzeStageSnapshot(baseInspection({
      dialogOccludedByStage: true,
      brokenImages: ['/missing-bg.png', '/missing-bg.png'],
      hasVisualStageContent: false,
      tachies: [
        {
          characterId: 'alice',
          status: 'default',
          position: 'left',
          leaving: false,
          visible: true,
          rect: { x: -120, y: 400, width: 240, height: 320 },
          brokenImage: true,
        },
        {
          characterId: 'bob',
          status: 'default',
          position: 'left',
          leaving: false,
          visible: true,
          rect: { x: 0, y: 400, width: 240, height: 320 },
          brokenImage: false,
        },
      ],
    }))
    const codes = issues.warnings.map(w => w.code)
    expect(codes).toContain('STAGE_OVERLAY_BLOCKS_UI')
    expect(codes).toContain('BROKEN_STAGE_IMAGE')
    expect(issues.brokenImages).toEqual(['/missing-bg.png'])
    expect(codes).toContain('TACHIE_OVERLAP')
    expect(codes).toContain('TACHIE_CLIPPED')
    expect(codes).toContain('EMPTY_STAGE_BACKGROUND')
  })

  it('flags severe dialog occlusion over a visible tachie', () => {
    const result = analyzeStageSnapshot(baseInspection({
      dialogRect: { x: 0, y: 300, width: 1280, height: 420 },
      tachies: [{
        characterId: 'hero',
        status: 'default',
        position: 'center',
        leaving: false,
        visible: true,
        rect: { x: 520, y: 200, width: 240, height: 400 },
        brokenImage: false,
      }],
    }))
    expect(result.tachies[0]?.dialogOcclusionRatio).toBe(0.75)
    expect(result.warnings.map(w => w.code)).toContain('TACHIE_DIALOG_OCCLUSION')
  })

  it('parses stage review viewport shorthands and comma-separated specs', () => {
    expect(parseStageReviewViewports(['desktop,mobile'])).toEqual([
      { name: 'desktop', width: 1280, height: 720 },
      { name: 'mobile', width: 390, height: 844 },
    ])
    expect(parseStageReviewViewports(['narrow', 'custom=800x600'])).toEqual([
      { name: 'narrow', width: 390, height: 844 },
      { name: 'custom', width: 800, height: 600 },
    ])
    expect(() => parseStageReviewViewports(['invalid'])).toThrow(/Invalid viewport/u)
  })

  it('distinguishes waist-up bottom extension and foreground miniature pets from real clipping/overlap', () => {
    // Waist-up standing portrait extending ~33% below the bottom edge is normal framing.
    const waistUp = analyzeStageSnapshot(baseInspection({
      dialogRect: null,
      tachies: [
        {
          characterId: 'observer',
          status: 'curious',
          position: 'right',
          leaving: false,
          visible: true,
          rect: { x: 654, y: 65, width: 620, height: 965 },
          brokenImage: false,
        },
        {
          characterId: 'pet-hamster',
          status: 'running',
          position: '58',
          leaving: false,
          visible: true,
          rect: { x: 679, y: 437, width: 127, height: 127 },
          brokenImage: false,
        },
      ],
    }))
    expect(waistUp.tachieOverlaps).toHaveLength(1)
    expect(waistUp.warnings).toEqual([])

    // Miniature sprite covering the upper 35% face zone MUST still emit TACHIE_OVERLAP.
    const faceBlocked = analyzeStageSnapshot(baseInspection({
      dialogRect: null,
      tachies: [
        {
          characterId: 'observer',
          status: 'curious',
          position: 'right',
          leaving: false,
          visible: true,
          rect: { x: 654, y: 65, width: 620, height: 965 },
          brokenImage: false,
        },
        {
          characterId: 'pet-hamster',
          status: 'running',
          position: '58',
          leaving: false,
          visible: true,
          rect: { x: 750, y: 120, width: 127, height: 127 },
          brokenImage: false,
        },
      ],
    }))
    expect(faceBlocked.warnings.map(w => w.code)).toContain('TACHIE_OVERLAP')

    // Top clipping, sideways clipping, and extreme bottom sink (>= 55%) MUST still emit TACHIE_CLIPPED.
    for (const rect of [
      { x: 400, y: -160, width: 240, height: 480 },
      { x: -120, y: 100, width: 240, height: 480 },
      { x: 400, y: 500, width: 240, height: 520 },
    ]) {
      const clipped = analyzeStageSnapshot(baseInspection({
        dialogRect: null,
        tachies: [{
          characterId: 'hero',
          status: 'default',
          position: 'center',
          leaving: false,
          visible: true,
          rect,
          brokenImage: false,
        }],
      }))
      expect(clipped.warnings.map(w => w.code)).toContain('TACHIE_CLIPPED')
    }
  })
})
