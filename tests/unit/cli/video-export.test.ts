import type { Page } from '@playwright/test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import hamster from '../../../demo/hamster/export.json'
import { validateTarget } from '../../../packages/advjs/node/cli/export'
import { matchStep, parseRoute, playRoute } from '../../../packages/advjs/node/cli/video/route'

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }))

describe('video export', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('limits automatic capture to local players with bounded, even dimensions and a deadline', () => {
    const url = 'http://localhost:3333/#/game'
    const valid = [url, 'movie.webm', 1920, 1080, 3600, 0] as const
    expect(() => validateTarget(...valid)).not.toThrow()
    for (const [index, value] of ['https://example.org', 'movie.mp4', 0, 1079, Infinity, -1].entries()) {
      const args: Parameters<typeof validateTarget> = [...valid]
      Object.assign(args, { [index]: value })
      expect(() => validateTarget(...args)).toThrow()
    }
  })

  it('requires exact choices, activities and optional chapter anchors', () => {
    const steps = parseRoute(hamster)
    expect(steps).toHaveLength(19)
    expect(matchStep(steps[0], 'hamster-cage', ['record-reaction', 'lower-volume'])).toEqual(steps[0])
    expect(matchStep(steps[5], 'world-ending', [], 'star-map/compare')).toEqual(steps[5])
    expect(() => matchStep(undefined, 'one', ['a'])).toThrow('expected a')
    expect(() => matchStep(steps[0], 'one', ['lower-volume'])).toThrow()
    expect(() => matchStep(steps[0], 'hamster-cage', ['record-reaction'])).toThrow()
    expect(() => matchStep(steps[5], 'world-ending', [], 'other')).toThrow()
  })

  it('rejects ambiguous, malformed or empty actions before launching a browser', () => {
    expect(() => parseRoute({})).toThrow()
    for (const step of [null, {}, { choice: '' }, { choice: 'a', activity: 'b' }, { activity: 'b', actions: [] }, { activity: 'b', actions: [{ selector: 'x', fill: false }] }])
      expect(() => parseRoute([step])).toThrow('step 1')
  })

  it('restarts auto after choices, uses activity controls and stops at the requested chapter', async () => {
    const state = { cursor: { chapterId: 'one', nodeId: 'a' }, status: 'playing', pendingActivity: {} }
    const toggle = vi.fn(() => {
      state.status = state.cursor.nodeId === 'a' ? 'waiting-choice' : 'waiting-activity'
      state.pendingActivity = { type: 'puzzle' }
    })
    const choose = vi.fn(() => {
      state.cursor.nodeId = 'b'
      state.status = 'playing'
    })
    const fill = vi.fn()
    const click = vi.fn(() => {
      state.cursor.chapterId = 'two'
      state.status = 'playing'
    })
    const stop = vi.fn()
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('$adv', {
      store: { state, current: { data: { options: [{ id: 'right' }] } } },
      $auto: { toggle, stop, delay: {}, enabled: { value: false } },
      $audio: { inspect: () => ({ errors: [] }), voicePlaying: { value: false } },
      runtime: { choose },
    })
    const page = {
      waitForFunction: (fn: (arg: unknown) => boolean, arg: unknown) => expect(fn(arg)).toBeTruthy(),
      evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
      locator: () => ({ click, fill }),
    } as unknown as Page
    const route = parseRoute([{ choice: 'right' }, { activity: 'puzzle', actions: [{ selector: 'input', fill: '42' }, { selector: 'button' }] }])
    const signal = new AbortController().signal
    await expect(playRoute(page, route, 500, signal, 'two')).resolves.toMatchObject({ chapters: ['one', 'two'], steps: 2 })
    expect(toggle).toHaveBeenCalledTimes(2)
    expect(choose).toHaveBeenCalledWith('right')
    expect(fill).toHaveBeenCalledWith('42')
    expect(click).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    state.status = 'ended'
    await expect(playRoute(page, route, 500, signal)).rejects.toThrow('Unused')
    await expect(playRoute(page, [], 500, signal, 'three')).rejects.toThrow('Did not reach')
  })
})
