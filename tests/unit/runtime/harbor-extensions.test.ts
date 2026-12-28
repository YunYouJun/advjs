import type { HarborExtension } from '../../../examples/2d-rpg/src/extensions'
import { expect, it, vi } from 'vitest'
import { createExtensionLayer } from '../../../examples/2d-rpg/src/extensions'
import { guideLights } from '../../../examples/2d-rpg/src/guide-lights'
import { spawn, tile } from '../../../examples/2d-rpg/src/map'

function canvas() {
  const pixels: { x: number, y: number, color: string }[] = []
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    fillStyle: '',
    fillRect(x: number, y: number, width: number, height: number) {
      if (width === 3 && height === 1)
        pixels.push({ x: x + 1, y, color: this.fillStyle })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, pixels }
}

it('only lights walkable tiles during the signal quest and respects the local switch', () => {
  const layer = createExtensionLayer([guideLights(false)])
  const { ctx, pixels } = canvas()
  layer.draw(ctx, spawn, 'signal', 0)
  expect(pixels).toEqual([])
  layer.setEnabled('guide-lights', true)
  layer.draw(ctx, spawn, 'talk', 0)
  expect(pixels).toEqual([])
  layer.draw(ctx, spawn, 'signal', 0)
  expect(pixels.some(point => point.x === 376)).toBe(true)
  expect(pixels.some(point => point.y === 216)).toBe(true)
  expect(pixels.every(point => tile(point))).toBe(true)
  pixels.length = 0
  layer.draw(ctx, { x: 376, y: 160 }, 'signal', 1)
  expect(pixels.every(point => point.x < 376)).toBe(true)
  expect(pixels.length).toBeGreaterThan(0)
  pixels.length = 0
  layer.draw(ctx, spawn, 'done', 0)
  layer.setEnabled('guide-lights', false)
  layer.draw(ctx, spawn, 'signal', 0)
  expect(pixels).toEqual([])
})

it('isolates a failed extension, preserves the position and continues drawing the next one', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const { ctx } = canvas()
    const broken: HarborExtension = {
      id: 'broken',
      name: 'Broken',
      enabled: true,
      draw: (_, frame) => {
        Object.assign(frame.position, { x: 0 })
      },
    }
    const draw = vi.fn()
    const layer = createExtensionLayer([broken, { ...broken, id: 'steady', draw }])
    const position = { ...spawn }
    layer.draw(ctx, position, 'signal', 0)
    layer.draw(ctx, position, 'signal', 0)
    expect(layer.isEnabled('broken')).toBe(false)
    expect(position).toEqual(spawn)
    expect(error).toHaveBeenCalledTimes(1)
    expect(draw).toHaveBeenCalledTimes(2)
    expect(ctx.save).toHaveBeenCalledTimes(3)
    expect(ctx.restore).toHaveBeenCalledTimes(3)
    expect(() => createExtensionLayer([broken, broken])).toThrow(/duplicate/)
    expect(() => layer.setEnabled('missing', true)).toThrow(/Unknown/)
  }
  finally {
    error.mockRestore()
  }
})
