import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { chapter, flags, letterVariables, plugins, remember, stops } from '../../../demo/star-letter/journey'
import { runStoryRoutes } from '../../../packages/core/src/authoring'
import { compileMarkdownProgram } from '../../../packages/core/src/compiler'

it('keeps the shipped epilogue in sync with the original AdvScript', async () => {
  const content = await readFile(new URL('../../../demo/star-letter/letter.adv.md', import.meta.url), 'utf8')
  const compiled = await compileMarkdownProgram({ id: 'star-letter', chapters: [{ id: 'letter', content }] })
  expect(compiled.program).toEqual((await chapter('letter')).program)
})

it('carries six memories into a playable letter and exposes both endings only with the required flags', async () => {
  const sequence = [[1], [1, 1], [2], [1, 2, 2], [1, 1, 3], [2, 1, 2, 7, 1, 1, 1, 1, 1, 3]]
  const memories = []
  for (const [i, path] of sequence.entries()) {
    const { program, variables } = await chapter(stops[i])
    const steps = path.map(n => n === 7 ? { activity: 'observatory/calibrate', result: 7 } : { choiceId: `choice-${n}` })
    const { results } = await runStoryRoutes({ program, initialVariables: variables, plugins }, [{ name: stops[i], steps }])
    memories.push(remember(i, results[0].state))
  }
  expect(memories).toEqual(flags.map(() => true))
  const { program } = await chapter('letter')
  const content = await readFile(new URL('../../../demo/star-letter/letter.adv.md', import.meta.url), 'utf8')
  const { sourceMap } = await compileMarkdownProgram({ id: 'star-letter', chapters: [{ id: 'letter', content }] })
  const paths = [1, 2].map(n => ({
    name: `letter-${n}`,
    steps: [{ choiceId: `choice-${n}` }],
    verifySaves: true,
    expect: { end: n === 1 ? 'letter#node-20' : 'letter#node-26' },
  }))
  const report = await runStoryRoutes({ program, sourceMap, initialVariables: letterVariables(memories) }, paths)
  expect(report.choices.missing).toEqual([])
  expect(report.ends.hit).toBe(2)
  expect(report.ends.missing).toEqual([])
  expect(report.syntheticEnds.total).toBe(1)
  for (const key of ['promised', 'aligned']) {
    const initialVariables = { ...letterVariables(memories), [key]: false }
    await expect(runStoryRoutes({ program, initialVariables }, [paths[1]])).rejects.toThrow(/visible choice/)
  }
})
