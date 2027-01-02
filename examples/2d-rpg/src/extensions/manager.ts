import type { Destination, Point } from '../map'
import type {
  ExtensionCapability,
  ExtensionContext,
  ExtensionErrorRecord,
  ExtensionManifest,
  ExtensionMapOverlays,
  ExtensionMarker,
  ExtensionPhase,
  ExtensionRecord,
  ExtensionSource,
  ExtensionWaypoint,
  HarborEvent,
  HarborEventOf,
  HarborExtension,
  HarborStateProvider,
  HudWidget,
  OwnedHudWidget,
  ReadonlyHarborState,
  RenderLayer,
  ResolvedMapOverlays,
} from './types'
import { near, route, tile } from '../map'
import { EXTENSION_CAPABILITIES, HarborPermissionError } from './types'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Z.-]+)?$/i
const COLOR_PATTERN = /^#[0-9a-f]{3,8}$/i
const KNOWN_CAPABILITIES = new Set<string>(EXTENSION_CAPABILITIES)
const MAX_WIDGETS_PER_EXTENSION = 6
const MAX_MARKERS_PER_EXTENSION = 12
const MAX_WAYPOINTS_PER_EXTENSION = 6
const MAX_WAYPOINT_POINTS = 64
const MAX_TEXT_LENGTH = 80
const MAX_DT_SECONDS = 0.1

export const WORLD_WIDTH = 480
export const WORLD_HEIGHT = 270

