import type { directions, Point } from './map'
import { neighbor, route, step } from './map'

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
    keyDown,
    keyUp: (code: string) => held.delete(code),
    walkTo(point: Point) {
      held.clear()
      path = route(position, point)
    },
    stop,
    tick,
  }
}
