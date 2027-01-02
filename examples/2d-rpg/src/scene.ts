import type { HarborExtensionManager, ResolvedMapOverlays } from './extensions'
import type { Point, Signal } from './map'
import type { createWalker } from './walker'
import { places } from './map'
import { brushes, paintHarbor } from './scenery'

// Both sprites share the same silhouette. The keeper wears a blue uniform.
const portrait = [
  '     #######     ',
  '    #hhhhhha#    ',
  '   #hhaaaaaaa#   ',
  '   #aaabbbbaa#   ',
  '  #bbbbbbbbbbb#  ',
  ' #hhaaaaaaaaabb# ',
  '####kkkkkkkkk####',
  '  #kkssssskskk#  ',
  '  #ks##sss##sk#  ',
  '  #ks##sss##sk#  ',
  '  #ksrrsssssrr#  ',
  '   #ksssvssk#    ',
  '    #rrrrrr#     ',
  '   #aarrrrrba#   ',
  '  #haa#aaa#baa#  ',
  '  #aab#aha#bba#  ',
  '  #ss#aahaab#s#  ',
  '   ##baaaaab##   ',
  '    #bbbbbbb#    ',
  '    #########    ',
]
export function actor(ctx: CanvasRenderingContext2D, keeper: boolean, stride = 0, facing = 1) {
  const { box, oval } = brushes(ctx)
  const palette: Record<string, string> = {
    '#': '#231f3c',
    'k': keeper ? '#66334a' : '#3b3047',
    'a': keeper ? '#95e4df' : '#ffc051',
    'b': keeper ? '#3286a4' : '#de7131',
    'h': '#fff3b3',
    's': '#ffcf96',
    'r': '#ec5551',
    'v': '#9b4c46',
  }
  oval('#29294873', 0, 0, 8, 2)
  ctx.save()
  ctx.scale(facing, 1)
  for (const i of [-1, 1]) {
    box('#201d35', i * (3 + Math.abs(stride)) - 2, -4, 5, 5 - Number(i === stride) * 2)
    box('#865058', i * (3 + Math.abs(stride)) - 1, -3, 3)
  }
  box('#db4a49', -10, -10, 9, 3)
  portrait.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]]
      if (color)
        box(color, x - 8, y - 23 - Math.abs(stride))
    }
  })
  ctx.restore()
}