function truncate(text: string, max = MAX_TEXT_LENGTH) {
  const clean = text.trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function safeColor(value: string, fallback = '#ffcf7a') {
  return COLOR_PATTERN.test(value) ? value : fallback
}

function freezeState(raw: ReadonlyHarborState): ReadonlyHarborState {
  return Object.freeze({
    position: Object.freeze({ x: raw.position.x, y: raw.position.y }),
    facing: raw.facing,
    moving: raw.moving,
    task: raw.task,
    signal: raw.signal,
    activeDestinations: Object.freeze([...raw.activeDestinations]),
    places: Object.freeze({
      keeper: Object.freeze({ ...raw.places.keeper }),
      lamp: Object.freeze({ ...raw.places.lamp }),
      bell: Object.freeze({ ...raw.places.bell }),
    }),
    approach: Object.freeze({
      keeper: Object.freeze({ ...raw.approach.keeper }),
      lamp: Object.freeze({ ...raw.approach.lamp }),
      bell: Object.freeze({ ...raw.approach.bell }),
    }),
    worldSize: Object.freeze({ ...raw.worldSize }),
    reducedMotion: raw.reducedMotion,
    dialogOpen: raw.dialogOpen,
    mailOpen: raw.mailOpen,
    time: raw.time,
  })
}

function freezeEvent(event: HarborEvent): HarborEvent {
  switch (event.type) {
    case 'player:move':
      return Object.freeze({
        type: event.type,
        from: Object.freeze({ x: event.from.x, y: event.from.y }),
        to: Object.freeze({ x: event.to.x, y: event.to.y }),
      })
    case 'player:interact':
    case 'quest:signal':
      return Object.freeze({
        ...event,
        position: Object.freeze({ x: event.position.x, y: event.position.y }),
      })
    case 'map:tap':
      return Object.freeze({
        type: event.type,
        point: Object.freeze({ x: event.point.x, y: event.point.y }),
        blocked: event.blocked,
      })
    default:
      return Object.freeze({ ...event })
  }
}

function sanitizeWidgets(widgets: readonly HudWidget[]): readonly HudWidget[] {
  const result: HudWidget[] = []
  for (const widget of widgets.slice(0, MAX_WIDGETS_PER_EXTENSION)) {
    if (!widget || typeof widget !== 'object' || typeof widget.id !== 'string' || !widget.id.trim())
      continue
    if (widget.kind === 'badge') {
      result.push(Object.freeze({
        kind: 'badge',
        id: truncate(widget.id, 32),
        label: truncate(String(widget.label ?? ''), 24),
        value: truncate(String(widget.value ?? ''), 48),
        tone: widget.tone ?? 'neutral',
        ariaLabel: widget.ariaLabel ? truncate(widget.ariaLabel, 96) : undefined,
      }))
    }
    else if (widget.kind === 'compass') {
      result.push(Object.freeze({
        kind: 'compass',
        id: truncate(widget.id, 32),
        label: truncate(String(widget.label ?? ''), 24),
        heading: truncate(String(widget.heading ?? ''), 12),
        targetLabel: widget.targetLabel ? truncate(widget.targetLabel, 24) : undefined,
        distance: typeof widget.distance === 'number' && Number.isFinite(widget.distance)
          ? Math.max(0, Math.round(widget.distance))
          : undefined,
        angleDeg: typeof widget.angleDeg === 'number' && Number.isFinite(widget.angleDeg)
          ? widget.angleDeg
          : undefined,
      }))
    }
    else if (widget.kind === 'list') {
      const items = Array.isArray(widget.items)
        ? widget.items.slice(0, 6).map(item => Object.freeze({
            label: truncate(String(item.label ?? ''), 44),
            value: item.value !== undefined ? truncate(String(item.value), 20) : undefined,
            done: Boolean(item.done),
          }))
        : []
      result.push(Object.freeze({
        kind: 'list',
        id: truncate(widget.id, 32),
        title: truncate(String(widget.title ?? ''), 24),
        items: Object.freeze(items),
      }))
    }
    else if (widget.kind === 'minimap') {
      const landmarks = Array.isArray(widget.landmarks)
        ? widget.landmarks.slice(0, 8).map(landmark => Object.freeze({
            x: Math.max(0, Math.min(WORLD_WIDTH, Number(landmark.x) || 0)),
            y: Math.max(0, Math.min(WORLD_HEIGHT, Number(landmark.y) || 0)),
            color: safeColor(String(landmark.color ?? '#ffcf7a')),
            label: truncate(String(landmark.label ?? ''), 20),
            active: Boolean(landmark.active),
          }))
        : []
      const waypoints = Array.isArray(widget.waypoints)
        ? widget.waypoints.slice(0, MAX_WAYPOINT_POINTS).map(point => Object.freeze({
            x: Math.max(0, Math.min(WORLD_WIDTH, Number(point.x) || 0)),
            y: Math.max(0, Math.min(WORLD_HEIGHT, Number(point.y) || 0)),
          }))
        : undefined
      result.push(Object.freeze({
        kind: 'minimap',
        id: truncate(widget.id, 32),
        title: truncate(String(widget.title ?? ''), 24),
        width: Math.max(64, Math.min(180, Math.round(Number(widget.width) || 120))),
        height: Math.max(40, Math.min(110, Math.round(Number(widget.height) || 68))),
        player: Object.freeze({
          x: Math.max(0, Math.min(WORLD_WIDTH, Number(widget.player?.x) || 0)),
          y: Math.max(0, Math.min(WORLD_HEIGHT, Number(widget.player?.y) || 0)),
        }),
        landmarks: Object.freeze(landmarks),
        waypoints: waypoints ? Object.freeze(waypoints) : undefined,
      }))
    }
  }
  return Object.freeze(result)
}

function sanitizeOverlays(overlays: ExtensionMapOverlays): { markers: readonly ExtensionMarker[], waypoints: readonly ExtensionWaypoint[] } {
  const markers: ExtensionMarker[] = []
  for (const marker of (overlays.markers ?? []).slice(0, MAX_MARKERS_PER_EXTENSION)) {
    if (!marker || typeof marker.id !== 'string' || !Number.isFinite(marker.x) || !Number.isFinite(marker.y))
      continue
    markers.push(Object.freeze({
      id: truncate(marker.id, 32),
      x: Math.max(0, Math.min(WORLD_WIDTH, marker.x)),
      y: Math.max(0, Math.min(WORLD_HEIGHT, marker.y)),
      color: safeColor(marker.color),
      label: marker.label ? truncate(marker.label, 24) : undefined,
      shape: marker.shape === 'dot' || marker.shape === 'beacon' ? marker.shape : 'diamond',
    }))
  }

  const waypoints: ExtensionWaypoint[] = []
  for (const waypoint of (overlays.waypoints ?? []).slice(0, MAX_WAYPOINTS_PER_EXTENSION)) {
    if (!waypoint || typeof waypoint.id !== 'string' || !Array.isArray(waypoint.points))
      continue
    const points = waypoint.points
      .slice(0, MAX_WAYPOINT_POINTS)
      .filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))
      .map(point => Object.freeze({
        x: Math.max(0, Math.min(WORLD_WIDTH, point.x)),
        y: Math.max(0, Math.min(WORLD_HEIGHT, point.y)),
      }))
    if (points.length === 0)
      continue
    waypoints.push(Object.freeze({
      id: truncate(waypoint.id, 32),
      points: Object.freeze(points),
      color: safeColor(waypoint.color),
      style: waypoint.style === 'line' || waypoint.style === 'lantern' ? waypoint.style : 'dots',
    }))
  }

  return {
    markers: Object.freeze(markers),
    waypoints: Object.freeze(waypoints),
  }
}

