import type { HarborExtension } from './extensions'
import type { Point } from './map'
import { approach, near, route } from './map'
import { brushes } from './scenery'

/** Only recompute the two walkable trails when the player crosses a tile. */
export function guideLights(enabled: boolean): HarborExtension {
  let lastTile = ''
  let paths: Point[][] = []
  return {
    id: 'guide-lights',
    name: '引路灯',
    enabled,
    draw(ctx, { position, task, time }) {
      if (task !== 'signal')
        return
      const key = `${position.x},${position.y}`
      if (lastTile !== key) {
        lastTile = key
        paths = (['lamp', 'bell'] as const).map(target => near(position, target) ? [] : route(position, approach[target]))
      }
      const { box } = brushes(ctx)
      for (const [index, path] of paths.entries()) {
        for (const [step, { x, y }] of path.entries()) {
          // Leave the first tile free so the lights never cover the player's feet.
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
  }
}
