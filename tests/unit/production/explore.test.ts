import { describe, expect, it } from 'vitest'
import { loadStory } from '../../../demo/shared-stories'
import { observatory } from '../../../demo/shared-stories/observatory'
import { exploreStoryRoutes, runStoryRoutes } from '../../../packages/core/src/authoring'
import { compileMarkdownProgram } from '../../../packages/core/src/compiler'

describe('bounded story exploration', () => {
  it('produces deterministic replayable cases for every tram ending without changing the program', async () => {
    const { program, variables } = await loadStory('tram')
    const original = JSON.stringify(program)
    const options = { program, initialVariables: variables }
    const report = await exploreStoryRoutes(options)
    expect(report.choices.missing).toEqual([])
    expect(report.omitted).toBe(0)
    expect(report.interrupted).toEqual([])
    expect(report.routes).toHaveLength(3)
    const replay = await runStoryRoutes(options, report.routes.map(route => ({ ...route, verifySaves: true })))
    expect(replay.results).toEqual(report.results)
    expect((await exploreStoryRoutes(options)).routes).toEqual(report.routes)
    expect(JSON.stringify(program)).toBe(original)
    const limited = await exploreStoryRoutes(options, { maxRoutes: 1 })
    expect(limited.omitted).toBe(1)
    expect(limited.choices.reasons.untested.length).toBeGreaterThan(0)
  })

  it('reports unsupplied activities and differentiates partial paths from verified endings', async () => {
    const { program, variables } = await loadStory('scifi')
    const options = { program, initialVariables: variables, plugins: [observatory] }
    const before = await exploreStoryRoutes(options, { maxRoutes: 40, maxVisits: 6 })
    expect(before.interrupted.some(item => item.reason === 'activity' && item.activity === 'observatory/calibrate')).toBe(true)
    const after = await exploreStoryRoutes(options, { maxRoutes: 64, maxVisits: 8, activities: { 'observatory/calibrate': [7, 4] } })
    expect(after.interrupted.some(item => item.reason === 'activity')).toBe(false)
    expect(after.results.some(item => item.state.variables.aligned === true)).toBe(true)
    expect(after.choices.missing).toEqual([])
    expect(after.attempted).toBe(after.results.length + after.interrupted.length)
    expect(after.routes.length).toBe(after.results.length)
    expect(after.routes.every(item => item.expect.end === 'contact#node-5')).toBe(true)
  })

  it('stops at each configured bound and cancels between paths', async () => {
    const { program, sourceMap } = await compileMarkdownProgram({
      id: 'loop',
      chapters: [{ id: 'a', content: '## 再见 {#again}\n\n又见面了。\n\n- [继续](#again)\n- [回家](#done)\n\n## 回家 {#done}\n\n结束。' }],
    })
    const options = { program: program!, sourceMap }
    const loop = await exploreStoryRoutes(options, { maxRoutes: 6, maxVisits: 2 })
    expect(loop.interrupted.some(item => item.reason === 'visits')).toBe(true)
    expect(loop.routes.length).toBeGreaterThan(0)
    const partial = await exploreStoryRoutes(options, { maxSteps: 1 })
    expect(partial.interrupted[0].reason).toBe('steps')
    expect(partial.routes).toEqual([])
    expect(partial.choices.reasons.locked).toEqual([])
    await expect(exploreStoryRoutes(options, { maxRoutes: -1 })).rejects.toThrow(RangeError)
    const controller = new AbortController()
    await expect(exploreStoryRoutes(options, { signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
