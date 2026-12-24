export interface Point { x: number, y: number }
export type Signal = 'lamp' | 'bell'
export type Destination = 'keeper' | Signal

export const spawn = { x: 192, y: 160 }
export const places = {
  keeper: { x: 168, y: 152 },
  lamp: { x: 376, y: 144 },
  bell: { x: 136, y: 216 },
}
// Approach from the path so the player never covers the object being used.
export const approach = {
  keeper: { x: 184, y: 152 },
  lamp: { x: 376, y: 160 },
  bell: { x: 152, y: 216 },
}
export const step = 8
export const directions = {
  up: { x: 0, y: -step },
  down: { x: 0, y: step },
  left: { x: -step, y: 0 },
  right: { x: step, y: 0 },
}

export function near(player: Point, place: Destination) {
  const target = places[place]
  return Math.hypot(player.x - target.x, player.y - target.y) <= 26
}

// Walkable tile centers on the quay, footbridge, east island and wooden pier.
const cells = new Map<string, Point>()
for (const [left, top, right, bottom] of [
  [56, 144, 216, 176],
  [224, 144, 304, 160],
  [312, 136, 416, 160],
  [136, 184, 160, 200],
  [120, 208, 176, 224],
]) {
  for (let y = top; y <= bottom; y += step) {
    for (let x = left; x <= right; x += step) {
      if ((x === places.keeper.x && y === places.keeper.y) || (x <= 136 && y === 208))
        continue
      cells.set(`${x},${y}`, { x, y })
    }
  }
}

export function tile(point: Point, tolerance = 0) {
  const exact = cells.get(`${point.x},${point.y}`)
  if (exact || !tolerance)
    return exact
  let result: Point | undefined
  for (const cell of cells.values()) {
    const distance = Math.hypot(point.x - cell.x, point.y - cell.y)
    if (distance <= tolerance) {
      tolerance = distance
      result = cell
    }
  }
  return result
}

export function neighbor(from: Point, direction: keyof typeof directions) {
  const delta = directions[direction]
  return tile({ x: from.x + delta.x, y: from.y + delta.y })
}

/** A short breadth-first search keeps click-to-walk on land, including around corners. */
export function route(from: Point, to: Point) {
  const start = tile(from)
  const end = tile(to, 12)
  if (!start || !end)
    return []
  const queue = [start]
  const previous = new Map<Point, Point>()
  previous.set(start, start)
  for (const cell of queue) {
    if (cell === end)
      break
    for (const direction of ['left', 'right', 'up', 'down'] as const) {
      const next = neighbor(cell, direction)
      if (next && !previous.has(next)) {
        previous.set(next, cell)
        queue.push(next)
      }
    }
  }
  const path: Point[] = []
  if (previous.has(end)) {
    for (let cursor = end; cursor !== start; cursor = previous.get(cursor)!)
      path.push(cursor)
  }
  return path.reverse()
}
