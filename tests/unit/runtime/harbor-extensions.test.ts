import type { HarborExtension, ReadonlyHarborState } from '../../../examples/2d-rpg/src/extensions'
import { describe, expect, it, vi } from 'vitest'
import {
  createBuiltinExtensions,
  createExtensionManager,
  GUIDE_LIGHTS_ID,
  guideLights,
  HARBOR_COMPASS_ID,
  harborCompass,
  HarborPermissionError,
  parseCustomExtensionJson,
  QUEST_TRACKER_ID,
  questTracker,
  readExtensionPrefs,
  SAMPLE_CUSTOM_EXTENSION_JSON,
  validateCustomExtensionFile,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  writeExtensionPrefs,
} from '../../../examples/2d-rpg/src/extensions'
import { approach, places, spawn, tile } from '../../../examples/2d-rpg/src/map'
import { fresh, saveKey } from '../../../examples/2d-rpg/src/save'

function createMockCanvas() {
  const pixels: { x: number, y: number, color: string }[] = []
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    fillRect(x: number, y: number, width: number, height: number) {
      if (width === 3 && height === 1)
        pixels.push({ x: x + 1, y, color: String(this.fillStyle) })
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, pixels }
}

function createStateBox(overrides: Partial<ReadonlyHarborState> = {}) {
  const state: {
    position: { x: number, y: number }
    facing: -1 | 1
    moving: boolean
    task: 'talk' | 'signal' | 'done'
    signal: 'lamp' | 'bell' | null
    activeDestinations: ('keeper' | 'lamp' | 'bell')[]
    reducedMotion: boolean
    dialogOpen: boolean
    mailOpen: boolean
    time: number
  } = {
    position: { ...spawn },
    facing: -1,
    moving: false,
    task: 'signal',
    signal: null,
    activeDestinations: ['lamp', 'bell'],
    reducedMotion: true,
    dialogOpen: false,
    mailOpen: false,
    time: 0,
    ...overrides,
  }
  return {
    state,
    provider: {
      getState: (): ReadonlyHarborState => ({
        ...state,
        places,
        approach,
        worldSize: { width: WORLD_WIDTH, height: WORLD_HEIGHT },
      }),
    },
  }
}

