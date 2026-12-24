import type { Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import hamster from '../../../demo/hamster/export.json'
import { publishExportArtifacts, validateTarget } from '../../../packages/advjs/node/cli/export'
import { extractReplayRoute, matchStep, parseRoute, playRoute } from '../../../packages/advjs/node/cli/video/route'

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }))

describe('video export', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('limits automatic capture to local players with bounded, even dimensions and a deadline', () => {
    const url = 'http://localhost:3333/#/game'
    const valid = [url, 'movie.webm', 1920, 1080, 3600, 0] as const
    expect(() => validateTarget(...valid)).not.toThrow()
    expect(() => validateTarget(...valid, 'dist/videos/record.json')).not.toThrow()
    expect(() => validateTarget(...valid, 'dist/videos/record.txt')).toThrow('.json')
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
    for (const step of [
      null,
      {},
      { choice: '' },
      { choice: 'a', activity: 'b' },
      { activity: 'b' },
      { activity: 'b', actions: [] },
      { activity: 'b', actions: [{ selector: 'x', fill: false }] },
      { activity: 'b', actions: [{ selector: 'x' }], result: { ok: true } },
      { activity: 'b', result: Number.NaN },
      { activity: 'b', result: undefined },
    ])
      expect(() => parseRoute([step])).toThrow('step 1')
  })

  it('reconstructs only active linear decisions after back and rejects truncated or restore traces', () => {
    expect(extractReplayRoute([
      { sequence: 1, command: 'start', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n1' }, status: 'waiting-activity', effects: [], variableChanges: [] },
      { sequence: 2, command: 'complete-activity', input: { activityId: 'a1', activityType: 'dice/check', activityResult: { rolls: [2] } }, from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n2' }, status: 'playing', effects: [], variableChanges: [] },
      { sequence: 3, command: 'back', from: { chapterId: 'c1', nodeId: 'n2' }, to: { chapterId: 'c1', nodeId: 'n1' }, status: 'waiting-activity', effects: [], variableChanges: [] },
      { sequence: 4, command: 'complete-activity', input: { activityId: 'a1', activityType: 'dice/check', activityResult: { rolls: [19] } }, from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n2' }, status: 'ended', effects: [], variableChanges: [] },
    ])).toEqual([
      { chapter: 'c1', activity: 'dice/check', result: { rolls: [19] } },
    ])

    expect(() => extractReplayRoute([
      { sequence: 5, command: 'next', from: { chapterId: 'c1', nodeId: 'n5' }, to: { chapterId: 'c1', nodeId: 'n6' }, status: 'playing', effects: [], variableChanges: [] },
    ])).toThrow(/sequence 1/)

    expect(() => extractReplayRoute([
      { sequence: 1, command: 'start', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n1' }, status: 'playing', effects: [], variableChanges: [] },
      { sequence: 2, command: 'restore', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n2' }, status: 'playing', effects: [], variableChanges: [] },
    ])).toThrow(/restore/)

    // A -> B -> C, back twice, forward once must retain only A -> B (never B -> C).
    expect(extractReplayRoute([
      { sequence: 1, command: 'start', from: { chapterId: 'c1', nodeId: 'A' }, to: { chapterId: 'c1', nodeId: 'A' }, status: 'waiting-choice', effects: [], variableChanges: [] },
      { sequence: 2, command: 'choose', input: { choiceId: 'ab' }, from: { chapterId: 'c1', nodeId: 'A' }, to: { chapterId: 'c1', nodeId: 'B' }, status: 'waiting-choice', effects: [], variableChanges: [] },
      { sequence: 3, command: 'choose', input: { choiceId: 'bc' }, from: { chapterId: 'c1', nodeId: 'B' }, to: { chapterId: 'c1', nodeId: 'C' }, status: 'waiting-choice', effects: [], variableChanges: [] },
      { sequence: 4, command: 'back', from: { chapterId: 'c1', nodeId: 'C' }, to: { chapterId: 'c1', nodeId: 'B' }, status: 'waiting-choice', effects: [], variableChanges: [] },
      { sequence: 5, command: 'back', from: { chapterId: 'c1', nodeId: 'B' }, to: { chapterId: 'c1', nodeId: 'A' }, status: 'waiting-choice', effects: [], variableChanges: [] },
      { sequence: 6, command: 'forward', from: { chapterId: 'c1', nodeId: 'A' }, to: { chapterId: 'c1', nodeId: 'B' }, status: 'waiting-choice', effects: [], variableChanges: [] },
    ])).toEqual([
      { chapter: 'c1', choice: 'ab' },
    ])

    // Gaps and mid-route `go` jumps are rejected explicitly.
    expect(() => extractReplayRoute([
      { sequence: 1, command: 'start', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n1' }, status: 'playing', effects: [], variableChanges: [] },
      { sequence: 3, command: 'next', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n2' }, status: 'ended', effects: [], variableChanges: [] },
    ])).toThrow(/expected sequence 2/)

    expect(() => extractReplayRoute([
      { sequence: 1, command: 'start', from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c1', nodeId: 'n1' }, status: 'playing', effects: [], variableChanges: [] },
      { sequence: 2, command: 'go', input: { target: { chapterId: 'c2', nodeId: 'n1' } }, from: { chapterId: 'c1', nodeId: 'n1' }, to: { chapterId: 'c2', nodeId: 'n1' }, status: 'ended', effects: [], variableChanges: [] },
    ])).toThrow(/mid-route go/)
  })

  it('supports deterministic activity result steps and collects live record only when requested', async () => {
    const state = {
      cursor: { chapterId: 'one', nodeId: 'a' },
      status: 'playing',
      pendingActivity: {} as { id?: string, type?: string },
      variables: { score: 0 },
      visited: ['one#a'],
      choices: [] as Array<{ node: { chapterId: string, nodeId: string }, choiceId: string }>,
    }
    const recordedTrace: any[] = [
      {
        sequence: 1,
        command: 'start',
        from: { chapterId: 'one', nodeId: 'a' },
        to: { chapterId: 'one', nodeId: 'a' },
        status: 'waiting-choice',
        effects: [],
        variableChanges: [],
      },
    ]
    const traceListeners = new Set<(entry: any) => void>()
    const pushTrace = (entry: any) => {
      recordedTrace.push(entry)
      for (const listener of traceListeners)
        listener(entry)
    }
    const toggle = vi.fn(() => {
      state.status = state.cursor.nodeId === 'a' ? 'waiting-choice' : 'waiting-activity'
      state.pendingActivity = { id: 'act-1', type: 'star-map/compare' }
    })
    const choose = vi.fn((choiceId: string) => {
      pushTrace({
        sequence: recordedTrace.length + 1,
        command: 'choose',
        input: { choiceId },
        from: { chapterId: 'one', nodeId: 'a' },
        to: { chapterId: 'one', nodeId: 'b' },
        status: 'waiting-activity',
        effects: [],
        variableChanges: [],
      })
      state.choices.push({ node: { chapterId: 'one', nodeId: 'a' }, choiceId })
      state.cursor.nodeId = 'b'
      state.status = 'playing'
    })
    const completeActivity = vi.fn((result: unknown) => {
      pushTrace({
        sequence: recordedTrace.length + 1,
        command: 'complete-activity',
        input: { activityId: 'act-1', activityType: 'star-map/compare', activityResult: result },
        from: { chapterId: 'one', nodeId: 'b' },
        to: { chapterId: 'two', nodeId: 'end' },
        status: 'ended',
        effects: [],
        variableChanges: [{ path: 'score', before: 0, after: 1 }],
      })
      state.variables.score = 1
      state.cursor = { chapterId: 'two', nodeId: 'end' }
      state.status = 'ended'
    })
    const traceSpy = vi.fn(() => recordedTrace)
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('$adv', {
      store: { state, current: { data: { options: [{ id: 'lower-volume' }] } } },
      $auto: { toggle, stop: vi.fn(), delay: {}, enabled: { value: false } },
      $audio: { inspect: () => ({ errors: [] }), voicePlaying: { value: false } },
      runtime: {
        program: { value: { id: 'hamster-demo', hash: 'abc123' } },
        choose,
        completeActivity,
        trace: traceSpy,
        subscribeTrace: (listener: (entry: any) => void) => {
          traceListeners.add(listener)
          return () => traceListeners.delete(listener)
        },
      },
    })
    const page = {
      waitForFunction: (fn: (arg: unknown) => boolean, arg: unknown) => expect(fn(arg)).toBeTruthy(),
      evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
      locator: vi.fn(),
    } as unknown as Page

    const route = parseRoute([
      { chapter: 'one', choice: 'lower-volume' },
      { chapter: 'one', activity: 'star-map/compare', result: { matched: true, score: 0.91 } },
    ])
    const playback = await playRoute(page, route, 500, new AbortController().signal, undefined, { collectRecord: true })

    expect(choose).toHaveBeenCalledWith('lower-volume')
    expect(completeActivity).toHaveBeenCalledWith({ matched: true, score: 0.91 })
    expect(page.locator).not.toHaveBeenCalled()
    expect(playback.record).toMatchObject({
      schemaVersion: 1,
      program: { id: 'hamster-demo', hash: 'abc123' },
      chapters: ['one', 'two'],
      steps: 2,
      status: 'ended',
      endCursor: { chapterId: 'two', nodeId: 'end' },
      replayRoute: route,
      variables: { score: 1 },
    })
    expect(playback.record!.timeline.length).toBeGreaterThanOrEqual(2)
    expect(playback.record!.trace).toHaveLength(3)
    expect(parseRoute(extractReplayRoute(playback.record!.trace))).toEqual(route)
    expect(traceListeners.size).toBe(0)
  })

  it('restarts auto after choices, uses activity controls, skips record when unrequested, and stops at the requested chapter', async () => {
    const state = { cursor: { chapterId: 'one', nodeId: 'a' }, status: 'playing', pendingActivity: {} as { id?: string, type?: string } }
    const toggle = vi.fn(() => {
      state.status = state.cursor.nodeId === 'a' ? 'waiting-choice' : 'waiting-activity'
      state.pendingActivity = { id: 'puzzle-1', type: 'puzzle' }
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
    const subscribeTrace = vi.fn()
    const traceSpy = vi.fn(() => [])
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('$adv', {
      store: { state, current: { data: { options: [{ id: 'right' }] } } },
      $auto: { toggle, stop, delay: {}, enabled: { value: false } },
      $audio: { inspect: () => ({ errors: [] }), voicePlaying: { value: false } },
      runtime: { choose, subscribeTrace, trace: traceSpy },
    })
    const page = {
      waitForFunction: (fn: (arg: unknown) => boolean, arg: unknown) => expect(fn(arg)).toBeTruthy(),
      evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
      locator: () => ({ click, fill }),
    } as unknown as Page
    const route = parseRoute([{ choice: 'right' }, { activity: 'puzzle', actions: [{ selector: 'input', fill: '42' }, { selector: 'button' }] }])
    const signal = new AbortController().signal
    const res = await playRoute(page, route, 500, signal, 'two')
    expect(res).toMatchObject({ chapters: ['one', 'two'], steps: 2 })
    expect(res.record).toBeUndefined()
    expect(traceSpy).not.toHaveBeenCalled()
    expect(toggle).toHaveBeenCalledTimes(2)
    expect(choose).toHaveBeenCalledWith('right')
    expect(fill).toHaveBeenCalledWith('42')
    expect(click).toHaveBeenCalledOnce()
    expect(stop).toHaveBeenCalledOnce()
    state.status = 'ended'
    await expect(playRoute(page, route, 500, signal)).rejects.toThrow('Unused')
    await expect(playRoute(page, [], 500, signal, 'three')).rejects.toThrow('Did not reach')
  })

  it('rolls back published video if publishing execution record fails', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'adv-export-publish-'))
    try {
      const videoTemp = join(dir, 'temp.webm')
      const recordTemp = join(dir, 'temp.json')
      const output = join(dir, 'out.webm')
      const record = join(dir, 'existing.json')
      await writeFile(videoTemp, 'video')
      await writeFile(recordTemp, '{}')
      await writeFile(record, 'existing')

      await expect(publishExportArtifacts({ videoTemp, output, recordTemp, record })).rejects.toThrow()
      expect(existsSync(output)).toBe(false)
    }
    finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
