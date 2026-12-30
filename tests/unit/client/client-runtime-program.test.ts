import type { AdvChapter } from '@advjs/types'
import { createMarkdownCompiler } from '@advjs/core'
import { describe, expect, it } from 'vitest'
import { compileClientRuntimeProgram } from '../../../packages/client/runtime/program'

describe('client runtime program compiler', () => {
  it('normalizes each fetched file before joining and maps cached dialogue back to its current file', async () => {
    const markdownCompiler = createMarkdownCompiler()
    const compile = (file: string, intro: string, second: string) => compileClientRuntimeProgram({
      id: 'browser',
      chapters: [{
        id: 'one',
        title: 'One',
        nodes: [{ id: 'a', type: 'fountain', src: 'a.md' }, { id: 'b', type: 'fountain', src: file }],
      }],
      fetcher: async url => ({ ok: true, status: 200, text: async () => url === 'a.md' ? intro : second }),
      markdownCompiler,
      glossary: '\uFEFF[^term]: 说明\r\n',
    })
    const clean = await compile('b.md', '前言\n', '@云\n你好[^term]\n世界')
    const mixed = await compile('new.md', '\uFEFF前言\r', '\uFEFF@云\r\n你好[^term]\r世界')
    expect(mixed.diagnostics).toEqual([])
    expect(mixed.program).toEqual(clean.program)
    expect(mixed.program?.chapters.one.nodes['node-1'].data).toMatchObject({ text: '你好[term]\n世界', glossary: [{ definition: '说明' }] })
    expect(mixed.sourceMap?.['one#node-1']).toMatchObject({ file: 'new.md', line: 1, endLine: 3 })
    expect(markdownCompiler.stats()).toEqual({ parsed: 0, reused: 1, cached: 1 })
  })

  it('fetches every Fountain chapter and links one browser program', async () => {
    const sources: Record<string, string> = {
      '/one.adv.md': ['## Start {#start}', '', '- [Go](chapter-2#result)'].join('\n'),
      '/two.adv.md': ['## Result {#result}', '', '完成。'].join('\n'),
    }
    const chapters: AdvChapter[] = [
      { id: 'chapter-1', title: 'One', nodes: [{ id: 'one', type: 'fountain', src: '/one.adv.md' }] },
      { id: 'chapter-2', title: 'Two', nodes: [{ id: 'two', type: 'fountain', src: '/two.adv.md' }] },
    ]

    const result = await compileClientRuntimeProgram({
      id: 'browser',
      chapters,
      fetcher: async url => ({
        ok: true,
        status: 200,
        text: async () => sources[url],
      }),
    })

    expect(result.diagnostics).toEqual([])
    expect(result.program?.chapters['chapter-1'].nodes['node-1'].data?.options).toEqual([{
      id: 'choice-1',
      label: 'Go',
      target: { chapterId: 'chapter-2', nodeId: 'result' },
    }])
  })

  it('uses the same core Flow compiler for Flow projects', async () => {
    const result = await compileClientRuntimeProgram({
      id: 'flow-browser',
      chapters: [{
        id: 'chapter-1',
        title: 'Flow',
        nodes: [
          { id: 'start', type: 'start', next: 'dialogues' },
          { id: 'dialogues', type: 'dialogues', dialogues: [{ speakerId: 'me', text: 'Hello' }] },
        ],
      }],
      fetcher: async () => {
        throw new Error('Flow projects must not fetch Markdown')
      },
    })

    expect(result.diagnostics).toEqual([])
    expect(result.program?.chapters['chapter-1'].nodes.dialogues).toMatchObject({
      kind: 'dialog',
      data: { character: 'me', text: 'Hello' },
    })
  })

  it('starts a built Flow chapter from startNodeId instead of array order', async () => {
    const result = await compileClientRuntimeProgram({
      id: 'ordered-flow-browser',
      chapters: [{
        id: 'chapter-1',
        title: 'Flow',
        startNodeId: 'start',
        nodes: [
          { id: 'out-of-order', type: 'dialogues', dialogues: [{ text: 'Not the entry' }] },
          { id: 'start', type: 'start', next: 'dialogues' },
          { id: 'dialogues', type: 'dialogues', dialogues: [{ text: 'The entry path' }] },
        ],
      }],
    })

    expect(result.diagnostics).toEqual([])
    expect(result.program?.entry).toEqual({ chapterId: 'chapter-1', nodeId: 'start' })
    expect(result.program?.chapters['chapter-1'].entry).toBe('start')
  })

  it('returns a source diagnostic for failed chapter fetches', async () => {
    const result = await compileClientRuntimeProgram({
      id: 'failed-browser',
      chapters: [{
        id: 'chapter-1',
        title: 'Missing',
        nodes: [{ id: 'missing', type: 'fountain', src: '/missing.adv.md' }],
      }],
      fetcher: async () => ({ ok: false, status: 404, text: async () => '' }),
    })

    expect(result.program).toBeUndefined()
    expect(result.diagnostics).toEqual([{
      code: 'ADV_RUNTIME_CHAPTER_FETCH_FAILED',
      severity: 'error',
      message: 'Failed to fetch /missing.adv.md: HTTP 404',
      source: { file: '/missing.adv.md' },
    }])
  })
})