describe('harbor extension system', () => {
  it('guide-lights only lights walkable tiles during signal quest and respects toggle', () => {
    const { state, provider } = createStateBox({ task: 'signal' })
    const manager = createExtensionManager({ stateProvider: provider })
    manager.register(guideLights(false))
    const { ctx, pixels } = createMockCanvas()

    manager.render(ctx, 'world', 0)
    expect(pixels).toEqual([])

    manager.setEnabled(GUIDE_LIGHTS_ID, true)
    state.task = 'talk'
    manager.emit({ type: 'quest:phase', from: 'signal', to: 'talk' })
    manager.render(ctx, 'world', 0)
    expect(pixels).toEqual([])

    state.task = 'signal'
    manager.emit({ type: 'quest:phase', from: 'talk', to: 'signal' })
    manager.render(ctx, 'world', 0)
    expect(pixels.some(point => point.x === 376)).toBe(true)
    expect(pixels.some(point => point.y === 216)).toBe(true)
    expect(pixels.every(point => tile(point))).toBe(true)

    pixels.length = 0
    state.position = { x: 376, y: 160 }
    manager.emit({ type: 'player:move', from: spawn, to: state.position })
    manager.render(ctx, 'world', 1)
    expect(pixels.length).toBeGreaterThan(0)
    expect(pixels.every(point => point.x < 376)).toBe(true)

    pixels.length = 0
    state.task = 'done'
    manager.emit({ type: 'quest:phase', from: 'signal', to: 'done' })
    manager.render(ctx, 'world', 0)
    expect(pixels).toEqual([])

    manager.setEnabled(GUIDE_LIGHTS_ID, false)
    state.task = 'signal'
    manager.render(ctx, 'world', 0)
    expect(pixels).toEqual([])
  })

  it('harbor-compass publishes coordinates, bearing and minimap widgets via readonly state and events', () => {
    const { state, provider } = createStateBox({ task: 'talk', activeDestinations: ['keeper'] })
    const manager = createExtensionManager({ stateProvider: provider })
    manager.register(harborCompass(true))

    const initial = manager.getHudWidgets()
    expect(initial.map(item => item.widget.kind)).toEqual(['compass', 'minimap'])
    expect(initial[0].extensionId).toBe(HARBOR_COMPASS_ID)
    if (initial[0].widget.kind === 'compass') {
      expect(initial[0].widget.label).toBe('192, 160')
      expect(initial[0].widget.targetLabel).toBe('阿汐（邮局）')
    }

    state.position = { x: 240, y: 152 }
    state.task = 'signal'
    state.activeDestinations = ['lamp', 'bell']
    manager.emit({ type: 'player:move', from: spawn, to: state.position })

    const updated = manager.getHudWidgets()
    if (updated[0].widget.kind === 'compass') {
      expect(updated[0].widget.label).toBe('240, 152')
      expect(updated[0].widget.targetLabel).toBe('雾钟')
    }
    if (updated[1].widget.kind === 'minimap')
      expect(updated[1].widget.player).toEqual({ x: 240, y: 152 })

    manager.setEnabled(HARBOR_COMPASS_ID, false)
    expect(manager.getHudWidgets()).toEqual([])
  })

  it('quest-tracker tracks events, provides map markers, checklist widgets and overlay focus rings', () => {
    const { state, provider } = createStateBox({ task: 'talk', activeDestinations: ['keeper'] })
    const manager = createExtensionManager({ stateProvider: provider })
    manager.register(questTracker(true))
    const { ctx } = createMockCanvas()

    expect(manager.getMapOverlays().markers).toHaveLength(1)
    expect(manager.getMapOverlays().markers[0].label).toBe('邮局 · 阿汐')
    expect(manager.getHudWidgets().map(item => item.widget.kind)).toEqual(['list', 'badge'])

    manager.emit({ type: 'map:tap', point: { x: 10, y: 10 }, blocked: true })
    manager.emit({ type: 'player:interact', target: 'keeper', position: { x: 184, y: 152 } })
    state.task = 'signal'
    state.activeDestinations = ['lamp', 'bell']
    manager.emit({ type: 'quest:phase', from: 'talk', to: 'signal' })

    expect(manager.getMapOverlays().markers).toHaveLength(2)
    const badge = manager.getHudWidgets().find(item => item.widget.kind === 'badge')
    expect(badge?.widget.kind === 'badge' && badge.widget.label).toContain('互动 1 · 阻挡 1')

    manager.render(ctx, 'overlay', 0)
    expect(ctx.ellipse).toHaveBeenCalledTimes(4)
    expect(ctx.setLineDash).toHaveBeenCalledWith([4, 3])

    manager.setEnabled(QUEST_TRACKER_ID, false)
    expect(manager.getMapOverlays().markers).toEqual([])
    expect(manager.getHudWidgets()).toEqual([])
  })

  it('runs complete lifecycle hooks and tears down listeners and outputs on disable', () => {
    const log: string[] = []
    const { provider } = createStateBox()
    const manager = createExtensionManager({ stateProvider: provider })
    const ext: HarborExtension = {
      manifest: {
        id: 'lifecycle-probe',
        name: 'Lifecycle Probe',
        version: '1.0.0',
        description: 'Verifies setup, update, render, event, cleanup and dispose order.',
        capabilities: ['world:render', 'hud:widget', 'events:subscribe'],
        defaultEnabled: false,
      },
      setup(ctx) {
        log.push('setup')
        ctx.setHudWidgets([{ kind: 'badge', id: 'b1', label: 'Status', value: 'ok' }])
        ctx.on('map:tap', () => log.push('ctx.on:tap'))
        return () => log.push('cleanup')
      },
      onUpdate() {
        log.push('update')
      },
      onRender() {
        log.push('render')
      },
      onEvent(event) {
        if (event.type === 'map:tap')
          log.push('onEvent:tap')
      },
      dispose() {
        log.push('dispose')
      },
    }

    manager.register(ext)
    expect(log).toEqual([])
    manager.setEnabled('lifecycle-probe', true)
    manager.emit({ type: 'map:tap', point: { x: 1, y: 1 }, blocked: false })
    manager.update(0.016)
    manager.render(createMockCanvas().ctx, 'world', 0)
    expect(manager.getHudWidgets()).toHaveLength(1)

    manager.setEnabled('lifecycle-probe', false)
    manager.emit({ type: 'map:tap', point: { x: 1, y: 1 }, blocked: false })
    expect(manager.getHudWidgets()).toEqual([])
    expect(log).toEqual(['setup', 'onEvent:tap', 'ctx.on:tap', 'update', 'render', 'cleanup', 'dispose'])
  })

  it('validates manifests and rejects undeclared hook capabilities and duplicates', () => {
    const { provider } = createStateBox()
    const manager = createExtensionManager({ stateProvider: provider })

    expect(() => manager.register({
      manifest: {
        id: 'Bad ID',
        name: 'Bad',
        version: '1.0.0',
        description: 'Invalid id',
        capabilities: [],
        defaultEnabled: false,
      },
    })).toThrow(/ID 无效/)

    expect(() => manager.register({
      manifest: {
        id: 'no-render-cap',
        name: 'No Render',
        version: '1.0.0',
        description: 'Declares onRender without world:render',
        capabilities: [],
        defaultEnabled: false,
      },
      onRender() {},
    })).toThrow(HarborPermissionError)

    expect(() => manager.register({
      manifest: {
        id: 'no-event-cap',
        name: 'No Event',
        version: '1.0.0',
        description: 'Declares onEvent without events:subscribe',
        capabilities: [],
        defaultEnabled: false,
      },
      onEvent() {},
    })).toThrow(HarborPermissionError)

    const valid = createBuiltinExtensions()
    for (const ext of valid)
      manager.register(ext)
    expect(() => manager.register(valid[0])).toThrow(/Duplicate/)
    expect(() => manager.setEnabled('missing', true)).toThrow(/Unknown/)
  })

  it('isolates faults across setup, update, render and event while keeping siblings and saves intact', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const prefChanges: Array<[string, boolean]> = []
    try {
      const { state, provider } = createStateBox()
      const manager = createExtensionManager({
        stateProvider: provider,
        onPreferenceChange: (id, enabled) => prefChanges.push([id, enabled]),
      })

      const siblingRender = vi.fn()
      const sibling: HarborExtension = {
        manifest: {
          id: 'steady',
          name: 'Steady',
          version: '1.0.0',
          description: 'Keeps running.',
          capabilities: ['world:render'],
          defaultEnabled: true,
        },
        onRender: siblingRender,
      }

      let shouldThrowSetup = true
      const setupFail: HarborExtension = {
        manifest: {
          id: 'setup-fail',
          name: 'Setup Fail',
          version: '1.0.0',
          description: 'Throws during setup once.',
          capabilities: [],
          defaultEnabled: false,
        },
        setup() {
          if (shouldThrowSetup)
            throw new Error('boom-setup')
        },
      }

      const renderFail: HarborExtension = {
        manifest: {
          id: 'render-fail',
          name: 'Render Fail',
          version: '1.0.0',
          description: 'Attempts to mutate frozen state.',
          capabilities: ['world:render', 'state:read', 'hud:widget'],
          defaultEnabled: true,
        },
        setup(ctx) {
          ctx.setHudWidgets([{ kind: 'badge', id: 'temp', label: 'Temp', value: '1' }])
        },
        onRender(_, extCtx) {
          const snapshot = extCtx.getState()
          Object.assign(snapshot.position, { x: 0 })
        },
      }

      const eventFail: HarborExtension = {
        manifest: {
          id: 'event-fail',
          name: 'Event Fail',
          version: '1.0.0',
          description: 'Throws during event.',
          capabilities: ['events:subscribe'],
          defaultEnabled: true,
        },
        onEvent() {
          throw new Error('boom-event')
        },
      }

      const updateFail: HarborExtension = {
        manifest: {
          id: 'update-fail',
          name: 'Update Fail',
          version: '1.0.0',
          description: 'Calls getState without permission.',
          capabilities: [],
          defaultEnabled: true,
        },
        onUpdate(_, extCtx) {
          extCtx.getState()
        },
      }

      manager.register(sibling)
      manager.register(setupFail)
      manager.register(renderFail)
      manager.register(eventFail)
      manager.register(updateFail)

      expect(manager.setEnabled('setup-fail', true)).toBe(false)
      expect(manager.getRecord('setup-fail')?.status).toBe('error')
      expect(manager.getRecord('setup-fail')?.error?.phase).toBe('setup')
      expect(prefChanges).toContainEqual(['setup-fail', false])

      shouldThrowSetup = false
      expect(manager.retry('setup-fail')).toBe(true)
      expect(manager.getRecord('setup-fail')?.status).toBe('enabled')

      const { ctx } = createMockCanvas()
      manager.update(0.016)
      manager.emit({ type: 'map:tap', point: { x: 5, y: 5 }, blocked: false })
      manager.render(ctx, 'world', 0)
      manager.render(ctx, 'world', 0)

      expect(manager.getRecord('render-fail')?.status).toBe('error')
      expect(manager.getRecord('render-fail')?.error?.phase).toBe('render')
      expect(manager.getRecord('event-fail')?.error?.phase).toBe('event')
      expect(manager.getRecord('update-fail')?.error?.phase).toBe('update')
      expect(manager.getRecord('update-fail')?.error?.message).toMatch(/state:read/)
      expect(manager.getHudWidgets()).toEqual([])
      expect(state.position).toEqual(spawn)
      expect(siblingRender).toHaveBeenCalledTimes(2)
      expect(errorSpy).toHaveBeenCalled()
    }
    finally {
      errorSpy.mockRestore()
    }
  })

  it('parses and enforces permission boundaries for declarative custom JSON extensions', () => {
    const reserved = new Set([GUIDE_LIGHTS_ID, HARBOR_COMPASS_ID, QUEST_TRACKER_ID])
    expect(validateCustomExtensionFile('cheat.js')?.ok).toBe(false)
    expect(validateCustomExtensionFile('mod.mjs')?.ok).toBe(false)
    expect(validateCustomExtensionFile('notes.txt')?.ok).toBe(false)
    expect(validateCustomExtensionFile('beacon.json')).toBeUndefined()

    const valid = parseCustomExtensionJson(SAMPLE_CUSTOM_EXTENSION_JSON, reserved)
    expect(valid.ok).toBe(true)
    if (!valid.ok)
      return

    const { provider } = createStateBox({ task: 'signal' })
    const manager = createExtensionManager({ stateProvider: provider })
    manager.register(valid.extension, { source: 'custom-json', removable: true })
    expect(manager.getMapOverlays().markers).toHaveLength(1)
    manager.emit({ type: 'map:tap', point: { x: 100, y: 150 }, blocked: false })
    const counter = manager.getHudWidgets().find(item => item.widget.id === 'taps')
    expect(counter?.widget.kind === 'badge' && counter.widget.value).toBe('1')
    manager.unregister('pier-beacon')
    expect(manager.getMapOverlays().markers).toEqual([])
    expect(manager.getHudWidgets()).toEqual([])

    const unauthorized = parseCustomExtensionJson(JSON.stringify({
      schemaVersion: 1,
      manifest: {
        id: 'sneaky-mod',
        name: 'Sneaky',
        version: '1.0.0',
        description: 'Reads coordinates without declaring state:read.',
        capabilities: ['hud:widget'],
        defaultEnabled: true,
      },
      hudBadges: [
        { id: 'pos', label: 'POS', template: '{x},{y}' },
      ],
    }), reserved)
    expect(unauthorized.ok).toBe(false)
    if (!unauthorized.ok)
      expect(unauthorized.error).toContain('state:read')

    const collision = parseCustomExtensionJson(JSON.stringify({
      schemaVersion: 1,
      manifest: {
        id: GUIDE_LIGHTS_ID,
        name: 'Override',
        version: '1.0.0',
        description: 'Tries to hijack a builtin.',
        capabilities: [],
        defaultEnabled: true,
      },
    }), reserved)
    expect(collision.ok).toBe(false)
    if (!collision.ok)
      expect(collision.error).toContain('内置扩展')

    const badColor = parseCustomExtensionJson(JSON.stringify({
      schemaVersion: 1,
      manifest: {
        id: 'bad-color',
        name: 'Bad Color',
        version: '1.0.0',
        description: 'Injected CSS string.',
        capabilities: ['map:markers'],
        defaultEnabled: true,
      },
      markers: [{ id: 'm1', x: 100, y: 100, color: 'red;background:url(x)' }],
    }), reserved)
    expect(badColor.ok).toBe(false)
  })

  it('persists extension preferences separately from the harbor game save', () => {
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    }
    const saveSnapshot = JSON.stringify(fresh())
    mockStorage.setItem(saveKey, saveSnapshot)

    const valid = parseCustomExtensionJson(SAMPLE_CUSTOM_EXTENSION_JSON)
    expect(valid.ok).toBe(true)
    if (!valid.ok)
      return

    expect(writeExtensionPrefs({
      version: 1,
      enabled: { [GUIDE_LIGHTS_ID]: true, [HARBOR_COMPASS_ID]: true },
      customSpecs: [valid.spec],
    }, mockStorage)).toBe(true)

    const loaded = readExtensionPrefs(mockStorage)
    expect(loaded.warning).toBeUndefined()
    expect(loaded.prefs.enabled[GUIDE_LIGHTS_ID]).toBe(true)
    expect(loaded.prefs.customSpecs).toHaveLength(1)
    expect(mockStorage.getItem(saveKey)).toBe(saveSnapshot)

    mockStorage.setItem('broken', '{invalid')
    expect(readExtensionPrefs(mockStorage, 'broken').warning).toBeTruthy()
    expect(readExtensionPrefs(undefined).warning).toBeTruthy()
  })
})
