import type { directions, Point } from './map'
import { neighbor, route, step, tile } from './map'

const keys: Record<string, keyof typeof directions> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowRight: 'right',
  ArrowLeft: 'left',
  KeyA: 'left',
  KeyD: 'right',
  KeyS: 'down',
  KeyW: 'up',
}

export function createWalker(start: Point) {
  let position = start
  const player = { ...start }
  const held = new Set<string>()
  let path: Point[] = []
  let guided = false
  let facing = -1

  function stop() {
    held.clear()
    path = []
    Object.assign(player, position)
  }

  function keyDown(code: string) {
    if (!Object.hasOwn(keys, code))
      return false
    if (!held.has(code)) {
      guided = false
      // Retain one step even if keyup arrives before the next animation frame.
      const next = neighbor(position, keys[code])
      path = next ? [next] : []
      held.add(code)
    }
    return true
  }

  function tick(seconds: number) {
    const key = Array.from(held).at(-1)
    if (!path.length && key) {
      const target = neighbor(position, keys[key])
      if (target)
        path.push(target)
    }
    const next = path[0]
    if (!next) {
      Object.assign(player, position)
      return false
    }
    const dx = next.x - player.x
    const dy = next.y - player.y
    if (dx)
      facing = Math.sign(dx)
    const distance = Math.hypot(dx, dy)
    const speed = step * 9 * seconds
    if (distance <= speed) {
      Object.assign(player, next)
      position = next
      path.shift()
    }
    else {
      player.x += dx * speed / distance
      player.y += dy * speed / distance
    }
    return true
  }

  return {
    player,
    get position() { return position },
    get facing() { return facing },
    get trail(): readonly Point[] { return guided ? path : [] },
    keyDown,
    keyUp: (code: string) => held.delete(code),
    walkTo(point: Point) {
      // A tap just outside the path can still land on a walkable tile. A
      // miss should never cancel an earlier walk, especially on a moving map.
      const target = tile(point, 12)
      if (!target)
        return
      const steps = route(position, target)
      if (!steps.length && (position.x !== target.x || position.y !== target.y))
        return
      held.clear()
      guided = true
      path = steps
      return target
    },
    stop,
    tick,
  }
}
