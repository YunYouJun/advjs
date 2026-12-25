// @vitest-environment jsdom
import type { AdvGameConfig, RuntimeState } from '@advjs/types'
import type { AdvPresentationResources } from '../../../packages/client/runtime/effects'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import AdvStageEffects from '../../../packages/client/components/scene/AdvStageEffects.vue'
import { injectionAdvContext } from '../../../packages/client/constants'
import { applyRuntimePresentationEffects } from '../../../packages/client/runtime/effects'
import {
  resolveCameraShakeAmplitude,
  resolveStageCameraStyle,
  resolveStageFxStyle,
} from '../../../packages/client/runtime/stage-fx'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function createResources(): AdvPresentationResources {
  return {
    charactersMap: new Map(),
    tachiesMapRef: ref(new Map()),
    backgroundCueRef: ref(),
    cgCueRef: ref(),
    transitionCueRef: ref(),
    tachieCueRef: ref(),
    stageFxCueRef: ref(),
    cameraCueRef: ref(),
    cameraShakeCueRef: ref(),
    cameraFlashCueRef: ref(),
  }
}

const baseState: RuntimeState = {
  status: 'playing',
  cursor: { chapterId: 'one', nodeId: 'line' },
  variables: {},
  stage: {
    background: 'classroom',
    audio: { bgm: null, ambience: {} },
    cg: '',
    tachies: {},
    fx: { preset: 'noir', intensity: 0.8 },
    camera: { zoom: 1.25, panX: -10, panY: 5 },
  },
  choices: [],
  visited: [],
}

describe('stage fx and camera client presentation', () => {
  it('resolves fx presets with intensity, vignette override, and motion preferences', () => {
    const noir = resolveStageFxStyle({ preset: 'noir', intensity: 0.8 })
    expect(noir.filter).toContain('grayscale(0.8)')
    expect(noir.vignetteOpacity).toBeCloseTo(0.36, 3)
    expect(noir.transitionDurationMs).toBe(420)

    const override = resolveStageFxStyle(
      { preset: 'sunset', intensity: 1, vignette: 0.6 },
      { durationMs: 900, motion: 'reduced' },
    )
    expect(override.tint).toBeDefined()
    expect(override.vignetteOpacity).toBe(0.6)
    expect(override.transitionDurationMs).toBe(140)

    const disabled = resolveStageFxStyle({ preset: 'blur', intensity: 0.5 }, { motion: 'none' })
    expect(disabled.filter).toBe('blur(2px)')
    expect(disabled.transitionDurationMs).toBe(0)

    expect(resolveStageFxStyle(undefined)).toMatchObject({ vignetteOpacity: 0 })
    expect(resolveStageFxStyle({ preset: 'none' })).toMatchObject({ vignetteOpacity: 0 })
  })

  it('resolves camera transform and shake amplitudes with motion preferences', () => {
    expect(resolveStageCameraStyle(undefined).transform).toBe('none')
    expect(resolveStageCameraStyle({ zoom: 1, panX: 0, panY: 0 }).transform).toBe('none')

    const active = resolveStageCameraStyle(
      { zoom: 1.25, panX: -10, panY: 5 },
      { durationMs: 800, easing: 'ease-out', motion: 'full' },
    )
    expect(active.transform).toBe('translate3d(-10%, 5%, 0) scale(1.25)')
    expect(active.transition).toBe('transform 800ms ease-out')

    const reduced = resolveStageCameraStyle(
      { zoom: 1.2 },
      { durationMs: 800, motion: 'reduced' },
    )
    expect(reduced.transitionDurationMs).toBe(140)

    const none = resolveStageCameraStyle({ zoom: 1.2 }, { motion: 'none' })
    expect(none.transition).toBe('none')

    expect(resolveCameraShakeAmplitude('soft')).toBe(4)
    expect(resolveCameraShakeAmplitude('medium')).toBe(9)
    expect(resolveCameraShakeAmplitude('hard')).toBe(16)
  })

  it('routes simultaneous set, shake, and flash camera cues to separate channels without overwriting', () => {
    const resources = createResources()
    const config = { characters: [] } as unknown as AdvGameConfig

    applyRuntimePresentationEffects(
      [
        { type: 'stage.fx', payload: { type: 'fx', preset: 'sepia', intensity: 0.7, duration: 500 } },
        { type: 'stage.camera', payload: { type: 'camera', action: 'set', zoom: 1.3, duration: 800 } },
        { type: 'stage.camera', payload: { type: 'camera', action: 'shake', intensity: 'hard', duration: 380 } },
        { type: 'stage.camera', payload: { type: 'camera', action: 'flash', color: 'red', duration: 240 } },
      ],
      baseState,
      resources,
      config,
    )
    expect(resources.stageFxCueRef?.value?.value).toEqual({
      preset: 'sepia',
      intensity: 0.7,
      duration: 500,
    })
    expect(resources.cameraCueRef?.value?.value).toEqual({
      action: 'set',
      zoom: 1.3,
      duration: 800,
    })
    expect(resources.cameraShakeCueRef?.value?.value).toEqual({
      intensity: 'hard',
      duration: 380,
    })
    expect(resources.cameraFlashCueRef?.value?.value).toEqual({
      color: 'red',
      duration: 240,
    })

    applyRuntimePresentationEffects(
      [{ type: 'runtime.back' }],
      baseState,
      resources,
      config,
    )
    expect(resources.stageFxCueRef?.value?.value).toEqual({
      preset: 'noir',
      intensity: 0.8,
      duration: 0,
      instant: true,
    })
    expect(resources.cameraCueRef?.value?.value).toEqual({
      action: 'set',
      zoom: 1.25,
      panX: -10,
      panY: 5,
      duration: 0,
      instant: true,
    })
    expect(resources.cameraShakeCueRef?.value?.value).toEqual({ instant: true })
    expect(resources.cameraFlashCueRef?.value?.value).toEqual({ instant: true })
  })

  it('cancels queued flash requestAnimationFrame immediately on history navigation', async () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>()
    let nextRafId = 1
    const cancelSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id)
    })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++
      rafCallbacks.set(id, cb)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', cancelSpy)

    const resources = createResources()
    const state = reactive(structuredClone(baseState))
    const config = { characters: [] } as unknown as AdvGameConfig
    const wrapper = mount(AdvStageEffects, {
      global: {
        plugins: [createPinia()],
        provide: {
          [injectionAdvContext as symbol]: {
            store: { state },
            resources,
          },
        },
      },
    })

    applyRuntimePresentationEffects(
      [{ type: 'stage.camera', payload: { type: 'camera', action: 'flash', color: 'white', duration: 240 } }],
      state,
      resources,
      config,
    )
    await nextTick()
    expect(rafCallbacks.size).toBe(1)

    applyRuntimePresentationEffects(
      [{ type: 'runtime.back' }],
      state,
      resources,
      config,
    )
    await nextTick()
    expect(cancelSpy).toHaveBeenCalledWith(1)
    expect(rafCallbacks.size).toBe(0)
    expect(wrapper.find('.adv-stage-effects__flash').exists()).toBe(false)
    wrapper.unmount()
  })
})
