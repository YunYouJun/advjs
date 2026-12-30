import { parseAst, stringifyDialogue } from '@advjs/parser'
import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram, createMarkdownCompiler } from '../../src/compiler'

const lineId = 'line_019d137e-7abc-7000-8000-000000000001'
const glossary = '[^sky]: 蓝色  \r\n    天空'

describe('compiled inline passages', () => {
  it('preserves visible offsets, glossary line endings and one voice identity through a rewrite', async () => {
    const content = `\uFEFF@向导  \r\n🌙&#10;  \n**看**[^Sky]\r结尾&#10; {#${lineId}}`
    const session = createMarkdownCompiler()
    const source = { id: 'inline', glossary, chapters: [{ id: 'one', content }] }
    const first = await session.compile(source)
    expect(first.diagnostics).toEqual([])
    expect(first.program?.chapters.one.order).toEqual(['node-0', 'end'])
    expect(first.program?.chapters.one.nodes['node-0'].data).toMatchObject({
      lineId,
      text: '🌙\n\n看[Sky]\n结尾\n',
      glossary: [{ identifier: 'sky', label: '[Sky]', definition: '蓝色\n天空', start: 5, end: 10 }],
    })
    const [node] = (await parseAst(content, glossary)).children
    if (node.type !== 'dialog')
      throw new Error('Expected dialogue')
    const rewritten = stringifyDialogue(node)
    const again = { ...source, chapters: [{ id: 'one', content: rewritten }] }
    expect((await session.compile(again)).program).toEqual(first.program)
    expect((await compileMarkdownProgram(again)).program).toEqual(first.program)
  })

  it('matches a fresh compilation and every original range after successive local and structural edits', async () => {
    const session = createMarkdownCompiler()
    const suffix = '\n\n- [看星星](#start)\n- 休息\n\n@小云\n看[^sky]\n\n> 夜色降临'
    for (const line of ['初稿', '🌙 **抬头**看&#10;星星', '短', `明天 {#${lineId}}`, '新的一行\n继续', '[参考][link]', '发现[^sky]', '结尾 {#line_bad}', '恢复']) {
      const content = `# 起点 {#start}\n\n@向导\n${line}${suffix}\n\n[link]: ./notes`
      const source = { id: 'edits', glossary, chapters: [{ id: 'one', content }] }
      const result = await session.compile(source)
      expect(result).toEqual(await compileMarkdownProgram(source))
      if (line.endsWith('{#line_bad}')) {
        expect(result.diagnostics[0]).toMatchObject({ code: 'ADV_RUNTIME_INVALID_LINE_ID', source: { line: 3 } })
        expect(session.readChapter('one')).toBeUndefined()
      }
      else {
        expect(session.readChapter('one')).toEqual({ content, ast: await parseAst(content, glossary) })
      }
    }
  })
})
