import type {
  CustomEventCounterSpec,
  CustomExtensionSpec,
  CustomHudBadgeSpec,
  CustomMarkerSpec,
  CustomWaypointSpec,
  CustomWorldEffectSpec,
  ExtensionCapability,
  ExtensionMarker,
  ExtensionWaypoint,
  HarborEvent,
  HarborExtension,
  HarborTask,
  HudTone,
  HudWidget,
  MarkerShape,
  ReadonlyHarborState,
  WaypointStyle,
} from './types'
import { validateManifest, WORLD_HEIGHT, WORLD_WIDTH } from './manager'

const MAX_SPEC_BYTES = 16384
const COLOR_PATTERN = /^#[0-9a-f]{3,8}$/i
const HARBOR_TASKS = new Set<string>(['talk', 'signal', 'done'])
const HUD_TONES = new Set<string>(['neutral', 'warm', 'info', 'success'])
const MARKER_SHAPES = new Set<string>(['diamond', 'dot', 'beacon'])
const WAYPOINT_STYLES = new Set<string>(['dots', 'line', 'lantern'])
const EVENT_TYPES = new Set<string>([
  'player:move',
  'player:interact',
  'quest:phase',
  'quest:signal',
  'dialog:open',
  'dialog:close',
  'map:tap',
  'extension:toggle',
])
const TEMPLATE_TOKEN_PATTERN = /\{(x|y|task|signal)\}/g
const SCRIPT_FILE_PATTERN = /\.(?:[cm]?js|ts|jsx|tsx)$/i

export interface CustomExtensionValidationResult {
  ok: true
  spec: CustomExtensionSpec
  extension: HarborExtension
}

export interface CustomExtensionValidationFailure {
  ok: false
  error: string
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label}必须是 JSON 对象。`)
  return value as Record<string, unknown>
}

function assertColor(value: unknown, label: string): string {
  if (typeof value !== 'string' || !COLOR_PATTERN.test(value))
    throw new Error(`${label}必须是有效的十六进制颜色（如 #ffcf7a）。`)
  return value
}

function assertBoundedNumber(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`${label}必须是 ${min} 到 ${max} 之间的数字。`)
  return value
}

function parseWhenTask(value: unknown, label: string): readonly HarborTask[] | undefined {
  if (value === undefined)
    return undefined
  if (!Array.isArray(value) || value.length === 0)
    throw new Error(`${label}必须是非空任务阶段数组。`)
  for (const item of value) {
    if (typeof item !== 'string' || !HARBOR_TASKS.has(item))
      throw new Error(`${label}包含未知任务阶段：${String(item)}`)
  }
  return Object.freeze([...new Set(value)] as HarborTask[])
}

function parseTone(value: unknown): HudTone | undefined {
  if (value === undefined)
    return undefined
  if (typeof value !== 'string' || !HUD_TONES.has(value))
    throw new Error(`未知的徽章色调：${String(value)}`)
  return value as HudTone
}

function hasCapability(capabilities: readonly ExtensionCapability[], capability: ExtensionCapability, feature: string) {
  if (!capabilities.includes(capability))
    throw new Error(`使用「${feature}」需要在 manifest.capabilities 中声明 "${capability}" 权限。`)
}

function matchesTask(whenTask: readonly HarborTask[] | undefined, task: HarborTask) {
  return !whenTask || whenTask.includes(task)
}

function formatTask(task: HarborTask) {
  if (task === 'talk')
    return '交谈'
  if (task === 'signal')
    return '引航'
  return '靠岸'
}

function formatTemplate(template: string, state?: ReadonlyHarborState) {
  if (!state)
    return template
  return template.replace(TEMPLATE_TOKEN_PATTERN, (_, key: string) => {
    switch (key) {
      case 'x': return String(Math.round(state.position.x))
      case 'y': return String(Math.round(state.position.y))
      case 'task': return formatTask(state.task)
      case 'signal': return state.signal === 'lamp' ? '灯塔' : state.signal === 'bell' ? '雾钟' : '未选择'
      default: return ''
    }
  })
}

