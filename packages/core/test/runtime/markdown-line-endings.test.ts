import type { RuntimeProgram } from '@advjs/runtime'
import { createAdvRuntime } from '@advjs/runtime'
import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram, hashRuntimeProgram, migrateMarkdownSnapshotLineEndings } from '../../src/compiler'

// Recorded with 23187ecc after start() and next(), before normalizing narration.
const crlfHash = 'e1ebc9b0a81934107355bddcfdc8706cce86f4ed945eb6bdf0e9fb2e29fb5bc5'
const lfHash = '19994cf9788de9e8da4d51089481aa49a196fd0ce24616b2d0e81555e9c87812'
const source = '@向导\n欢迎\n\n> 第一行\n> 第二行'
const stage = { background: '', audio: { bgm: null, ambience: {} }, cg: '', tachies: {} }
const saved = {
  schemaVersion: 4 as const,
  program: { id: 'eol', hash: crlfHash },
  createdAt: 1,
  state: {
    status: 'playing' as const,
    cursor: { chapterId: 'intro', nodeId: 'node-1' },
    variables: { score: 4 },
    stage,
    choices: [],
    visited: ['intro#node-0', 'intro#node-1'],
  },
  checkpoints: [{
    id: '1-1',
    createdAt: 1,
    state: {
      status: 'playing' as const,
      cursor: { chapterId: 'intro', nodeId: 'node-0' },
      variables: { score: 4 },
      stage,
      choices: 0,
      visited: 1,
    },
    routes: ['intro#node-0'],
  }],
}

async function compile(content = source) {
  const result = await compileMarkdownProgram({ id: 'eol', chapters: [{ id: 'intro', content }] })
  return result.program!
}

function legacy(program: RuntimeProgram) {
  const previous = structuredClone(program)
  previous.chapters.intro.nodes['node-1'].data!.text = '第一行\r\n第二行'
  previous.hash = crlfHash
  return previous
}