export function validateManifest(manifest: ExtensionManifest): ExtensionManifest {
  if (!manifest || typeof manifest !== 'object')
    throw new Error('扩展清单必须是对象。')
  if (typeof manifest.id !== 'string' || !ID_PATTERN.test(manifest.id))
    throw new Error(`扩展 ID 无效（需小写字母、数字和连字符，1-48 位）：${String(manifest.id)}`)
  if (typeof manifest.name !== 'string' || !manifest.name.trim())
    throw new Error(`扩展「${manifest.id}」缺少名称。`)
  if (typeof manifest.version !== 'string' || !VERSION_PATTERN.test(manifest.version))
    throw new Error(`扩展「${manifest.id}」版本号格式无效（需如 1.0.0）：${String(manifest.version)}`)
  if (typeof manifest.description !== 'string' || !manifest.description.trim())
    throw new Error(`扩展「${manifest.id}」缺少描述。`)
  if (!Array.isArray(manifest.capabilities))
    throw new Error(`扩展「${manifest.id}」的权限列表必须是数组。`)

  const deduped: ExtensionCapability[] = []
  for (const capability of manifest.capabilities) {
    if (!KNOWN_CAPABILITIES.has(capability))
      throw new Error(`扩展「${manifest.id}」声明了未知权限：${String(capability)}`)
    if (!deduped.includes(capability))
      deduped.push(capability)
  }

  if (typeof manifest.defaultEnabled !== 'boolean')
    throw new Error(`扩展「${manifest.id}」缺少布尔型 defaultEnabled。`)

  return Object.freeze({
    id: manifest.id,
    name: truncate(manifest.name, 32),
    version: manifest.version,
    description: truncate(manifest.description, 160),
    capabilities: Object.freeze(deduped),
    defaultEnabled: manifest.defaultEnabled,
    author: manifest.author ? truncate(manifest.author, 32) : undefined,
    source: manifest.source === 'custom-json' ? 'custom-json' : 'builtin',
  })
}

interface InternalEntry {
  extension: HarborExtension
  manifest: ExtensionManifest
  source: ExtensionSource
  removable: boolean
  enabled: boolean
  generation: number
  error?: ExtensionErrorRecord
  context?: ExtensionContext
  setupCleanup?: () => void
  listeners: Map<HarborEvent['type'], Set<(event: HarborEvent) => void>>
  widgets: readonly HudWidget[]
  overlays: { markers: readonly ExtensionMarker[], waypoints: readonly ExtensionWaypoint[] }
}

export interface RegisterOptions {
  source?: ExtensionSource
  removable?: boolean
  initialEnabled?: boolean
}

export interface ExtensionManagerOptions {
  stateProvider: HarborStateProvider
  initialPreferences?: Readonly<Record<string, boolean>>
  onPreferenceChange?: (id: string, enabled: boolean) => void
  onChange?: () => void
  onVisualChange?: () => void
  onLog?: (id: string, level: 'info' | 'warn' | 'error', message: string, error?: unknown) => void
}

function toErrorMessage(error: unknown) {
  if (error instanceof Error)
    return error.message || error.name
  return String(error)
}

