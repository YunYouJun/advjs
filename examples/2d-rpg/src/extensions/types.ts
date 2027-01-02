import type { Destination, Point, Signal } from '../map'

export type HarborTask = 'talk' | 'signal' | 'done'

export const EXTENSION_CAPABILITIES = [
  'world:render',
  'hud:widget',
  'map:markers',
  'state:read',
  'events:subscribe',
] as const

export type ExtensionCapability = (typeof EXTENSION_CAPABILITIES)[number]

export interface CapabilityDescriptor {
  readonly id: ExtensionCapability
  readonly label: string
  readonly description: string
}

export const CAPABILITY_INFO: Readonly<Record<ExtensionCapability, CapabilityDescriptor>> = {
  'world:render': {
    id: 'world:render',
    label: '世界渲染',
    description: '在像素画布的世界层或前景层叠加绘制图形，不修改底层场景数据。',
  },
  'hud:widget': {
    id: 'hud:widget',
    label: 'HUD 组件',
    description: '在游戏画面边缘展示只读徽章、航向罗盘、任务清单或小地图。',
  },
  'map:markers': {
    id: 'map:markers',
    label: '地图标记',
    description: '在地图坐标上添加路径点与标记，不会改变可行走区域或碰撞。',
  },
  'state:read': {
    id: 'state:read',
    label: '只读状态',
    description: '读取冻结的玩家位置、朝向、任务阶段与地标坐标，不能修改剧情或存档。',
  },
  'events:subscribe': {
    id: 'events:subscribe',
    label: '事件订阅',
    description: '接收移动、互动、阶段切换和对话框开闭等只读游戏事件。',
  },
}

export type ExtensionSource = 'builtin' | 'custom-json'

export interface ExtensionManifest {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly description: string
  readonly capabilities: readonly ExtensionCapability[]
  readonly defaultEnabled: boolean
  readonly author?: string
  readonly source?: ExtensionSource
}

export interface WorldSize {
  readonly width: number
  readonly height: number
}

export interface ReadonlyHarborState {
  readonly position: Readonly<Point>
  readonly facing: -1 | 1
  readonly moving: boolean
  readonly task: HarborTask
  readonly signal: Signal | null
  readonly activeDestinations: readonly Destination[]
  readonly places: Readonly<Record<Destination, Readonly<Point>>>
  readonly approach: Readonly<Record<Destination, Readonly<Point>>>
  readonly worldSize: WorldSize
  readonly reducedMotion: boolean
  readonly dialogOpen: boolean
  readonly mailOpen: boolean
  readonly time: number
}

export type HarborEvent
  = | { readonly type: 'player:move', readonly from: Readonly<Point>, readonly to: Readonly<Point> }
    | { readonly type: 'player:interact', readonly target: Destination, readonly position: Readonly<Point> }
    | { readonly type: 'quest:phase', readonly from: HarborTask, readonly to: HarborTask }
    | { readonly type: 'quest:signal', readonly signal: Signal, readonly position: Readonly<Point> }
    | { readonly type: 'dialog:open', readonly target: 'story' | 'mail' | 'menu' | 'extensions' }
    | { readonly type: 'dialog:close', readonly target: 'story' | 'mail' | 'menu' | 'extensions' }
    | { readonly type: 'map:tap', readonly point: Readonly<Point>, readonly blocked: boolean }
    | { readonly type: 'extension:toggle', readonly id: string, readonly enabled: boolean }

export type HarborEventOf<T extends HarborEvent['type']> = Extract<HarborEvent, { readonly type: T }>

export type MarkerShape = 'diamond' | 'dot' | 'beacon'

export interface ExtensionMarker {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly color: string
  readonly label?: string
  readonly shape?: MarkerShape
}

export type WaypointStyle = 'dots' | 'line' | 'lantern'

export interface ExtensionWaypoint {
  readonly id: string
  readonly points: readonly Readonly<Point>[]
  readonly color: string
  readonly style?: WaypointStyle
}

export interface ExtensionMapOverlays {
  readonly markers?: readonly ExtensionMarker[]
  readonly waypoints?: readonly ExtensionWaypoint[]
}

export interface ResolvedMapOverlays {
  readonly markers: readonly (ExtensionMarker & { readonly extensionId: string })[]
  readonly waypoints: readonly (ExtensionWaypoint & { readonly extensionId: string })[]
}

export type HudTone = 'neutral' | 'warm' | 'info' | 'success'

export interface HudBadgeWidget {
  readonly kind: 'badge'
  readonly id: string
  readonly label: string
  readonly value: string
  readonly tone?: HudTone
  readonly ariaLabel?: string
}

export interface HudCompassWidget {
  readonly kind: 'compass'
  readonly id: string
  readonly label: string
  readonly heading: string
  readonly targetLabel?: string
  readonly distance?: number
  readonly angleDeg?: number
}