export function createScene(canvas: HTMLCanvasElement, extensions: Pick<HarborExtensionManager, 'render' | 'getMapOverlays'>) {
  const ctx = canvas.getContext('2d')!
  const backdrop = document.createElement('canvas')
  const { box, oval, glow } = brushes(ctx)
  let left = 0
  let top = 0
  let departAt = -Infinity

  function resize() {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const scale = Math.max(Math.min(w / 466, h / 266), Math.min(h / 337, w / 172))
    if (!scale)
      return
    const width = Math.round(w / scale)
    const height = Math.round(h / scale)
    if (width === canvas.width && height === canvas.height)
      return
    canvas.width = width
    canvas.height = height
    backdrop.width = Math.max(canvas.width, 480)
    backdrop.height = canvas.height
    top = Math.round((270 - canvas.height) / 2)
    const start = Math.round((480 - backdrop.width) / 2)
    const background = backdrop.getContext('2d')!
    background.translate(-start, -top)
    paintHarbor(background, start, top)
  }

  function marker(x: number, y: number, time: number) {
    y += Math.round(Math.sin(time * 3) * 1.5)
    glow(x, y, 15, '#ffd5727f')
    for (let i = -9; i <= 9; i++) {
      const w = 8 - Math.floor(Math.abs(i) * 0.85)
      box('#472741', x - w, y + i, 2 * w + 1)
      if (w > 1)
        box(i < 0 ? '#ffed89' : '#ffc351', x - w + 1, y + i, 2 * w - 1)
    }
    box('#652e42', x - 1, y - 5, 3, 7)
    box('#652e42', x - 1, y + 3, 3, 2)
  }

  function boat(x: number, y: number, arrived: boolean) {
    oval('#2227478c', x, y + 2, 28, 3)
    box('#312546', x - 11, y - 21, 22, 16)
    box('#ffb66b', x - 10, y - 18, 20, 12)
    for (let i = -8; i < 8; i += 6)
      box(arrived ? '#fff7a1' : '#6d597b', x + i, y - 16, 4, 5)
    box('#b24248', x - 13, y - 22, 26, 3)
    box('#322445', x + 3, y - 31, 2, 9)
    box('#ff7757', x + 5, y - 31, 8, 4)
    for (let i = 0; i < 9; i++)
      box(i <= 1 ? '#f59658' : i < 6 ? '#ac4351' : '#34243e', x - 25 + i, y - 9 + i, 50 - 2 * i)
    for (const i of [-15, 0, 15])
      box('#ffe5a0', x + i, y - 6, 2, 2)
    box('#96e2df88', x - 18, y + 1, 36)
    if (arrived)
      glow(x, y - 12, 26, '#ffb34294')
  }

  // Draw in map coordinates so the trail stays on the ground as the camera
  // follows the player or the phone rotates.
  function drawTrail(trail: readonly Point[], tap?: TapFeedback) {
    for (const { x, y } of trail) {
      oval('#352642', x, y, 2)
      oval('#fff4bd', x, y, 1)
    }
    const goal = trail.at(-1) ?? (tap && !tap.blocked ? tap.point : undefined)
    if (goal) {
      const { x, y } = goal
      oval('#252541', x, y, 10, 6)
      oval('#94fff0', x, y, 9, 5)
      oval('#1d5360', x, y, 6, 3)
      oval('#fffbe0', x, y, 3, 1)
    }
    if (tap?.blocked) {
      const { x, y } = tap.point
      oval('#39243d', x, y, 9)
      for (let i = -4; i <= 4; i++) {
        box('#ff9985', x + i - 1, y + i - 1, 3, 3)
        box('#ff9985', x - i - 1, y + i - 1, 3, 3)
      }
    }
  }

  function drawWaypoints(waypoints: ResolvedMapOverlays['waypoints'], time: number) {
    for (const waypoint of waypoints) {
      if (waypoint.style === 'line' && waypoint.points.length >= 2) {
        ctx.save()
        ctx.strokeStyle = waypoint.color
        ctx.lineWidth = 1.5
        ctx.setLineDash([3, 3])
        ctx.beginPath()
        ctx.moveTo(waypoint.points[0].x, waypoint.points[0].y)
        for (let i = 1; i < waypoint.points.length; i++)
          ctx.lineTo(waypoint.points[i].x, waypoint.points[i].y)
        ctx.stroke()
        ctx.restore()
        continue
      }
      for (const [index, point] of waypoint.points.entries()) {
        if (waypoint.style === 'lantern') {
          const lit = time === 0 || (index + 5 - Math.floor(time * 4) % 5) % 5 < 2
          box('#493448', point.x - 2, point.y, 5, 2)
          box(waypoint.color, point.x - 1, point.y - 1, 3, 2)
          box(lit ? '#fff7c6' : '#edd19e', point.x, point.y - 1, 1, 2)
        }
        else {
          oval('#2b203a', point.x, point.y, 2)
          oval(waypoint.color, point.x, point.y, 1)
        }
      }
    }
  }

  function drawCustomMarkers(markers: ResolvedMapOverlays['markers'], time: number) {
    for (const markerItem of markers) {
      const x = Math.round(markerItem.x)
      const y = Math.round(markerItem.y + (time === 0 ? 0 : Math.sin(time * 2.5) * 1))
      if (markerItem.shape === 'dot') {
        oval('#231b35', x, y, 4)
        oval(markerItem.color, x, y, 3)
      }
      else if (markerItem.shape === 'beacon') {
        glow(x, y, 10, `${markerItem.color.slice(0, 7)}66`)
        box('#241a36', x - 3, y - 5, 6, 8)
        box(markerItem.color, x - 2, y - 4, 4, 6)
        box('#fffbe0', x - 1, y - 3, 2, 2)
      }
      else {
        box('#241a36', x - 4, y - 1, 9, 3)
        box('#241a36', x - 1, y - 4, 3, 9)
        box(markerItem.color, x - 3, y, 7, 1)
        box(markerItem.color, x, y - 3, 1, 7)
        box('#fff7c6', x, y, 1, 1)
      }
      if (markerItem.label) {
        ctx.save()
        ctx.font = 'bold 8px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const tw = Math.ceil(ctx.measureText(markerItem.label).width) + 8
        const th = 12
        const lx = Math.max(left + tw / 2 + 2, Math.min(left + canvas.width - tw / 2 - 2, x))
        const topY = Math.round(y - 7 - th)
        ctx.fillStyle = '#191730e8'
        ctx.fillRect(Math.round(lx - tw / 2), topY, tw, th)
        ctx.strokeStyle = markerItem.color
        ctx.lineWidth = 1
        ctx.strokeRect(Math.round(lx - tw / 2) + 0.5, topY + 0.5, tw - 1, th - 1)
        ctx.fillStyle = '#fff4d6'
        ctx.fillText(markerItem.label, Math.round(lx), topY + th / 2 + 0.5)
        ctx.restore()
      }
    }
  }

  function draw(walker: ReturnType<typeof createWalker>, walking: boolean, task: 'talk' | 'signal' | 'done', signal: Signal | null, time: number, tap?: TapFeedback) {
    const { player, facing, trail } = walker
    const width = canvas.width
    left = Math.round(width >= 480 ? (480 - width) / 2 : Math.min(480 - width, Math.max(0, player.x - width / 2)))
    ctx.drawImage(backdrop, Math.min(0, -left), 0)
    ctx.save()
    ctx.translate(-left, -top)

    for (let i = 0; i < 118; i++) {
      const x = (i * 197) % 521 - 18 + 3 * Math.sin(time + i)
      const y = (i * 71) % 211 + 88
      if ((y < 105 || y > 235 || (y > 200 && (x < 106 || x > 191)) || (x > 242 && x < 296 && (y < 132 || y > 172))) && Math.sin(time * 1.5 + i) > 0)
        box(y < 125 ? '#ffdc8faa' : '#86cfda99', x, y, 2 + i % 6)
    }
    for (let i = 0; i < 3; i++) {
      const x = 200 + i * 18 + 14 * Math.sin(time / 5)
      const y = 54 - i * 6 + Math.sin(1.2 * time + i) * 3
      box('#472e53', x, y, 2)
      for (const side of [-1, 1])
        box('#472e53', x + 3 * side, y + Math.sin(time * 3 + i) * 1.5, 3)
    }
    for (let i = 0; i < 4; i++) {
      const height = (time * 5 + i * 8) % 32
      oval('#fff7db4f', 130 + 0.44 * height + Math.sin(height * 0.37), 61 - height, 2 + i, 2)
    }
    // A restored ending starts at the wharf. No timer or boat position is saved.
    if (!signal)
      departAt = time
    const travel = signal ? (time ? Math.min((time - departAt) / 3, 1) : 1) : 0
    const boatX = 306 - 87 * travel * (2 - travel)
    if (travel > 0 && travel < 1) {
      for (let i = 0; i < 5; i++)
        box('#b4ecf0a1', boatX + 18 + i * 7, 219 + Math.sin(i + time * 5) * 2, 6 - i)
    }
    boat(boatX, 218 + Math.sin(time * 2) * 1.4, !!signal)
    const swing = signal === 'bell' ? 2 * Math.sin(time * 5) : 0
    oval('#603345', 132 + swing, 198, 6, 6)
    oval('#ffc15a', 132 + swing, 198, 5, 6)
    box('#feeb94', 129 + swing, 195, 2, 6)
    box('#ed8141', 125 + swing, 201, 15, 3)
    box('#642e3d', 131 + swing, 204, 3, 2)
    if (signal === 'bell')
      glow(132, 198, 28, '#ffc635a1')
    if (signal === 'lamp') {
      for (let j = 0; j < 26; j++)
        box('#fff8a727', 370 - 6 * j, 62 - j * 0.6 + Math.sin(time * 1.4) * j * 0.85, 6, 7 + j)
      oval('#ffffbb', 374, 66, 8, 6)
      glow(374, 66, 45, '#ffb631eb')
    }
    for (let i = 0; i < 12; i++)
      box(i < 8 ? '#e85850' : '#ffc36a', 376 + i, 36 + Math.sin(time * 3 - i * 0.36), 1, 5 - i / 4)

    const overlays = extensions.getMapOverlays()
    extensions.render(ctx, 'world', time)
    drawWaypoints(overlays.waypoints, time)
    drawTrail(trail, tap)
    ctx.save()
    ctx.translate(places.keeper.x, places.keeper.y)
    actor(ctx, true)
    ctx.restore()
    if (task === 'talk')
      marker(168, 114, time)
    if (task === 'signal') {
      marker(375, 102, time)
      marker(132, 170, time)
    }
    ctx.save()
    ctx.translate(Math.round(player.x), Math.round(player.y))
    actor(ctx, false, walking ? Math.round(Math.sin(time * 14)) : 0, facing)
    ctx.restore()
    drawCustomMarkers(overlays.markers, time)
    extensions.render(ctx, 'overlay', time)
    ctx.restore()
  }

  function toMap(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    return {
      x: left + (event.clientX - rect.left) / rect.width * canvas.width,
      y: top + (event.clientY - rect.top) / rect.height * canvas.height,
    }
  }
  return { resize, draw, toMap }
}

export interface TapFeedback {
  point: Point
  blocked: boolean
}
