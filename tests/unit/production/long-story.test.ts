import { expect, it } from 'vitest'
import { runStoryRoutes } from '../../../packages/core/src/authoring'
import { createAdvRuntime } from '../../../packages/runtime/src'
import { buildExitRoutes, compileBenchmark } from '../../../scripts/benchmark-program'

it('keeps long histories isolated across subscribers, returned updates, branches and snapshots', async () => {
  const { program, nodes, sourceMap } = await compileBenchmark(3, 80)
  expect(nodes).toBe(240)
  const runtime = createAdvRuntime({ program })
  const subscriber = runtime.subscribe((state) => {
    state.visited.length = 0
    if (state.choices[0])
      state.choices[0].node.nodeId = 'subscriber'
  })
  let current = await runtime.start()
  while (current.state.status === 'playing')
    current = await runtime.next()
  const first = runtime.snapshot()
  expect(first.state.visited.length).toBeGreaterThan(64)
  const update = await runtime.choose('choice-1')
  update.state.visited[0] = 'update'
  update.state.choices[0].node.nodeId = 'update'
  runtime.state.visited.length = 0
  const second = runtime.snapshot()
  expect(second.state.visited[0]).toBe('c0#arrival')
  expect(second.state.choices[0].node).toEqual(first.state.cursor)
  expect(second.state.variables.visits).toBe(2)
  expect(second.state.stage.background).not.toBe(first.state.stage.background)
  runtime.back()
  expect(runtime.state).toEqual(first.state)
  await runtime.choose('choice-2')
  expect(runtime.state.choices[0].choiceId).toBe('choice-2')
  runtime.restore(second)
  second.state.visited.length = 0
  expect(runtime.state.visited.length).toBeGreaterThan(64)
  expect(runtime.state.choices[0].choiceId).toBe('choice-1')
  subscriber()
  const report = await runStoryRoutes({ program, sourceMap }, buildExitRoutes(program))
  expect(report.ends.hit).toBe(3)
  expect(report.choices.missing).toEqual([])
})
