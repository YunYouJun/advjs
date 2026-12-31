// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadStory } from '../../../demo/shared-stories'
import { analyzeProjectRoutes, formatProjectRoutes } from '../../../packages/advjs/node/commands/routes'
import { compareStoryCoverage, parseStoryRoutes } from '../../../packages/core/src/authoring'

const demo = resolve(import.meta.dirname, '../../../demo/shared-stories')
const root = join(demo, 'stories/last-tram')
const cases = join(demo, 'routes/last-tram.json')

describe('adv debug routes', () => {
  it('compiles exactly the shipped program and compares a new exploration against authored endings', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'adv-routes-'))
    try {
      const baseline = join(temp, 'baseline.json')
      const original = await analyzeProjectRoutes({ root, cases, strictCoverage: true })
      expect(original.ok).toBe(true)
      expect(original.hash).toBe((await loadStory('tram')).program.hash)
      expect(original.coverage.ends.hit).toBe(3)
      await writeFile(baseline, JSON.stringify(original))
      const complete = await analyzeProjectRoutes({ root, baseline })
      expect(complete.ok).toBe(true)
      expect(complete.changes?.choices.lost).toEqual([])
      expect(parseStoryRoutes(JSON.stringify(complete))).toEqual(complete.routes)
      const limited = await analyzeProjectRoutes({ root, baseline, maxRoutes: 1 })
      expect(limited.ok).toBe(false)
      expect(limited.changes?.ends.lost).toEqual(['clock#node-6', 'clock#node-10'])
      expect(formatProjectRoutes(limited)).toContain('ends lost: clock#node-6')
      await expect(analyzeProjectRoutes({ root: join(demo, 'stories/life-sim'), baseline })).rejects.toThrow('different story')
      const changed = { ...original.coverage, ends: { covered: ['removed'] } }
      expect(compareStoryCoverage(changed, complete.coverage).ends.removed).toEqual(['removed'])
    }
    finally {
      await rm(temp, { recursive: true, force: true })
    }
  })

  it('rejects malformed steps and misspelled assertions, and fails strict incomplete explorations', async () => {
    const stub = { name: 'bad', steps: [] }
    for (const invalid of [[], [stub, stub], [{ ...stub, expect: { ending: 'misspelt' } }], [{ ...stub, steps: [{ label: 'A', choiceId: 'B' }] }], [{ ...stub, steps: [{ activity: 'measure' }] }]])
      expect(() => parseStoryRoutes(JSON.stringify(invalid))).toThrow()
    expect((await analyzeProjectRoutes({ root, maxSteps: 1, strictCoverage: true })).ok).toBe(false)
  })
})