describe('markdown snapshot compatibility', () => {
  it('preserves the released LF program identity and restores without conversion on any checkout', async () => {
    for (const content of [source, `\uFEFF${source.replaceAll('\n', '\r\n')}`, source.replaceAll('\n', '\r')]) {
      const program = await compile(content)
      expect(program.hash).toBe(lfHash)
      const runtime = createAdvRuntime({ program })
      runtime.restore({ ...saved, program: { id: 'eol', hash: lfHash } })
      expect(runtime.state).toEqual(saved.state)
    }
  })

  it('requires an explicit migration for a legacy CRLF hash and preserves rewind and variables', async () => {
    const current = await compile()
    const previous = legacy(current)
    const runtime = createAdvRuntime({ program: current })
    expect(() => runtime.restore(saved)).toThrow('ADV_RUNTIME_SNAPSHOT_MISMATCH')
    const migrated = await migrateMarkdownSnapshotLineEndings(saved, previous, current)
    expect(migrated).toEqual({ ...saved, program: { id: 'eol', hash: lfHash } })
    expect(saved.program.hash).toBe(crlfHash)
    expect(previous).toEqual(legacy(current))
    runtime.restore(migrated)
    expect(runtime.state).toEqual(saved.state)
    expect(runtime.current?.data?.text).toBe('第一行\n第二行')
    runtime.back()
    expect(runtime.current?.data?.text).toBe('欢迎')
    runtime.forward()
    expect(runtime.state.variables.score).toBe(4)
  })

  it.each([2, 3])('retains v%i checkpoint encoding until the runtime saves again', async (schemaVersion) => {
    const { id, createdAt, state } = saved.checkpoints[0]
    const checkpoint = schemaVersion === 2 ? { ...state, visited: ['intro#node-0'], choices: [] } : state
    const snapshot = { ...saved, schemaVersion, checkpoints: [{ id, createdAt, state: checkpoint }] }
    const current = await compile()
    const migrated = await migrateMarkdownSnapshotLineEndings(snapshot, legacy(current), current)
    expect(migrated).toEqual({ ...snapshot, program: { id: 'eol', hash: lfHash } })
    const runtime = createAdvRuntime({ program: current })
    runtime.restore(migrated)
    expect(runtime.snapshot().schemaVersion).toBe(4)
    runtime.back()
    expect(runtime.current?.data?.text).toBe('欢迎')
    expect(runtime.state.variables).toEqual({ score: 4 })
  })

  it('recalculates UTF-16 glossary ranges and normalizes only displayed definition text', async () => {
    const current = await compile('第一段\n第二段[^n]\n\n[^n]: **line**\n    next')
    const previous = structuredClone(current)
    previous.hash = '8d829575b99f57eb8088932e97b3a7ccde94474f5677768bd174fc9a15fb7615'
    previous.chapters.intro.nodes['node-0'].data = {
      text: '第一段\r\n第二段[n]',
      glossary: [{
        identifier: 'n',
        label: '[n]',
        definition: 'line\r\nnext',
        definitionContent: [{ type: 'paragraph', children: [
          { type: 'strong', children: [{ type: 'text', value: 'line' }] },
          { type: 'text', value: '\r\nnext' },
        ] }],
        start: 8,
        end: 11,
      }],
    }
    const old = createAdvRuntime({ program: previous })
    await old.start()
    const runtime = createAdvRuntime({ program: current })
    runtime.restore(await migrateMarkdownSnapshotLineEndings(old.snapshot(), previous, current))
    expect(runtime.current?.data?.glossary).toMatchObject([{ start: 7, end: 10, definition: 'line\nnext' }])
  })

  it('recovers a pending multiline choice without changing its target', async () => {
    const current = await compile('- [选项\n  继续](#destination)\n\n# 目标 {#destination}')
    const previous = structuredClone(current)
    previous.hash = '138d102dabb38fccd17468abf896f69e85b296069c63807b06f25579885b283e'
    previous.chapters.intro.nodes['node-0'].data = {
      options: [{ id: 'choice-1', label: '选项\r\n继续', target: { chapterId: 'intro', nodeId: 'destination' } }],
    }
    const old = createAdvRuntime({ program: previous })
    await old.start()
    const runtime = createAdvRuntime({ program: current })
    runtime.restore(await migrateMarkdownSnapshotLineEndings(old.snapshot(), previous, current))
    expect(runtime.state.status).toBe('waiting-choice')
    await runtime.choose('choice-1')
    expect(runtime.state.visited).toContain('intro#destination')
  })

  it('rejects changed prose, invalid state, tampered program metadata and executable changes', async () => {
    const current = await compile()
    const previous = legacy(current)
    const changed = await compile(source.replace('欢迎', '再见'))
    const mismatch = { code: 'ADV_RUNTIME_SNAPSHOT_MISMATCH' }
    await expect(migrateMarkdownSnapshotLineEndings(saved, previous, changed)).rejects.toMatchObject(mismatch)
    await expect(migrateMarkdownSnapshotLineEndings(saved, previous, { ...changed, hash: lfHash })).rejects.toMatchObject(mismatch)
    await expect(migrateMarkdownSnapshotLineEndings(saved, { ...current, hash: crlfHash }, current)).rejects.toMatchObject(mismatch)
    await expect(migrateMarkdownSnapshotLineEndings({ ...saved, state: { ...saved.state, cursor: {} } }, previous, current))
      .rejects
      .toMatchObject({ code: 'ADV_RUNTIME_INVALID_SNAPSHOT' })

    const actionProgram = async (value: string) => {
      const { hash: _, ...body } = structuredClone(current)
      body.chapters.intro.nodes['node-0'].actions = [{ type: 'example/log', args: { text: value } }]
      return { ...body, hash: await hashRuntimeProgram(body) }
    }
    const oldAction = await actionProgram('a\r\nb')
    const newAction = await actionProgram('a\nb')
    const snapshot = { ...saved, program: { id: oldAction.id, hash: oldAction.hash } }
    await expect(migrateMarkdownSnapshotLineEndings(snapshot, oldAction, newAction)).rejects.toMatchObject(mismatch)
  })
})