export function createExtensionManager(options: ExtensionManagerOptions) {
  const entries = new Map<string, InternalEntry>()
  const subscribers = new Set<() => void>()
  let lastOverlaysCache: ResolvedMapOverlays = Object.freeze({ markers: Object.freeze([]), waypoints: Object.freeze([]) })
  let lastHudCache: readonly OwnedHudWidget[] = Object.freeze([])
  let hudDirty = true
  let overlaysDirty = true

  function notifyChange(visual = false) {
    if (visual)
      options.onVisualChange?.()
    options.onChange?.()
    for (const listener of subscribers) {
      try {
        listener()
      }
      catch (error) {
        console.error('Extension manager subscriber failed', error)
      }
    }
  }

  function assertCapability(entry: InternalEntry, capability: ExtensionCapability) {
    if (!entry.manifest.capabilities.includes(capability))
      throw new HarborPermissionError(entry.manifest.id, capability)
  }

  function clearOwnedOutputs(entry: InternalEntry) {
    if (entry.widgets.length > 0) {
      entry.widgets = Object.freeze([])
      hudDirty = true
    }
    if (entry.overlays.markers.length > 0 || entry.overlays.waypoints.length > 0) {
      entry.overlays = { markers: Object.freeze([]), waypoints: Object.freeze([]) }
      overlaysDirty = true
    }
  }

  function teardownEntry(entry: InternalEntry, recordErrorOnThrow: boolean) {
    entry.listeners.clear()
    clearOwnedOutputs(entry)
    const cleanup = entry.setupCleanup
    entry.setupCleanup = undefined
    entry.context = undefined

    if (cleanup) {
      try {
        cleanup()
      }
      catch (error) {
        console.error(`Failed cleaning up harbor extension: ${entry.manifest.id}`, error)
        if (recordErrorOnThrow) {
          entry.error = {
            phase: 'dispose',
            message: toErrorMessage(error),
            timestamp: Date.now(),
          }
        }
      }
    }

    if (entry.extension.dispose) {
      try {
        entry.extension.dispose()
      }
      catch (error) {
        console.error(`Failed disposing harbor extension: ${entry.manifest.id}`, error)
        if (recordErrorOnThrow) {
          entry.error = {
            phase: 'dispose',
            message: toErrorMessage(error),
            timestamp: Date.now(),
          }
        }
      }
    }
  }

  function failExtension(entry: InternalEntry, phase: ExtensionPhase, error: unknown) {
    entry.enabled = false
    entry.error = {
      phase,
      message: toErrorMessage(error),
      timestamp: Date.now(),
    }
    teardownEntry(entry, false)
    options.onPreferenceChange?.(entry.manifest.id, false)
    console.error(`Disabled harbor extension "${entry.manifest.id}" during ${phase}:`, error)
    notifyChange(true)
  }

  function createContext(entry: InternalEntry, token: number): ExtensionContext {
    const id = entry.manifest.id
    const capabilitySet = new Set(entry.manifest.capabilities)
    const isActive = () => entry.enabled && entry.generation === token

    const context: ExtensionContext = Object.freeze({
      manifest: entry.manifest,
      log: Object.freeze({
        info: (message: string) => options.onLog?.(id, 'info', message),
        warn: (message: string) => {
          options.onLog?.(id, 'warn', message)
          console.warn(`[ext:${id}] ${message}`)
        },
        error: (message: string, error?: unknown) => {
          options.onLog?.(id, 'error', message, error)
          console.error(`[ext:${id}] ${message}`, error)
        },
      }),
      hasCapability: (capability: ExtensionCapability) => capabilitySet.has(capability),
      getState() {
        assertCapability(entry, 'state:read')
        return freezeState(options.stateProvider.getState())
      },
      queryRoute(from: Point, to: Point) {
        assertCapability(entry, 'state:read')
        return route(from, to).map(point => ({ x: point.x, y: point.y }))
      },
      isNear(point: Point, place: Destination) {
        assertCapability(entry, 'state:read')
        return near(point, place)
      },
      isWalkable(point: Point) {
        assertCapability(entry, 'state:read')
        return Boolean(tile(point))
      },
      on<T extends HarborEvent['type']>(type: T, handler: (event: HarborEventOf<T>) => void) {
        assertCapability(entry, 'events:subscribe')
        let set = entry.listeners.get(type)
        if (!set) {
          set = new Set()
          entry.listeners.set(type, set)
        }
        const wrapped = handler as (event: HarborEvent) => void
        set.add(wrapped)
        return () => {
          set?.delete(wrapped)
        }
      },
      setHudWidgets(widgets: readonly HudWidget[]) {
        assertCapability(entry, 'hud:widget')
        if (!isActive())
          return
        entry.widgets = sanitizeWidgets(widgets)
        hudDirty = true
        notifyChange(false)
      },
      setMapOverlays(overlays: ExtensionMapOverlays) {
        assertCapability(entry, 'map:markers')
        if (!isActive())
          return
        entry.overlays = sanitizeOverlays(overlays)
        overlaysDirty = true
        notifyChange(true)
      },
    })
    return context
  }

  function enableEntry(entry: InternalEntry, emitEvent: boolean): boolean {
    if (entry.enabled)
      return true
    entry.error = undefined
    entry.enabled = true
    const token = ++entry.generation
    const context = createContext(entry, token)
    entry.context = context

    if (entry.extension.setup) {
      try {
        const cleanup = entry.extension.setup(context)
        if (typeof cleanup === 'function')
          entry.setupCleanup = cleanup
      }
      catch (error) {
        failExtension(entry, 'setup', error)
        return false
      }
    }

    notifyChange(true)
    if (emitEvent)
      emit({ type: 'extension:toggle', id: entry.manifest.id, enabled: true })
    return true
  }

  function disableEntry(entry: InternalEntry, emitEvent: boolean) {
    if (!entry.enabled)
      return
    entry.enabled = false
    teardownEntry(entry, true)
    notifyChange(true)
    if (emitEvent)
      emit({ type: 'extension:toggle', id: entry.manifest.id, enabled: false })
  }

  function register(extension: HarborExtension, registerOptions: RegisterOptions = {}): ExtensionRecord {
    const manifest = validateManifest(extension.manifest)
    if (entries.has(manifest.id))
      throw new Error(`Duplicate harbor extension: ${manifest.id}`)
    if (extension.onRender && !manifest.capabilities.includes('world:render'))
      throw new HarborPermissionError(manifest.id, 'world:render')
    if (extension.onEvent && !manifest.capabilities.includes('events:subscribe'))
      throw new HarborPermissionError(manifest.id, 'events:subscribe')

    const source = registerOptions.source ?? manifest.source ?? 'builtin'
    const entry: InternalEntry = {
      extension,
      manifest: Object.freeze({ ...manifest, source }),
      source,
      removable: registerOptions.removable ?? source !== 'builtin',
      enabled: false,
      generation: 0,
      listeners: new Map(),
      widgets: Object.freeze([]),
      overlays: { markers: Object.freeze([]), waypoints: Object.freeze([]) },
    }
    entries.set(manifest.id, entry)

    const preferred = registerOptions.initialEnabled
      ?? options.initialPreferences?.[manifest.id]
      ?? manifest.defaultEnabled

    if (preferred)
      enableEntry(entry, false)
    else
      notifyChange(false)

    return toRecord(entry)
  }

  function unregister(id: string): boolean {
    const entry = entries.get(id)
    if (!entry)
      throw new Error(`Unknown harbor extension: ${id}`)
    if (!entry.removable)
      throw new Error(`Built-in extension "${id}" cannot be removed`)
    if (entry.enabled)
      disableEntry(entry, true)
    entries.delete(id)
    hudDirty = true
    overlaysDirty = true
    notifyChange(true)
    return true
  }

  function toRecord(entry: InternalEntry): ExtensionRecord {
    return Object.freeze({
      manifest: entry.manifest,
      source: entry.source,
      enabled: entry.enabled,
      status: entry.error ? 'error' : entry.enabled ? 'enabled' : 'disabled',
      removable: entry.removable,
      error: entry.error ? Object.freeze({ ...entry.error }) : undefined,
    })
  }

  function setEnabled(id: string, value: boolean): boolean {
    const entry = entries.get(id)
    if (!entry)
      throw new Error(`Unknown harbor extension: ${id}`)
    const ok = value ? enableEntry(entry, true) : (disableEntry(entry, true), true)
    options.onPreferenceChange?.(id, value ? ok : false)
    return ok
  }

  function retry(id: string): boolean {
    const entry = entries.get(id)
    if (!entry)
      throw new Error(`Unknown harbor extension: ${id}`)
    if (entry.enabled)
      return true
    entry.error = undefined
    const ok = enableEntry(entry, true)
    options.onPreferenceChange?.(id, ok)
    return ok
  }

  function disableAll() {
    for (const entry of entries.values()) {
      if (entry.enabled) {
        disableEntry(entry, true)
        options.onPreferenceChange?.(entry.manifest.id, false)
      }
    }
  }

  function isEnabled(id: string): boolean {
    return entries.get(id)?.enabled ?? false
  }

  function getRecord(id: string): ExtensionRecord | undefined {
    const entry = entries.get(id)
    return entry ? toRecord(entry) : undefined
  }

  function getRecords(): readonly ExtensionRecord[] {
    return Array.from(entries.values(), toRecord)
  }

  function update(dt: number) {
    const clamped = Math.max(0, Math.min(MAX_DT_SECONDS, Number.isFinite(dt) ? dt : 0))
    for (const entry of entries.values()) {
      if (!entry.enabled || !entry.context || !entry.extension.onUpdate)
        continue
      try {
        entry.extension.onUpdate(clamped, entry.context)
      }
      catch (error) {
        failExtension(entry, 'update', error)
      }
    }
  }

  function render(ctx: CanvasRenderingContext2D, layer: RenderLayer, time: number) {
    const renderContext = Object.freeze({
      ctx,
      layer,
      time: Number.isFinite(time) ? time : 0,
      worldSize: Object.freeze({ width: WORLD_WIDTH, height: WORLD_HEIGHT }),
    })
    for (const entry of entries.values()) {
      if (!entry.enabled || !entry.context || !entry.extension.onRender)
        continue
      if (!entry.manifest.capabilities.includes('world:render'))
        continue
      ctx.save()
      try {
        entry.extension.onRender(renderContext, entry.context)
      }
      catch (error) {
        failExtension(entry, 'render', error)
      }
      finally {
        ctx.restore()
      }
    }
  }

  function emit(rawEvent: HarborEvent) {
    const event = freezeEvent(rawEvent)
    for (const entry of entries.values()) {
      if (!entry.enabled || !entry.context)
        continue
      if (!entry.manifest.capabilities.includes('events:subscribe'))
        continue
      const context = entry.context
      try {
        entry.extension.onEvent?.(event, context)
        const listeners = entry.listeners.get(event.type)
        if (listeners) {
          for (const listener of Array.from(listeners)) {
            if (!entry.enabled)
              break
            listener(event)
          }
        }
      }
      catch (error) {
        failExtension(entry, 'event', error)
      }
    }
  }

  function getHudWidgets(): readonly OwnedHudWidget[] {
    if (!hudDirty)
      return lastHudCache
    const items: OwnedHudWidget[] = []
    for (const entry of entries.values()) {
      if (!entry.enabled)
        continue
      for (const widget of entry.widgets)
        items.push(Object.freeze({ extensionId: entry.manifest.id, widget }))
    }
    lastHudCache = Object.freeze(items)
    hudDirty = false
    return lastHudCache
  }

  function getMapOverlays(): ResolvedMapOverlays {
    if (!overlaysDirty)
      return lastOverlaysCache
    const markers: (ExtensionMarker & { readonly extensionId: string })[] = []
    const waypoints: (ExtensionWaypoint & { readonly extensionId: string })[] = []
    for (const entry of entries.values()) {
      if (!entry.enabled)
        continue
      for (const marker of entry.overlays.markers)
        markers.push(Object.freeze({ ...marker, extensionId: entry.manifest.id }))
      for (const waypoint of entry.overlays.waypoints)
        waypoints.push(Object.freeze({ ...waypoint, extensionId: entry.manifest.id }))
    }
    lastOverlaysCache = Object.freeze({
      markers: Object.freeze(markers),
      waypoints: Object.freeze(waypoints),
    })
    overlaysDirty = false
    return lastOverlaysCache
  }

  function subscribe(listener: () => void) {
    subscribers.add(listener)
    return () => {
      subscribers.delete(listener)
    }
  }

  function disposeAll() {
    for (const entry of entries.values()) {
      if (entry.enabled) {
        entry.enabled = false
        teardownEntry(entry, false)
      }
    }
    subscribers.clear()
  }

  return {
    register,
    unregister,
    setEnabled,
    retry,
    disableAll,
    isEnabled,
    getRecord,
    getRecords,
    update,
    render,
    emit,
    getHudWidgets,
    getMapOverlays,
    subscribe,
    disposeAll,
  }
}

export type HarborExtensionManager = ReturnType<typeof createExtensionManager>
