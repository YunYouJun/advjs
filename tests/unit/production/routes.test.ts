import type { StoryRoute } from '../../../packages/core/src/authoring'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { loadStory } from '../../../demo/shared-stories'
import { observatory } from '../../../demo/shared-stories/observatory'
import tramCases from '../../../demo/shared-stories/routes/last-tram.json'
import { parseStoryRoutes, runStoryRoutes } from '../../../packages/core/src/authoring'
import { compileMarkdownProgram, hashRuntimeProgram } from '../../../packages/core/src/compiler'
import { compileProject } from '../../../packages/core/src/project/compile'

function route(name: string, ...sequence: (number | string)[]): StoryRoute {
  return {
    name,
    verifySaves: true,
    steps: sequence.map(value => typeof value === 'string' ? { label: value } : { choiceId: `choice-${value}` }),
  }
}

const contact = [1, 1, 1, 1, 3]
const tune = route('频道 7', 2, 1, 2, 1, ...contact)
tune.steps.splice(3, 0, { activity: 'observatory/calibrate', result: 7 })
tune.expect = { variables: { aligned: true }, end: 'contact#node-5' }

function ending(name: string, end: string, path: (number | string)[], variables?: NonNullable<StoryRoute['expect']>['variables']): StoryRoute {
  return { ...route(name, ...path), expect: { end, variables } }
}

const journeys = {
  tram: parseStoryRoutes(JSON.stringify(tramCases)),
  romance: [
    ending('约定', 'closing#node-6', [1, 1], { affection: 2 }),
    ending('沉默', 'closing#node-6', [1, 2], { affection: 1 }),
    ending('错页', 'closing#node-6', [2, 1], { affection: 0 }),
  ],
  book: [ending('瓜子', 'evening#node-4', [1]), ending('敲门', 'evening#node-9', [2])],
  life: [
    ending('送车', 'sketch#node-11', [1, 1, 1], { bonds: ['巷口的阿明'] }),
    ending('留车', 'sketch#node-11', [1, 2, 2], { traits: ['爱拆东西', '喜欢看地图'] }),
    ending('窗台', 'sketch#node-11', [2, 2], { traits: ['喜欢看地图'] }),
  ],
  fantasy: [ending('船票', 'far-bank#node-2', [2], { rope: false }), ending('绳索', 'far-bank#node-5', [1, 1, 3], { rope: true })],
  scifi: [ending('观测', 'contact#node-5', contact, { aligned: false }), tune],
}

describe('six stories on the real runtime', () => {
  for (const id of Object.keys(journeys) as (keyof typeof journeys)[]) {
    it(`covers every authored choice in ${id}`, async () => {
      const story = await loadStory(id)
      const root = new URL(`../../../demo/shared-stories/stories/${story.id}/`, import.meta.url)
      const files = Object.fromEntries(await Promise.all(story.files.map(async path => [path, await readFile(new URL(path, root), 'utf8')])))
      const { project, sourceMap } = await compileProject({ id: story.id, files })
      expect(project.program?.hash).toBe(story.program.hash)
      const report = await runStoryRoutes({
        program: story.program,
        sourceMap: sourceMap.nodes,
        initialVariables: story.variables,
        plugins: [observatory],
      }, journeys[id])
      expect(report.choices.missing).toEqual([])
      expect(report.ends.missing).toEqual([])
      expect(report.ends.hit).toBe(new Set(journeys[id].map(test => test.expect!.end)).size)
      expect(report.syntheticEnds.total).toBe(story.chapters.length)
      expect(report.nodes.hit).toBeGreaterThan(0)
    })
  }

  it('rejects locked choices, missing activity input, unbounded loops and incorrect assertions', async () => {
    const { program, variables } = await loadStory('scifi')
    const run = (test: StoryRoute) => runStoryRoutes({ program, initialVariables: variables, plugins: [observatory] }, [test])
    await expect(run(route('锁定', 3))).rejects.toThrow(/锁定 @ watch#.*visible choice/)
    await expect(run(route('漏调频', 2, 1, 2))).rejects.toThrow(/expected activity/)
    await expect(run({ ...route('循环', ...contact), maxSteps: 4 })).rejects.toThrow(/step limit/)
    await expect(run({ ...tune, expect: { variables: { aligned: false } } })).rejects.toThrow(/unexpected variable/)
    const report = await runStoryRoutes({ program, initialVariables: variables, plugins: [observatory] }, [tune, tune])
    expect(report.choices.hit).toBe(5)
  })
})

it('detects a wrong destination even when every tram choice is exercised', async () => {
  const story = await loadStory('tram')
  const { hash: _, ...body } = structuredClone(story.program)
  const options = body.chapters.clock.nodes['node-2'].data!.options as { target: { nodeId: string } }[]
  options[1].target.nodeId = 'sea'
  const program = { ...body, hash: await hashRuntimeProgram(body) }
  const unverified = journeys.tram.map(({ name, steps }) => ({ name, steps }))
  expect((await runStoryRoutes({ program }, unverified)).choices.missing).toEqual([])
  await expect(runStoryRoutes({ program }, journeys.tram)).rejects.toThrow(/天文台.*expected ending clock#node-10, reached clock#node-6/)
})

it('distinguishes locked, untested, statically unreachable and compiler-supplied nodes', async () => {
  const content = [
    '- [上车](#go)',
    '- [原地等待](#wait)',
    '- [回家](#hidden)',
    '',
    '  ```yaml',
    '  when: key',
    '  ```',
    '',
    ...['go', 'wait', 'hidden', 'island'].map(id => `## ${id} {#${id}}\n\n\`\`\`yaml\ntype: end\n\`\`\`\n`),
  ].join('\n')
  const { program, sourceMap } = await compileMarkdownProgram({ id: 'demo', chapters: [{ id: 'a', content }] })
  const result = await runStoryRoutes({ program: program!, sourceMap, initialVariables: { key: false } }, [route('上车', 1)])
  expect(result.choices.reasons.locked).toEqual(['a#node-0/choice-3'])
  expect(result.choices.reasons.untested).toEqual(['a#node-0/choice-2'])
  expect(result.nodes.reasons.unreachable).toContain('a#island')
  expect(result.nodes.reasons.untested).toContain('a#hidden')
  expect(result.syntheticEnds.missing).toEqual(['a#end'])
  expect(result.ends.total).toBe(4)
  expect(result.ends.missing).not.toContain('a#end')
  expect((await runStoryRoutes({ program: program! }, [])).ends.total).toBe(5)
})

it('reports opaque plugin navigation as unknown instead of proving an orphan unreachable', async () => {
  const { program, variables } = await loadStory('scifi')
  const copy = structuredClone(program)
  copy.chapters.watch.nodes.unknown = { id: 'unknown', kind: 'end' }
  copy.chapters.watch.order.push('unknown')
  const result = await runStoryRoutes({ program: copy, plugins: [observatory], initialVariables: variables }, [tune])
  expect(result.ends.reasons.unknown).toContain('watch#unknown')
  expect(result.ends.reasons.unreachable).toEqual([])
})