export function validateCustomExtensionFile(fileName: string): CustomExtensionValidationFailure | undefined {
  if (SCRIPT_FILE_PATTERN.test(fileName)) {
    return {
      ok: false,
      error: `出于安全考虑，浏览器不会执行本地脚本（${fileName}）。请导入声明权限边界的 .json 扩展定义文件。`,
    }
  }
  if (!fileName.toLowerCase().endsWith('.json')) {
    return {
      ok: false,
      error: '仅支持导入 .json 格式的声明式扩展定义文件。',
    }
  }
  return undefined
}

export function parseCustomExtensionJson(
  raw: string,
  reservedIds: ReadonlySet<string> = new Set(),
): CustomExtensionValidationResult | CustomExtensionValidationFailure {
  if (!raw.trim())
    return { ok: false, error: '请输入或选择扩展 JSON 定义。' }
  if (raw.length > MAX_SPEC_BYTES)
    return { ok: false, error: `扩展定义超过 ${MAX_SPEC_BYTES} 字节限制。` }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  }
  catch (error) {
    return { ok: false, error: `JSON 语法错误：${error instanceof Error ? error.message : String(error)}` }
  }

  try {
    const root = asObject(parsed, '扩展定义')
    if (root.schemaVersion !== 1)
      throw new Error('仅支持 schemaVersion: 1 的声明式扩展定义。')

    const allowedRootKeys = new Set(['schemaVersion', 'manifest', 'markers', 'waypoints', 'hudBadges', 'eventCounters', 'worldEffect'])
    for (const key of Object.keys(root)) {
      if (!allowedRootKeys.has(key))
        throw new Error(`包含未允许的扩展字段：${key}`)
    }

    const rawManifest = asObject(root.manifest, 'manifest')
    const manifest = validateManifest({
      id: rawManifest.id as string,
      name: rawManifest.name as string,
      version: rawManifest.version as string,
      description: rawManifest.description as string,
      capabilities: rawManifest.capabilities as ExtensionCapability[],
      defaultEnabled: typeof rawManifest.defaultEnabled === 'boolean' ? rawManifest.defaultEnabled : true,
      author: typeof rawManifest.author === 'string' ? rawManifest.author : undefined,
      source: 'custom-json',
    })

    if (reservedIds.has(manifest.id))
      throw new Error(`扩展 ID「${manifest.id}」已被内置扩展占用，请更换唯一 ID。`)

    const caps = manifest.capabilities
    const markers: CustomMarkerSpec[] = []
    if (root.markers !== undefined) {
      hasCapability(caps, 'map:markers', 'markers')
      if (!Array.isArray(root.markers) || root.markers.length > 12)
        throw new Error('markers 必须是长度不超过 12 的数组。')
      for (const [index, item] of root.markers.entries()) {
        const obj = asObject(item, `markers[${index}]`)
        if (typeof obj.id !== 'string' || !obj.id.trim())
          throw new Error(`markers[${index}].id 必须是非空字符串。`)
        const whenTask = parseWhenTask(obj.whenTask, `markers[${index}].whenTask`)
        if (whenTask)
          hasCapability(caps, 'state:read', 'markers.whenTask')
        const shape = obj.shape === undefined ? 'diamond' : obj.shape
        if (typeof shape !== 'string' || !MARKER_SHAPES.has(shape))
          throw new Error(`markers[${index}].shape 无效：${String(shape)}`)
        markers.push(Object.freeze({
          id: obj.id.trim(),
          x: assertBoundedNumber(obj.x, 0, WORLD_WIDTH, `markers[${index}].x`),
          y: assertBoundedNumber(obj.y, 0, WORLD_HEIGHT, `markers[${index}].y`),
          color: assertColor(obj.color, `markers[${index}].color`),
          label: typeof obj.label === 'string' ? obj.label.trim().slice(0, 24) : undefined,
          shape: shape as MarkerShape,
          whenTask,
        }))
      }
    }

    const waypoints: CustomWaypointSpec[] = []
    if (root.waypoints !== undefined) {
      hasCapability(caps, 'map:markers', 'waypoints')
      if (!Array.isArray(root.waypoints) || root.waypoints.length > 6)
        throw new Error('waypoints 必须是长度不超过 6 的数组。')
      for (const [index, item] of root.waypoints.entries()) {
        const obj = asObject(item, `waypoints[${index}]`)
        if (typeof obj.id !== 'string' || !obj.id.trim())
          throw new Error(`waypoints[${index}].id 必须是非空字符串。`)
        if (!Array.isArray(obj.points) || obj.points.length < 2 || obj.points.length > 32)
          throw new Error(`waypoints[${index}].points 必须包含 2 到 32 个坐标点。`)
        const points = obj.points.map((point, pointIndex) => {
          const coords = asObject(point, `waypoints[${index}].points[${pointIndex}]`)
          return Object.freeze({
            x: assertBoundedNumber(coords.x, 0, WORLD_WIDTH, `waypoints[${index}].points[${pointIndex}].x`),
            y: assertBoundedNumber(coords.y, 0, WORLD_HEIGHT, `waypoints[${index}].points[${pointIndex}].y`),
          })
        })
        const whenTask = parseWhenTask(obj.whenTask, `waypoints[${index}].whenTask`)
        if (whenTask)
          hasCapability(caps, 'state:read', 'waypoints.whenTask')
        const style = obj.style === undefined ? 'dots' : obj.style
        if (typeof style !== 'string' || !WAYPOINT_STYLES.has(style))
          throw new Error(`waypoints[${index}].style 无效：${String(style)}`)
        waypoints.push(Object.freeze({
          id: obj.id.trim(),
          points: Object.freeze(points),
          color: assertColor(obj.color, `waypoints[${index}].color`),
          style: style as WaypointStyle,
          whenTask,
        }))
      }
    }

    const hudBadges: CustomHudBadgeSpec[] = []
    if (root.hudBadges !== undefined) {
      hasCapability(caps, 'hud:widget', 'hudBadges')
      if (!Array.isArray(root.hudBadges) || root.hudBadges.length > 4)
        throw new Error('hudBadges 必须是长度不超过 4 的数组。')
      for (const [index, item] of root.hudBadges.entries()) {
        const obj = asObject(item, `hudBadges[${index}]`)
        if (typeof obj.id !== 'string' || !obj.id.trim())
          throw new Error(`hudBadges[${index}].id 必须是非空字符串。`)
        if (typeof obj.label !== 'string' || !obj.label.trim())
          throw new Error(`hudBadges[${index}].label 必须是非空字符串。`)
        if (typeof obj.template !== 'string' || !obj.template.trim())
          throw new Error(`hudBadges[${index}].template 必须是非空字符串。`)
        const usesDynamicToken = /\{(?:x|y|task|signal)\}/.test(obj.template)
        if (usesDynamicToken)
          hasCapability(caps, 'state:read', 'hudBadges 模板变量')
        const whenTask = parseWhenTask(obj.whenTask, `hudBadges[${index}].whenTask`)
        if (whenTask)
          hasCapability(caps, 'state:read', 'hudBadges.whenTask')
        hudBadges.push(Object.freeze({
          id: obj.id.trim(),
          label: obj.label.trim().slice(0, 24),
          template: obj.template.trim().slice(0, 48),
          tone: parseTone(obj.tone),
          whenTask,
        }))
      }
    }

    const eventCounters: CustomEventCounterSpec[] = []
    if (root.eventCounters !== undefined) {
      hasCapability(caps, 'events:subscribe', 'eventCounters')
      hasCapability(caps, 'hud:widget', 'eventCounters')
      if (!Array.isArray(root.eventCounters) || root.eventCounters.length > 3)
        throw new Error('eventCounters 必须是长度不超过 3 的数组。')
      for (const [index, item] of root.eventCounters.entries()) {
        const obj = asObject(item, `eventCounters[${index}]`)
        if (typeof obj.id !== 'string' || !obj.id.trim())
          throw new Error(`eventCounters[${index}].id 必须是非空字符串。`)
        if (typeof obj.label !== 'string' || !obj.label.trim())
          throw new Error(`eventCounters[${index}].label 必须是非空字符串。`)
        if (!Array.isArray(obj.events) || obj.events.length === 0)
          throw new Error(`eventCounters[${index}].events 必须是非空事件数组。`)
        for (const eventType of obj.events) {
          if (typeof eventType !== 'string' || !EVENT_TYPES.has(eventType))
            throw new Error(`eventCounters[${index}].events 包含未知事件：${String(eventType)}`)
        }
        eventCounters.push(Object.freeze({
          id: obj.id.trim(),
          label: obj.label.trim().slice(0, 24),
          events: Object.freeze([...new Set(obj.events)] as HarborEvent['type'][]),
          tone: parseTone(obj.tone),
        }))
      }
    }

    let worldEffect: CustomWorldEffectSpec | undefined
    if (root.worldEffect !== undefined) {
      hasCapability(caps, 'world:render', 'worldEffect')
      const obj = asObject(root.worldEffect, 'worldEffect')
      if (obj.kind !== 'grid' && obj.kind !== 'ring' && obj.kind !== 'border')
        throw new Error(`worldEffect.kind 无效：${String(obj.kind)}`)
      const whenTask = parseWhenTask(obj.whenTask, 'worldEffect.whenTask')
      if (whenTask)
        hasCapability(caps, 'state:read', 'worldEffect.whenTask')
      worldEffect = Object.freeze({
        kind: obj.kind,
        color: assertColor(obj.color, 'worldEffect.color'),
        opacity: obj.opacity === undefined ? 0.35 : assertBoundedNumber(obj.opacity, 0.05, 0.85, 'worldEffect.opacity'),
        x: obj.x === undefined ? undefined : assertBoundedNumber(obj.x, 0, WORLD_WIDTH, 'worldEffect.x'),
        y: obj.y === undefined ? undefined : assertBoundedNumber(obj.y, 0, WORLD_HEIGHT, 'worldEffect.y'),
        radius: obj.radius === undefined ? undefined : assertBoundedNumber(obj.radius, 6, 120, 'worldEffect.radius'),
        whenTask,
      })
    }

    const spec: CustomExtensionSpec = Object.freeze({
      schemaVersion: 1,
      manifest,
      markers: markers.length ? Object.freeze(markers) : undefined,
      waypoints: waypoints.length ? Object.freeze(waypoints) : undefined,
      hudBadges: hudBadges.length ? Object.freeze(hudBadges) : undefined,
      eventCounters: eventCounters.length ? Object.freeze(eventCounters) : undefined,
      worldEffect,
    })

    return {
      ok: true,
      spec,
      extension: instantiateCustomExtension(spec),
    }
  }
  catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export function instantiateCustomExtension(spec: CustomExtensionSpec): HarborExtension {
  const counts = new Map<string, number>()

  function syncOutputs(ctx: Parameters<NonNullable<HarborExtension['setup']>>[0]) {
    const canRead = ctx.hasCapability('state:read')
    const state = canRead ? ctx.getState() : undefined

    if (ctx.hasCapability('map:markers')) {
      const markers: ExtensionMarker[] = (spec.markers ?? [])
        .filter(marker => !state || matchesTask(marker.whenTask, state.task))
        .map(marker => ({
          id: marker.id,
          x: marker.x,
          y: marker.y,
          color: marker.color,
          label: marker.label,
          shape: marker.shape,
        }))
      const waypoints: ExtensionWaypoint[] = (spec.waypoints ?? [])
        .filter(waypoint => !state || matchesTask(waypoint.whenTask, state.task))
        .map(waypoint => ({
          id: waypoint.id,
          points: waypoint.points,
          color: waypoint.color,
          style: waypoint.style,
        }))
      ctx.setMapOverlays({ markers, waypoints })
    }

    if (ctx.hasCapability('hud:widget')) {
      const widgets: HudWidget[] = []
      for (const badge of spec.hudBadges ?? []) {
        if (state && !matchesTask(badge.whenTask, state.task))
          continue
        widgets.push({
          kind: 'badge',
          id: badge.id,
          label: badge.label,
          value: formatTemplate(badge.template, state),
          tone: badge.tone ?? 'info',
        })
      }
      for (const counter of spec.eventCounters ?? []) {
        widgets.push({
          kind: 'badge',
          id: counter.id,
          label: counter.label,
          value: String(counts.get(counter.id) ?? 0),
          tone: counter.tone ?? 'neutral',
        })
      }
      ctx.setHudWidgets(widgets)
    }
  }

  return {
    manifest: spec.manifest,
    setup(ctx) {
      counts.clear()
      for (const counter of spec.eventCounters ?? [])
        counts.set(counter.id, 0)
      syncOutputs(ctx)

      if (ctx.hasCapability('events:subscribe')) {
        const eventTypes = new Set<HarborEvent['type']>(['player:move', 'quest:phase', 'quest:signal'])
        for (const counter of spec.eventCounters ?? []) {
          for (const type of counter.events)
            eventTypes.add(type)
        }
        for (const type of eventTypes) {
          ctx.on(type, () => {
            let changed = false
            for (const counter of spec.eventCounters ?? []) {
              if (counter.events.includes(type)) {
                counts.set(counter.id, (counts.get(counter.id) ?? 0) + 1)
                changed = true
              }
            }
            if (changed || ctx.hasCapability('state:read'))
              syncOutputs(ctx)
          })
        }
      }
    },
    onRender: spec.worldEffect
      ? ({ ctx, layer, worldSize }, extCtx) => {
          if (layer !== 'world')
            return
          const effect = spec.worldEffect!
          if (effect.whenTask && extCtx.hasCapability('state:read')) {
            if (!matchesTask(effect.whenTask, extCtx.getState().task))
              return
          }
          ctx.globalAlpha = effect.opacity ?? 0.35
          if (effect.kind === 'grid') {
            ctx.strokeStyle = effect.color
            ctx.lineWidth = 1
            for (let x = 0; x <= worldSize.width; x += 32) {
              ctx.beginPath()
              ctx.moveTo(x + 0.5, 0)
              ctx.lineTo(x + 0.5, worldSize.height)
              ctx.stroke()
            }
            for (let y = 0; y <= worldSize.height; y += 32) {
              ctx.beginPath()
              ctx.moveTo(0, y + 0.5)
              ctx.lineTo(worldSize.width, y + 0.5)
              ctx.stroke()
            }
          }
          else if (effect.kind === 'border') {
            ctx.strokeStyle = effect.color
            ctx.lineWidth = 4
            ctx.strokeRect(4, 4, worldSize.width - 8, worldSize.height - 8)
          }
          else {
            const cx = effect.x ?? 192
            const cy = effect.y ?? 160
            const radius = effect.radius ?? 26
            ctx.strokeStyle = effect.color
            ctx.lineWidth = 1.5
            ctx.beginPath()
            ctx.arc(cx, cy, radius, 0, Math.PI * 2)
            ctx.stroke()
          }
        }
      : undefined,
    dispose() {
      counts.clear()
    },
  }
}

export const SAMPLE_CUSTOM_EXTENSION_JSON = JSON.stringify({
  schemaVersion: 1,
  manifest: {
    id: 'pier-beacon',
    name: '栈桥信标',
    version: '1.0.0',
    description: '在邮船靠岸处标记信标与航线提示，并统计点击地图次数。',
    author: '港口旅人',
    capabilities: ['map:markers', 'hud:widget', 'state:read', 'events:subscribe'],
    defaultEnabled: true,
  },
  markers: [
    { id: 'wharf', x: 219, y: 218, color: '#6addfb', label: '邮船靠岸点', shape: 'beacon' },
  ],
  waypoints: [
    {
      id: 'pier-line',
      points: [{ x: 192, y: 160 }, { x: 152, y: 192 }, { x: 152, y: 216 }],
      color: '#6addfb',
      style: 'dots',
    },
  ],
  hudBadges: [
    { id: 'phase', label: '阶段', template: '{task} ({x},{y})', tone: 'info' },
  ],
  eventCounters: [
    { id: 'taps', label: '点地', events: ['map:tap'], tone: 'warm' },
  ],
}, null, 2)
