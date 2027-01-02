import type { Point } from '../../map'
import type { ExtensionContext, HarborExtension } from '../types'
import { brushes } from '../../scenery'

export const GUIDE_LIGHTS_ID = 'guide-lights'

/**
 * Built-in extension #1: Guide Lights (引路灯).
 * Uses `world:render`, `state:read`, and `events:subscribe` to light walkable
 * trails toward the lighthouse and fog bell while the signal quest is active.
 */
export function guideLights(defaultEnabled = false): HarborExtension {
  let lastKey = ''
  let paths: Point[][] = []

  function refreshPaths(ctx: ExtensionContext) {
    const state = ctx.getState()
    if (state.task !== 'signal') {
      lastKey = ''
      paths = []
      return
    }
    const key = `${state.position.x},${state.position.y}`
    if (lastKey === key)
      return
    lastKey = key
    paths = (['lamp', 'bell'] as const).map(target =>
      ctx.isNear(state.position, target)
        ? []
        : ctx.queryRoute(state.position, state.approach[target]),
    )
  }

  return {
    manifest: {
      id: GUIDE_LIGHTS_ID,
      name: '引路灯',
      version: '1.1.0',
      description: '在引航任务期间点亮通往灯塔与雾钟的像素灯路，靠近目标或完成后自动熄灭。',
      capabilities: ['world:render', 'state:read', 'events:subscribe'],
      defaultEnabled,
      author: 'ADV.JS',
      source: 'builtin',
    },
    setup(ctx) {
      lastKey = ''
      paths = []
      refreshPaths(ctx)
      ctx.on('player:move', () => refreshPaths(ctx))
      ctx.on('quest:phase', () => refreshPaths(ctx))
      ctx.on('quest:signal', () => refreshPaths(ctx))
    },
    onRender({ ctx, layer, time }, extCtx) {
      if (layer !== 'world')
        return
      const state = extCtx.getState()
      if (state.task !== 'signal')
        return
      refreshPaths(extCtx)
      const { box } = brushes(ctx)
      for (const [index, path] of paths.entries()) {
        for (const [step, { x, y }] of path.entries()) {
          // Leave the first tile free so lanterns never cover the player's feet.
          if (step === 0)
            continue
          const lit = time === 0 || (step + 5 - Math.floor(time * 4) % 5) % 5 < 2
          box('#493448', x - 2, y, 5, 2)
          box('#493448', x - 1, y - 2, 3, 5)
          box(index ? '#6addfb' : '#ffac47', x - 1, y, 3, 1)
          box(lit ? '#fff7c6' : '#edd19e', x, y - 1, 1, lit ? 3 : 2)
        }
      }
    },
    dispose() {
      lastKey = ''
      paths = []
    },
  }
}
