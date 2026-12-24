import type { RuntimeSnapshot } from '@advjs/types'
import type { Point, Signal } from './map'
import { spawn, tile } from './map'

export interface Progress {
  position: Point
  signal: Signal | null
  story?: RuntimeSnapshot
}

export const saveKey = 'advjs:example:fog-harbor:1'

export function fresh(): Progress {
  return { position: spawn, signal: null }
}

export function readProgress(raw: string | null): Progress {
  if (!raw)
    return fresh()
  if (raw.length > 65536)
    throw new Error('Oversized save')

  const data = JSON.parse(raw)
  const position = data?.position
  if (!Number.isInteger(position?.x) || !Number.isInteger(position?.y) || !tile(position)
    || (data.signal !== null && data.signal !== 'lamp' && data.signal !== 'bell')) {
    throw new Error('Invalid map save')
  }
  // openQuest delegates story schema, program hash and cursor checks to runtime.restore().
  return { position: { x: position.x, y: position.y }, signal: data.signal, story: data.story }
}
