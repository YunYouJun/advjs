import { describe, expect, it } from 'vitest'
import { createMarkdownCompiler, migrateMarkdownSnapshotLineEndings } from '../../src/compiler'
import {
  AdvMarkdownRuntimeError,
  createAdvMarkdownRuntime,
  createAdvRuntime,
  defineAdvPlugin,
} from '../../src/runtime'

const observerPlugin = defineAdvPlugin({
  name: 'observer',
  version: '1.0.0',
  nodes: {
    compare({ activity, node }) {
      activity('compare', node.data)
    },
  },
  activities: {
    compare({ state, input }, result) {
      state.variables.lastTolerance = input.tolerance ?? null
      state.variables.accepted = result === true
    },
  },
})

describe('createAdvMarkdownRuntime', () => {
  it('rechecks plugin availability on a cache hit and resumes an old pending activity', async () => {
    const markdownCompiler = createMarkdownCompiler()
    const content = ['```yaml', 'type: activity', 'use: observer/compare', 'input:', '  tolerance: 0.8', '```', '', '> 第一行', '> 第二行'].join('\r\n')
    const source = { id: 'eol', chapters: [{ id: 'intro', content }] }
    const current = (await markdownCompiler.compile(source)).program!
    await expect(createAdvMarkdownRuntime({ ...source, markdownCompiler })).rejects.toBeInstanceOf(AdvMarkdownRuntimeError)
    expect(markdownCompiler.stats().reused).toBe(1)

    const previous = structuredClone(current)
    previous.hash = 'c77820424ef47bb8cb1a975fc1eec00c5571479043440db9fd676792fe53659b'
    previous.chapters.intro.nodes['node-1'].data!.text = '第一行\r\n第二行'
    const plugins = [observerPlugin]
    const old = createAdvRuntime({ program: previous, plugins })
    await old.start()
    const { runtime } = await createAdvMarkdownRuntime({ ...source, markdownCompiler, plugins })
    const saved = await migrateMarkdownSnapshotLineEndings(old.snapshot(), previous, current)
    const restored = runtime.restore(saved)
    expect(restored.effects).toContainEqual(expect.objectContaining({ type: 'activity.request' }))
    expect(runtime.state.pendingActivity).toEqual(old.state.pendingActivity)
    await runtime.completeActivity(true)
    expect(runtime.state.variables).toMatchObject({ accepted: true, lastTolerance: 0.8 })
    expect(runtime.current?.data?.text).toBe('第一行\n第二行')
  })

  it('compiles chapters, validates plugins, and returns an idle runtime', async () => {
    const created = await createAdvMarkdownRuntime({
      id: 'markdown-runtime',
      requiredPlugins: { observer: '1.0.0' },
      plugins: [observerPlugin],
      initialVariables: { accepted: false },
      chapters: [{
        id: 'chapter-1',
        content: [
          '```yaml',
          'type: activity',
          'use: observer/compare',
          'input:',
          '  tolerance: 0.8',
          '```',
        ].join('\n'),
      }],
    })

    expect(created.diagnostics).toEqual([])
    expect(created.runtime.state.status).toBe('idle')

    await created.runtime.start()
    expect(created.runtime.state).toMatchObject({
      status: 'waiting-activity',
      pendingActivity: {
        type: 'observer/compare',
        input: { tolerance: 0.8 },
      },
    })

    await created.runtime.completeActivity(true)
    expect(created.runtime.state.variables).toMatchObject({
      accepted: true,
      lastTolerance: 0.8,
    })
  })

  it('preserves compiler diagnostics in a typed error', async () => {
    const promise = createAdvMarkdownRuntime({
      id: 'invalid-markdown-runtime',
      chapters: [{
        id: 'chapter-1',
        sourcePath: 'chapters/invalid.adv.md',
        content: '```yaml\ntype: activity\nuse: invalid\n```',
      }],
    })

    await expect(promise).rejects.toMatchObject({
      name: 'AdvMarkdownRuntimeError',
      code: 'ADV_MARKDOWN_RUNTIME_INVALID',
      diagnostics: [
        expect.objectContaining({
          code: 'ADV_RUNTIME_INVALID_ACTIVITY',
          source: expect.objectContaining({ file: 'chapters/invalid.adv.md' }),
        }),
      ],
    })
  })

  it('reports unknown plugin capabilities before the runtime starts', async () => {
    const incompletePlugin = defineAdvPlugin({
      name: 'observer',
      version: '1.0.0',
    })
    const promise = createAdvMarkdownRuntime({
      id: 'unknown-capability',
      requiredPlugins: { observer: '1.0.0' },
      plugins: [incompletePlugin],
      chapters: [{
        id: 'chapter-1',
        content: '```yaml\ntype: activity\nuse: observer/compare\n```',
      }],
    })

    await expect(promise).rejects.toBeInstanceOf(AdvMarkdownRuntimeError)
    await expect(promise).rejects.toMatchObject({
      diagnostics: [
        expect.objectContaining({
          code: 'ADV_RUNTIME_UNKNOWN_NODE',
          address: { chapterId: 'chapter-1', nodeId: 'node-0' },
        }),
      ],
    })
  })
})
