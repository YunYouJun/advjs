import type { Destination, Point } from '../../map'
import type { ExtensionContext, HarborExtension, MinimapLandmark, ReadonlyHarborState } from '../types'

export const HARBOR_COMPASS_ID = 'harbor-compass'

const DESTINATION_NAMES: Readonly<Record<Destination, string>> = {
  keeper: '阿汐（邮局）',
  lamp: '灯塔',
  bell: '雾钟',
}

const DOCKED_BOAT: Point = { x: 219, y: 218 }

function directionLabel(dx: number, dy: number) {
  if (Math.hypot(dx, dy) < 6)
    return '抵达'
  const angle = Math.atan2(dy, dx) * 180 / Math.PI
  if (angle >= -22.5 && angle < 22.5)
    return '东'
  if (angle >= 22.5 && angle < 67.5)
    return '东南'
  if (angle >= 67.5 && angle < 112.5)
    return '南'
  if (angle >= 112.5 && angle < 157.5)
    return '西南'
  if (angle >= -67.5 && angle < -22.5)
    return '东北'
  if (angle >= -112.5 && angle < -67.5)
    return '北'
  if (angle >= -157.5 && angle < -112.5)
    return '西北'
  return '西'
}

function nearestTarget(state: ReadonlyHarborState): { label: string, point: Readonly<Point>, distance: number } {
  if (state.task === 'done') {
    const distance = Math.hypot(DOCKED_BOAT.x - state.position.x, DOCKED_BOAT.y - state.position.y)
    return { label: '邮船', point: DOCKED_BOAT, distance }
  }
  const candidates = state.activeDestinations.length
    ? state.activeDestinations
    : (['keeper'] as const)
  let best: Destination = candidates[0]
  let bestDist = Infinity
  for (const place of candidates) {
    const target = state.places[place]
    const dist = Math.hypot(target.x - state.position.x, target.y - state.position.y)
    if (dist < bestDist) {
      bestDist = dist
      best = place
    }
  }
  return {
    label: DESTINATION_NAMES[best],
    point: state.places[best],
    distance: bestDist,
  }
}

/**
 * Built-in extension #2: Harbor Compass & Minimap (航向小地图).
 * Uses `hud:widget`, `state:read`, and `events:subscribe` to render player
 * coordinates, target bearing, and a compact pixel minimap without touching scene canvas.
 */
export function harborCompass(defaultEnabled = false): HarborExtension {
  function syncHud(ctx: ExtensionContext) {
    const state = ctx.getState()
    const target = nearestTarget(state)
    const dx = target.point.x - state.position.x
    const dy = target.point.y - state.position.y
    const angleDeg = Math.round(Math.atan2(dy, dx) * 180 / Math.PI)
    const heading = directionLabel(dx, dy)
    const routePoints = state.task === 'signal'
      ? ctx.queryRoute(state.position, state.approach[target.point === state.places.bell ? 'bell' : 'lamp'])
      : state.task === 'talk'
        ? ctx.queryRoute(state.position, state.approach.keeper)
        : []

    const landmarks: MinimapLandmark[] = [
      {
        x: state.places.keeper.x,
        y: state.places.keeper.y,
        color: '#95e4df',
        label: '邮局',
        active: state.activeDestinations.includes('keeper'),
      },
      {
        x: state.places.lamp.x,
        y: state.places.lamp.y,
        color: '#ffac47',
        label: '灯塔',
        active: state.activeDestinations.includes('lamp') || state.signal === 'lamp',
      },
      {
        x: state.places.bell.x,
        y: state.places.bell.y,
        color: '#6addfb',
        label: '雾钟',
        active: state.activeDestinations.includes('bell') || state.signal === 'bell',
      },
    ]

    ctx.setHudWidgets([
      {
        kind: 'compass',
        id: 'bearing',
        label: `${Math.round(state.position.x)}, ${Math.round(state.position.y)}`,
        heading,
        targetLabel: target.label,
        distance: target.distance,
        angleDeg,
      },
      {
        kind: 'minimap',
        id: 'harbor-map',
        title: '港口缩略图',
        width: 120,
        height: 68,
        player: state.position,
        landmarks,
        waypoints: routePoints,
      },
    ])
  }

  return {
    manifest: {
      id: HARBOR_COMPASS_ID,
      name: '航向小地图',
      version: '1.0.0',
      description: '显示玩家像素坐标、最近目标方位与距离，以及港口缩略小地图。',
      capabilities: ['hud:widget', 'state:read', 'events:subscribe'],
      defaultEnabled,
      author: 'ADV.JS',
      source: 'builtin',
    },
    setup(ctx) {
      syncHud(ctx)
      ctx.on('player:move', () => syncHud(ctx))
      ctx.on('quest:phase', () => syncHud(ctx))
      ctx.on('quest:signal', () => syncHud(ctx))
    },
  }
}
