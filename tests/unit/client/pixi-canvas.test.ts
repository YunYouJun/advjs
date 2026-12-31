// @vitest-environment jsdom

import type { AdvContext } from '../../../packages/client/types'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import AdvPixiCanvas from '../../../packages/client/components/scene/AdvPixiCanvas.vue'
import { initPixi } from '../../../packages/client/pixi'

const init = vi.fn(async (_canvas: HTMLCanvasElement) => {})
const destroy = vi.fn()
const context = { config: { value: {} }, gameConfig: { value: {} } } as unknown as AdvContext
vi.mock('@advjs/client', () => ({ useAdvContext: () => ({ $adv: context }) }))
vi.mock('../../../packages/client/pixi/game', () => ({
  PixiGame: class {
    init = init
    destroy = destroy
    setAssetsManifest() {}
  },
}))

it('replaces a destroyed WebGL canvas on project refresh and accepts only the latest request', async () => {
  const wrapper = mount(AdvPixiCanvas, { attachTo: document.body })
  try {
    const first = await initPixi(context)
    const canvas = wrapper.get('canvas').element
    expect(init).toHaveBeenCalledWith(canvas)
    first!.destroy()

    const [stale, current] = await Promise.all([initPixi(context), initPixi(context)])
    expect(stale).toBeUndefined()
    expect(current).toBeDefined()
    context.pixiGame = current
    expect(init).toHaveBeenCalledTimes(2)
    expect(init).toHaveBeenLastCalledWith(wrapper.get('canvas').element)
    expect(canvas.isConnected).toBe(false)
    expect(wrapper.get('canvas').element).not.toBe(canvas)
    // A different player without a canvas must not claim this player's surface.
    expect(await initPixi({ ...context, acquirePixiCanvas: undefined })).toBeUndefined()
  }
  finally {
    wrapper.unmount()
  }
  expect(destroy).toHaveBeenCalledTimes(2)
  expect(context.pixiGame).toBeUndefined()
  expect(context.acquirePixiCanvas).toBeUndefined()
})

it('discards a late renderer when the preview is removed during initialization', async () => {
  const wrapper = mount(AdvPixiCanvas, { attachTo: document.body })
  const dispose = vi.fn()
  destroy.mockImplementationOnce(dispose)
  init.mockImplementationOnce(async () => wrapper.unmount())
  expect(await initPixi(context)).toBeUndefined()
  expect(dispose).toHaveBeenCalledOnce()
  expect(document.querySelector('#advjs-pixi-canvas')).toBeNull()
})

it('requires a fresh canvas on reinitialization in a host without a Vue surface', async () => {
  const canvas = document.createElement('canvas')
  canvas.id = 'advjs-pixi-canvas'
  document.body.append(canvas)
  try {
    const renderer = await initPixi(context)
    expect(renderer).toBeDefined()
    renderer!.destroy()
    await expect(initPixi(context)).rejects.toThrow(/new canvas/)
  }
  finally {
    canvas.remove()
  }
})
