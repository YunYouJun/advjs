import type { MarkdownProgramSource } from '../../src/compiler'
import { remarkMarkdownParser } from '@advjs/parser'
import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram, createMarkdownCompiler } from '../../src/compiler'
import { compileAuthoringProgram } from '../../src/project/authoring'
import { compileProject } from '../../src/project/compile'
import { createProjectGameConfig } from '../../src/project/runtime-config'
import { validateProjectContent } from '../../src/project/validation'
import { createAdvMarkdownRuntime } from '../../src/runtime/markdown'

function story(): MarkdownProgramSource {
  return {
    id: 'preview',
    chapters: [
      { id: 'one', sourcePath: 'one.adv.md', content: '# 起点 {#start}\n\n- [出发](two#arrival)' },
      { id: 'two', sourcePath: 'two.adv.md', content: '# 到达 {#arrival}\n\n@向导\n你好' },
    ],
  }
}

describe('markdown compiler sessions', () => {
  it('reuses unchanged AdvASTs and links every revision against its current destinations', async () => {
    const compiler = createMarkdownCompiler()
    const input = story()
    const initial = await compiler.compile(input)
    expect(initial.program).toBeDefined()
    expect(compiler.stats()).toEqual({ parsed: 2, reused: 0, cached: 2 })

    input.chapters[1].content = '# 终点 {#end-point}'
    const broken = await compiler.compile(input)
    expect(compiler.stats()).toEqual({ parsed: 1, reused: 1, cached: 2 })
    expect(broken.program).toBeUndefined()
    expect(broken.diagnostics[0].source?.file).toBe('one.adv.md')
    expect(broken).toEqual(await compileMarkdownProgram(input))

    input.chapters[1].content = '# 终点 {#arrival}'
    expect(await compiler.compile(input)).toEqual(await compileMarkdownProgram(input))
    expect(compiler.stats()).toEqual({ parsed: 1, reused: 1, cached: 2 })
  })

  it('reuses equivalent text but rebuilds file locations and resolves speakers on every call', async () => {
    const input = story()
    const compiler = createMarkdownCompiler()
    const first = await compiler.compile(input)
    first.program!.chapters.two.nodes['node-1'].data!.text = '污染'
    const chapter = input.chapters[1]
    chapter.content = `\uFEFF${chapter.content.replaceAll('\n', '\r\n')}`
    chapter.sourcePath = 'moved.adv.md'
    input.resources = { speakers: { 向导: 'guide' } }
    const changed = await compiler.compile(input)
    expect(changed).toEqual(await compileMarkdownProgram(input))
    expect(compiler.stats()).toEqual({ parsed: 0, reused: 2, cached: 2 })
    expect(changed.sourceMap?.['two#node-1']).toMatchObject({ file: chapter.sourcePath, line: 3, endLine: 4 })
    expect(changed.program?.chapters.two.nodes['node-1'].data).toMatchObject({ speakerId: 'guide', text: '你好' })
  })

  it('isolates syntax adapters and invalidates shared definitions without retaining deleted chapters', async () => {
    const compiler = createMarkdownCompiler({
      parser: { parse: source => remarkMarkdownParser.parse(source.replaceAll('蓝色', '金色')) },
    })
    const input = story()
    input.chapters[1].content += '[^sky]'
    input.glossary = '[^sky]: 蓝色\n'
    const color = (await compiler.compile(input)).program!.chapters.two.nodes['node-1'].data
    expect(color?.glossary).toMatchObject([{ definition: '金色' }])
    expect((await compileMarkdownProgram(input)).program!.chapters.two.nodes['node-1'].data?.glossary)
      .toMatchObject([{ definition: '蓝色' }])
    input.glossary = '\uFEFF[^sky]: 蓝色\r\n'
    await compiler.compile(input)
    expect(compiler.stats().reused).toBe(2)
    input.glossary = '[^sky]: 绿色'
    expect(await compiler.compile(input)).toEqual(await compileMarkdownProgram(input))
    expect(compiler.stats().parsed).toBe(2)
    input.chapters.shift()
    await compiler.compile(input)
    expect(compiler.stats()).toEqual({ parsed: 0, reused: 1, cached: 1 })
    input.id = 'other'
    await compiler.compile(input)
    expect(compiler.stats()).toEqual({ parsed: 1, reused: 0, cached: 1 })
  })

  it('does not publish stale or failed parses after a new revision or clear', async () => {
    const compiler = createMarkdownCompiler()
    const current = story()
    current.chapters.shift()
    await Promise.all([compiler.compile(story()), compiler.compile(current)])
    expect(compiler.stats()).toEqual({ parsed: 1, reused: 0, cached: 1 })
    const inFlight = compiler.compile(current)
    compiler.clear()
    await inFlight
    expect(compiler.stats()).toEqual({ parsed: 0, reused: 0, cached: 0 })
    current.chapters[0].content += ' {#line_bad}'
    expect((await compiler.compile(current)).diagnostics[0].code).toBe('ADV_RUNTIME_INVALID_LINE_ID')
    expect(compiler.stats().cached).toBe(0)
    current.chapters[0].content = '# 恢复'
    expect((await compiler.compile(current)).program).toBeDefined()
    expect(compiler.stats().parsed).toBe(1)
  })

  it('returns a detached preview of a parsed chapter even when linking fails elsewhere', async () => {
    const compiler = createMarkdownCompiler()
    const input = story()
    input.chapters[1].content = '\uFEFF# 终点\r\n\r\n再见'
    const broken = await compiler.compile(input)
    expect(broken.program).toBeUndefined()
    const preview = compiler.readChapter('two')!
    expect(preview.content).toBe('# 终点\n\n再见')
    expect(preview.ast.children).toHaveLength(2)
    preview.ast.children.length = 0
    expect(compiler.readChapter('two')?.ast.children).toHaveLength(2)
    input.chapters.shift()
    expect(await compiler.compile(input)).toEqual(await compileMarkdownProgram(input))
    expect(compiler.readChapter('one')).toBeUndefined()
    compiler.clear()
    expect(compiler.readChapter('two')).toBeUndefined()
  })

  it('prefers the current chapter buffer when file metadata still describes an earlier revision', async () => {
    const input = story()
    input.chapters[1].sourceFiles = [{ path: 'previous.adv.md', content: '前一版' }]
    const result = await createMarkdownCompiler().compile(input)
    expect(result.program).toBeDefined()
    expect(result.sourceMap?.['two#arrival']?.file).toBe('two.adv.md')
  })

  it('builds authoring rows and diagnostics from the same parse used for the program', async () => {
    const parsed: string[] = []
    const markdownCompiler = createMarkdownCompiler({
      parser: {
        parse(source) {
          parsed.push(source)
          return remarkMarkdownParser.parse(source)
        },
      },
    })
    const chapters = story().chapters.map(chapter => ({ file: chapter.sourcePath!, content: chapter.content }))
    const result = await compileAuthoringProgram({ chapters, markdownCompiler })
    expect(parsed).toEqual(chapters.map(chapter => chapter.content))
    expect(result.rows).toContainEqual(expect.objectContaining({
      nodeId: 'arrival',
      source: { file: 'two.adv.md', line: 1, column: 1 },
    }))
    const override = { file: 'two.adv.md', content: '\uFEFF# 目的地 {#arrival}\r\n\r\n@向导\r\n你好 {#line_bad}' }
    const invalid = await compileAuthoringProgram({ chapters, override, markdownCompiler })
    expect(invalid.rows).toEqual([])
    expect(invalid.diagnostics).toMatchObject([{
      code: 'ADV_STUDIO_RUNTIME_PARSE_FAILED',
      source: { file: override.file, line: 3, column: 1 },
    }])
    expect(parsed).toHaveLength(3)
    expect(markdownCompiler.stats()).toEqual({ parsed: 1, reused: 1, cached: 1 })
  })

  it('uses the supplied compiler for projects and the Markdown runtime without affecting one-shot compilation', async () => {
    const markdownCompiler = createMarkdownCompiler({
      parser: { parse: source => remarkMarkdownParser.parse(source.replace('你好', '再见')) },
    })
    const files = {
      'adv.config.json': '{"format":"adv-md","root":"adv"}',
      'adv/chapters/intro.adv.md': '你好',
    }
    const project = await compileProject({ files }, { markdownCompiler })
    expect(project.project?.program?.chapters.intro.nodes['node-0'].data?.text).toBe('再见')
    expect((await compileProject({ files })).project?.program?.chapters.intro.nodes['node-0'].data?.text).toBe('你好')
    const input = story()
    const compiled = await compileMarkdownProgram(input, markdownCompiler)
    const { runtime } = await createAdvMarkdownRuntime({ ...input, markdownCompiler })
    expect(runtime.snapshot().program.hash).toBe(compiled.program?.hash)
    expect(markdownCompiler.stats().reused).toBe(2)
  })

  it('uses the same definition syntax for compilation and removal of unpublished author notes', async () => {
    const markdownCompiler = createMarkdownCompiler({
      parser: { parse: text => remarkMarkdownParser.parse(text.replaceAll('[~', '[^')) },
    })
    const files = {
      'adv.config.json': '{"format":"adv-md","root":"adv"}',
      'adv/chapters/intro.adv.md': '\uFEFFHello[^shared]\r\n\r\n[~unused]: private text',
      'adv/glossary.md': '\uFEFF[~shared]: welcome\r\n',
    }
    const result = await compileProject({ files }, { markdownCompiler })
    const game = createProjectGameConfig(result, files, markdownCompiler.parser)
    const node = game.chapters[0].nodes[0]
    const content = node.type === 'fountain' ? decodeURIComponent(node.src.split(',')[1]) : ''
    expect(content).not.toContain('private text')
    expect(content).toContain('Hello')
    expect(content).toContain('welcome')
    const rebuilt = await markdownCompiler.compile({ id: 'preview', chapters: [{ id: 'intro', title: 'intro', content }] })
    expect(rebuilt.program?.chapters.intro).toEqual(result.project.program?.chapters.intro)
  })

  it('shares syntax diagnostics and the active adapter between validation and authoring', async () => {
    const markdownCompiler = createMarkdownCompiler({
      parser: {
        parse(source) {
          if (source.includes('invalid'))
            throw new SyntaxError('Unsupported syntax')
          return remarkMarkdownParser.parse(source)
        },
      },
    })
    const chapters = [{ file: 'one.adv.md', content: 'First' }, { file: 'two.adv.md', content: 'invalid' }]
    const input = { chapters, markdownCompiler, characters: [], scenes: [], audios: [] }
    const result = await validateProjectContent(input)
    expect(result.issues).toContainEqual(expect.objectContaining({ category: 'syntax', file: 'two.adv.md', message: 'Unsupported syntax' }))
    chapters[1].content = 'Second'
    expect((await compileAuthoringProgram(input)).diagnostics).toEqual([])
    expect(markdownCompiler.stats()).toMatchObject({ parsed: 1, reused: 1 })
    expect((await validateProjectContent(input)).passed).toBe(true)
    expect(markdownCompiler.stats()).toMatchObject({ parsed: 0, reused: 2 })
  })

  it('refreshes mutable resources, entry targets and diagnostic locations without retaining caller mutations', async () => {
    const session = createMarkdownCompiler()
    const input = story()
    input.chapters[0].content = '@向导\n你好\n\n- [出发](two)'
    const speakers = { 向导: 'guide' }
    input.resources = { speakers }
    const initial = await session.compile(input)
    initial.program!.chapters.one.nodes['node-0'].data!.text = '外部修改'
    initial.sourceMap!['one#node-0'].line = 999

    speakers.向导 = 'navigator'
    input.chapters[1].content = '# 新入口 {#changed}'
    input.chapters[0].title = '改名'
    const changed = await session.compile(input)
    expect(changed).toEqual(await compileMarkdownProgram(input))
    expect(changed.program?.chapters.one.nodes['node-0'].data?.speakerId).toBe('navigator')
    expect(changed.program?.hash).not.toBe(initial.program?.hash)
    input.chapters.pop()
    const broken = await session.compile(input)
    expect(broken.diagnostics[0].code).toBe('ADV_RUNTIME_UNKNOWN_TARGET')
    broken.diagnostics[0].source!.line = 999
    expect(await session.compile(input)).toEqual(await compileMarkdownProgram(input))
  })

  it('hashes numeric chapter IDs, nested plugin data and reordered keys exactly like one-shot compilation', async () => {
    const compiler = createMarkdownCompiler()
    const source: MarkdownProgramSource = {
      id: '引号"🌙',
      requiredPlugins: { sky: '1.0.0', character: '2.0.0' },
      chapters: [
        { id: '10', content: '@向导\n第一行\n第二行' },
        { id: '2', content: '@小云\n下一句' },
        { id: 'x', content: ['```yaml', 'type: activity', 'use: sky/show', 'input:', '  z: [3, 1]', '  a: { y: true, x: null }', '```'].join('\n') },
      ],
    }
    const first = await compiler.compile(source)
    expect(first.program).toBeDefined()
    expect(first).toEqual(await compileMarkdownProgram(source))
    source.requiredPlugins = { character: '2.0.0', sky: '1.0.0' }
    expect((await compiler.compile(source)).program?.hash).toBe(first.program?.hash)
    source.chapters[0].content += '！'
    const edited = await compiler.compile(source)
    expect(edited).toEqual(await compileMarkdownProgram(source))
    expect(edited.program?.hash).not.toBe(first.program?.hash)
  })
})
