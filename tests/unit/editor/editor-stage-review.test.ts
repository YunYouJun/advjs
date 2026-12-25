// @vitest-environment jsdom

import { inspectAndAnalyzeStageDom, inspectStageDom } from '@advjs/core'
import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import StageReviewPanel from '../../../editor/core/app/components/scene/StageReviewPanel.vue'
import { resolveStageCursorSource } from '../../../editor/core/app/composables/useStageReview'

function mockBox(el: Element, x: number, y: number, width: number, height: number) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ x, y, left: x, top: y, right: x + width, bottom: y + height, width, height, toJSON: () => ({}) }),
  })
}

describe('editor stage review', () => {
  it('resolves a compiled runtime address to its source map location', () => {
    const map = {
      'ch1#node-3': { path: 'adv/chapters/ch1/01.adv.md', line: 12, column: 1 },
    }
    expect(resolveStageCursorSource(map, { chapterId: 'ch1', nodeId: 'node-3' })).toEqual({
      path: 'adv/chapters/ch1/01.adv.md',
      line: 12,
      column: 1,
    })
    expect(resolveStageCursorSource(map, { chapterId: 'ch1', nodeId: 'missing' })).toBeNull()
    expect(resolveStageCursorSource(undefined, { chapterId: 'ch1', nodeId: 'node-3' })).toBeNull()
  })

  it('inspects simulated .adv-game DOM and reports clipping, broken image, and empty stage warnings', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="adv-game">
        <div class="adv-stage-viewport"></div>
        <div class="adv-stage-effects__tint" data-fx-preset="rain"></div>
        <div class="tachie-slot" data-character-id="alice" data-tachie-status="smile" data-position="left">
          <div class="tachie-character">
            <img src="broken.png" data-adv-broken-image />
          </div>
        </div>
        <div class="adv-dialog-box"></div>
      </div>
    `
    const game = root.querySelector('.adv-game')!
    const aliceSlot = root.querySelector('.tachie-slot')!
    const aliceChar = root.querySelector('.tachie-character')!
    const dialog = root.querySelector('.adv-dialog-box')!
    mockBox(game, 0, 0, 1280, 720)
    mockBox(aliceSlot, -200, 100, 400, 600)
    mockBox(aliceChar, -200, 100, 400, 600)
    mockBox(dialog, 100, 540, 1080, 160)

    const raw = inspectStageDom(root, 'playing')
    expect(raw.fxPreset).toBe('rain')
    expect(raw.brokenImages).toContain('broken.png')
    expect(raw.cameraShaking).toBe(false)

    root.querySelector('.adv-stage-viewport')!.classList.add('is-camera-shaking')
    expect(inspectStageDom(root, 'playing').cameraShaking).toBe(true)

    const diagnostics = inspectAndAnalyzeStageDom(root, 'playing')
    expect(diagnostics.warnings.some(w => w.code === 'BROKEN_STAGE_IMAGE')).toBe(true)
    expect(diagnostics.warnings.some(w => w.code === 'TACHIE_CLIPPED')).toBe(true)
  })

  it('renders StageReviewPanel warnings and emits inspect/locate/viewport events', async () => {
    const onInspect = vi.fn()
    const onLocate = vi.fn()
    const onPreset = vi.fn()
    const mount = document.createElement('div')
    document.body.appendChild(mount)

    const app = createApp({
      render: () => h(StageReviewPanel, {
        'diagnostics': {
          stageRect: { x: 0, y: 0, width: 1280, height: 720 },
          dialogRect: null,
          choiceRect: null,
          fxPreset: 'none',
          cameraTransform: 'none',
          cameraShaking: false,
          flashVisible: false,
          dialogOccludedByStage: false,
          brokenImages: [],
          tachies: [],
          tachieOverlaps: [],
          warnings: [
            { code: 'EMPTY_STAGE_BACKGROUND', severity: 'warning', message: 'No visible background.' },
          ],
        },
        'viewportPreset': 'live',
        'inspectedAddress': { chapterId: 'ch1', nodeId: 'node-2' },
        'inspectedSource': { path: 'adv/chapters/ch1/01.adv.md', line: 8, column: 1 },
        'zh': true,
        'onInspect': onInspect,
        'onLocate': onLocate,
        'onUpdate:viewportPreset': onPreset,
      }),
    })
    app.mount(mount)
    await nextTick()

    expect(mount.textContent).toContain('EMPTY_STAGE_BACKGROUND')
    expect(mount.textContent).toContain('ch1#node-2')
    const buttons = Array.from(mount.querySelectorAll('button'))
    buttons.find(b => b.textContent?.includes('390×844'))?.click()
    buttons.find(b => b.textContent?.includes('重新检查'))?.click()
    buttons.find(b => b.textContent?.includes('定位源码'))?.click()

    expect(onPreset).toHaveBeenCalledWith('mobile')
    expect(onInspect).toHaveBeenCalledTimes(1)
    expect(onLocate).toHaveBeenCalledTimes(1)

    app.unmount()
    mount.remove()
  })
})