export interface HudListItem {
  readonly label: string
  readonly value?: string
  readonly done?: boolean
}

export interface HudListWidget {
  readonly kind: 'list'
  readonly id: string
  readonly title: string
  readonly items: readonly HudListItem[]
}

export interface MinimapLandmark {
  readonly x: number
  readonly y: number
  readonly color: string
  readonly label: string
  readonly active?: boolean
}

export interface HudMinimapWidget {
  readonly kind: 'minimap'
  readonly id: string
  readonly title: string
  readonly width: number
  readonly height: number
  readonly player: Readonly<Point>
  readonly landmarks: readonly MinimapLandmark[]
  readonly waypoints?: readonly Readonly<Point>[]
}

export type HudWidget = HudBadgeWidget | HudCompassWidget | HudListWidget | HudMinimapWidget

export interface OwnedHudWidget {
  readonly extensionId: string
  readonly widget: HudWidget
}

export type RenderLayer = 'world' | 'overlay'

export interface RenderContext {
  readonly ctx: CanvasRenderingContext2D
  readonly layer: RenderLayer
  readonly time: number
  readonly worldSize: WorldSize
}

export interface ExtensionLogger {
  info: (message: string) => void
  warn: (message: string) => void
  error: (message: string, error?: unknown) => void
}

export interface ExtensionContext {
  readonly manifest: ExtensionManifest
  readonly log: ExtensionLogger
  readonly hasCapability: (capability: ExtensionCapability) => boolean
  readonly getState: () => ReadonlyHarborState
  readonly queryRoute: (from: Point, to: Point) => Point[]
  readonly isNear: (point: Point, place: Destination) => boolean
  readonly isWalkable: (point: Point) => boolean
  readonly on: <T extends HarborEvent['type']>(
    type: T,
    handler: (event: HarborEventOf<T>) => void,
  ) => () => void
  readonly setHudWidgets: (widgets: readonly HudWidget[]) => void
  readonly setMapOverlays: (overlays: ExtensionMapOverlays) => void
}

export interface HarborExtension {
  readonly manifest: ExtensionManifest
  readonly setup?: (ctx: ExtensionContext) => void | (() => void)
  readonly onUpdate?: (dt: number, ctx: ExtensionContext) => void
  readonly onRender?: (render: RenderContext, ctx: ExtensionContext) => void
  readonly onEvent?: (event: HarborEvent, ctx: ExtensionContext) => void
  readonly dispose?: () => void
}

export type ExtensionPhase = 'validate' | 'setup' | 'update' | 'render' | 'event' | 'dispose'

export type ExtensionStatus = 'enabled' | 'disabled' | 'error'

export interface ExtensionErrorRecord {
  readonly phase: ExtensionPhase
  readonly message: string
  readonly timestamp: number
}

export interface ExtensionRecord {
  readonly manifest: ExtensionManifest
  readonly source: ExtensionSource
  readonly enabled: boolean
  readonly status: ExtensionStatus
  readonly removable: boolean
  readonly error?: ExtensionErrorRecord
}

export class HarborPermissionError extends Error {
  readonly extensionId: string
  readonly capability: ExtensionCapability

  constructor(extensionId: string, capability: ExtensionCapability) {
    super(`Extension "${extensionId}" lacks required capability "${capability}"`)
    this.name = 'HarborPermissionError'
    this.extensionId = extensionId
    this.capability = capability
  }
}

export interface CustomMarkerSpec {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly color: string
  readonly label?: string
  readonly shape?: MarkerShape
  readonly whenTask?: readonly HarborTask[]
}

export interface CustomWaypointSpec {
  readonly id: string
  readonly points: readonly Point[]
  readonly color: string
  readonly style?: WaypointStyle
  readonly whenTask?: readonly HarborTask[]
}

export interface CustomHudBadgeSpec {
  readonly id: string
  readonly label: string
  readonly template: string
  readonly tone?: HudTone
  readonly whenTask?: readonly HarborTask[]
}

export interface CustomEventCounterSpec {
  readonly id: string
  readonly label: string
  readonly events: readonly HarborEvent['type'][]
  readonly tone?: HudTone
}

export interface CustomWorldEffectSpec {
  readonly kind: 'grid' | 'ring' | 'border'
  readonly color: string
  readonly opacity?: number
  readonly x?: number
  readonly y?: number
  readonly radius?: number
  readonly whenTask?: readonly HarborTask[]
}

export interface CustomExtensionSpec {
  readonly schemaVersion: 1
  readonly manifest: ExtensionManifest
  readonly markers?: readonly CustomMarkerSpec[]
  readonly waypoints?: readonly CustomWaypointSpec[]
  readonly hudBadges?: readonly CustomHudBadgeSpec[]
  readonly eventCounters?: readonly CustomEventCounterSpec[]
  readonly worldEffect?: CustomWorldEffectSpec
}

export interface HarborStateProvider {
  getState: () => ReadonlyHarborState
}
