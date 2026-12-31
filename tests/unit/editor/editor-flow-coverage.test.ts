// @vitest-environment jsdom

import type { CoverageInput, CoverageMessage } from '../../../editor/core/app/utils/story-coverage'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, shallowRef } from 'vue'
import ProjectFlowCoverage from '../../../editor/core/app/components/system/flow/ProjectFlowCoverage.vue'
import { buildProjectFlow } from '../../../editor/core/app/utils/project-flow'
import { compileProject } from '../../../packages/core/src/project/compile'
import { exploreStoryRoutes } from '../../../packages/core/src/project/story-routes'

const workers: TestWorker[] = []
const cleanup: (() => void)[] = []

class TestWorker {
  onmessage?: (event: MessageEvent<CoverageMessage>) => void
  onerror?: (event: ErrorEvent) => void
  onmessageerror?: () => void
  terminate = vi.fn()
  postMessage = vi.fn((value: CoverageInput) => structuredClone(value))

  constructor() {
    workers.push(this)
  }

  send(data: CoverageMessage) {
    this.onmessage?.(new MessageEvent('message', { data }))
  }
}

afterEach(() => {
  cleanup.splice(0).forEach(fn => fn())
  workers.length = 0
  vi.unstubAllGlobals()
})

async function mount() {
  vi.stubGlobal('Worker', TestWorker)
  const path = 'adv/chapters/start/02.adv.md'
  const files = {
    'adv.config.json': '{"id":"coverage","root":"adv"}',
    'adv/settings/game.json': '{"variables":{"seen":false}}',
    'adv/chapters/start/01.adv.md': '## Start {#start}\n\nChoose a seat.',
    [path]: Array.from({ length: 27 }, (_, i) => `- [Seat ${i + 1}](#finish)`).join('\n'),
    'adv/chapters/start/03.adv.md': '## Done {#finish}\n\nArrived.\n\n```yaml\ntype: end\n```',
  }
  const compilation = shallowRef(await compileProject({ files }))
  const program = compilation.value.project.program!
  const graph = await buildProjectFlow({ files, compilation: compilation.value })
  const open = vi.fn()
  const highlight = vi.fn()
  const busy = shallowRef(false)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() => h(ProjectFlowCoverage, {
    compilation: compilation.value,
    zh: false,
    graph,
    busy: busy.value,
    onHighlight: highlight,
    onOpen: open,
  }))
  app.mount(host)
  cleanup.push(() => {
    app.unmount()
    host.remove()
  })
  const toggle = async (expanded: boolean) => {
    const details = host.querySelector('details')!
    details.open = expanded
    details.dispatchEvent(new Event('toggle'))
    await nextTick()
  }
  const button = (name: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === name)!
  const click = async (name: string) => {
    button(name).click()
    await nextTick()
  }
  await toggle(true)
  return { path, compilation, host, program, open, highlight, busy, click, button, toggle }
}

it('keeps individual choice line numbers across chapter files and pages only 24 misses', async () => {
  const view = await mount()
  expect(workers).toHaveLength(0)
  await view.click('Explore routes')
  const worker = workers[0]!
  expect(worker.postMessage).toHaveBeenCalledWith({ program: view.program, variables: { seen: false }, locations: view.compilation.value.sourceMap.nodes })
  const report = await exploreStoryRoutes({ program: view.program, sourceMap: view.compilation.value.sourceMap.nodes }, { maxRoutes: 1 })
  worker.send({ report })
  await nextTick()
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(view.host.textContent).toContain('Choices 1/27')
  expect(view.host.textContent).toContain('Partial exploration')
  expect(view.host.querySelectorAll('button[title*="/choice-"]')).toHaveLength(24)
  const first = report.choices.missing[0]!
  expect(view.highlight.mock.lastCall?.[0]?.get(first)).toBe('untested')
  await view.click(first)
  expect(view.open).toHaveBeenCalledWith({ path: view.path, line: 2, column: 1 })
  await view.click('Next')
  expect(view.host.querySelectorAll('button[title*="/choice-"]')).toHaveLength(2)
  await view.click(report.choices.missing.at(-1)!)
  expect(view.open).toHaveBeenLastCalledWith({ path: view.path, line: 27, column: 1 })
  await view.toggle(false)
  expect(view.highlight.mock.lastCall?.[0]).toBeUndefined()
  await view.toggle(true)
  expect(view.highlight.mock.lastCall?.[0]?.get(first)).toBe('untested')
  view.compilation.value = { ...view.compilation.value }
  await nextTick()
  expect(view.highlight.mock.lastCall?.[0]).toBeUndefined()
  expect(view.host.textContent).not.toContain('Choices 1/27')
})

it('terminates a stopped, collapsed, replaced or unmounted worker and ignores its late messages', async () => {
  const view = await mount()
  view.busy.value = true
  await nextTick()
  expect(view.button('Explore routes').disabled).toBe(true)
  view.busy.value = false
  await nextTick()
  await view.click('Explore routes')
  await view.click('Stop')
  await view.click('Explore routes')
  await view.toggle(false)
  await view.toggle(true)
  await view.click('Explore routes')
  view.compilation.value = { ...view.compilation.value }
  await nextTick()
  await view.click('Explore routes')
  for (const worker of workers.slice(0, 3)) {
    expect(worker.terminate).toHaveBeenCalledOnce()
    worker.send({ error: 'stale' })
    worker.onerror?.(new ErrorEvent('error', { message: 'stale' }))
  }
  await nextTick()
  expect(view.host.textContent).toContain('Running…')
  expect(view.host.textContent).not.toContain('stale')
  cleanup.pop()!()
  expect(workers[3]!.terminate).toHaveBeenCalledOnce()
})

it('reports worker and transport failures, allows retry, and leaves plugin projects to the host', async () => {
  const view = await mount()
  await view.click('Explore routes')
  workers[0]!.onerror?.(new ErrorEvent('error', { message: 'Cannot start' }))
  await nextTick()
  expect(view.host.querySelector('[role="alert"]')?.textContent).toBe('Cannot start')
  await view.click('Explore routes')
  workers[1]!.onmessageerror?.()
  await nextTick()
  expect(view.host.textContent).toContain('Could not complete')
  await view.click('Explore routes')
  workers[2]!.send({ error: 'Unknown node' })
  await nextTick()
  expect(view.host.textContent).toContain('Unknown node')
  const { project } = view.compilation.value
  view.compilation.value = {
    ...view.compilation.value,
    project: { ...project, program: { ...view.program, requiredPlugins: { observatory: '1' } } },
  }
  await nextTick()
  expect(view.host.textContent).toContain('observatory')
  expect(view.host.querySelector('button')).toBeNull()
  expect(workers).toHaveLength(3)
})
