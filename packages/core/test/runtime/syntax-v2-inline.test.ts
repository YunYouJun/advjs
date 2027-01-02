import { createAdvRuntime } from '@advjs/runtime'
import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram, createMarkdownCompiler, migrateStoryText } from '../../src/compiler'
import { validateFlowChapter } from '../../src/compiler/flow-validation'
import { createAdvMarkdownRuntime } from '../../src/runtime/markdown'

describe('syntax: 2 compiler and migration integration', () => {
  it('compiles canonical plain text offsets with marks and cues without bumping schemaVersion', async () => {
    const source = {
      id: 'inline-v2',
      chapters: [{
        id: 'one',
        content: `---\nsyntax: 2\n---\n\n@小云\n**你好**，{星海|せいかい}{wait:400}{speed:fast}！\n\n> {muted:轻声}独白`,
      }],
    }
    const result = await compileMarkdownProgram(source)
    expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const program = result.program!
    expect(program.schemaVersion).toBe(2)

    const dialog = program.chapters.one.nodes['node-0']
    expect(dialog.data?.text).toBe('你好，星海！')
    expect(dialog.data?.marks).toEqual([
      { type: 'strong', start: 0, end: 2 },
      { type: 'ruby', start: 3, end: 5, annotation: 'せいかい' },
    ])
    expect(dialog.data?.cues).toEqual([
      { type: 'wait', at: 5, durationMs: 400 },
      { type: 'speed', at: 5, rate: 'fast' },
    ])

    const narration = program.chapters.one.nodes['node-1']
    expect(narration.data?.text).toBe('轻声独白')
    expect(narration.data?.marks).toEqual([
      { type: 'tone', role: 'muted', start: 0, end: 2 },
    ])
  })

  it('rejects cue-only nodes and excessive cue count or wait totals', async () => {
    const cueOnly = await compileMarkdownProgram({
      id: 'cue-only',
      syntaxVersion: 2,
      chapters: [{ id: 'one', content: '@小云\n{wait:200}' }],
    })
    expect(cueOnly.diagnostics.some(d => d.code === 'ADV_RUNTIME_INVALID_INLINE_DIRECTIVE')).toBe(true)

    const tooMuchWait = await compileMarkdownProgram({
      id: 'too-much-wait',
      syntaxVersion: 2,
      chapters: [{ id: 'one', content: '@小云\n开场{wait:5000}中段{wait:5000}尾声{wait:5000}再等{wait:100}' }],
    })
    expect(tooMuchWait.diagnostics.some(d => d.code === 'ADV_RUNTIME_INVALID_INLINE_DIRECTIVE')).toBe(true)
  })

  it('matches fresh compile during incremental editing with syntax: 2', async () => {
    const session = createMarkdownCompiler()
    const base = { id: 'session-v2', syntaxVersion: 2 as const, chapters: [{ id: 'one', content: '@小云\n初始文本' }] }
    await session.compile(base)
    const edited = { id: 'session-v2', syntaxVersion: 2 as const, chapters: [{ id: 'one', content: '@小云\n**加粗**文本 {wait:200}' }] }
    const fromSession = await session.compile(edited)
    const fresh = await compileMarkdownProgram(edited)
    expect(fromSession.program).toEqual(fresh.program)
  })

  it('migrates marks and cues alongside editorial text revisions when glossary is absent', async () => {
    const previous = (await compileMarkdownProgram({
      id: 'migrate-v2',
      syntaxVersion: 2,
      chapters: [{ id: 'one', content: '@小云\n你好世界' }],
    })).program!
    const current = (await compileMarkdownProgram({
      id: 'migrate-v2',
      syntaxVersion: 2,
      chapters: [{ id: 'one', content: '@小云\n**你好**世界{wait:300}' }],
    })).program!

    const runtime = createAdvRuntime({ program: previous, now: () => 1 })
    await runtime.start()
    const snapshot = runtime.snapshot()

    const { backup, migrated } = await migrateStoryText(snapshot, previous, current)
    expect(backup.program.hash).toBe(previous.hash)
    expect(migrated.program.hash).toBe(current.hash)

    const nextRuntime = createAdvRuntime({ program: current, now: () => 1 })
    nextRuntime.restore(migrated)
    expect(nextRuntime.current?.data?.text).toBe('你好世界')
    expect(nextRuntime.current?.data?.marks).toEqual([{ type: 'strong', start: 0, end: 2 }])
    expect(nextRuntime.current?.data?.cues).toEqual([{ type: 'wait', at: 4, durationMs: 300 }])
  })

  it('forwards syntaxVersion in createAdvMarkdownRuntime, keeps reading diagnostic source path, and allows reading in Flow stage nodes', async () => {
    const { runtime } = await createAdvMarkdownRuntime({
      id: 'rt-v2',
      syntaxVersion: 2,
      chapters: [{ id: 'one', content: '@小云\n**加粗**{wait:100}' }],
      now: () => 1,
    })
    await runtime.start()
    expect(runtime.current?.data?.text).toBe('加粗')
    expect(runtime.current?.data?.cues).toEqual([{ type: 'wait', at: 2, durationMs: 100 }])

    const badReading = await compileMarkdownProgram({
      id: 'bad-reading-source',
      chapters: [{
        id: 'chapter_two',
        sourcePath: 'adv/chapters/02-letter.adv.md',
        content: '---\nreading:\n  mode: nvl\n  surface: tree\n---\n\n> 正文',
      }],
    })
    const diag = badReading.diagnostics.find(d => d.code === 'ADV_RUNTIME_INVALID_READING')
    expect(diag?.source?.file).toBe('adv/chapters/02-letter.adv.md')

    const flowDiagnostics: Parameters<typeof validateFlowChapter>[1] = []
    expect(validateFlowChapter({
      id: 'flow-nvl',
      title: 'Flow NVL',
      nodes: [
        { id: 'n1', type: 'stage', operations: [{ type: 'reading', mode: 'nvl' }] },
      ],
    }, flowDiagnostics)).toBe(true)
    expect(flowDiagnostics).toEqual([])
  })
})
