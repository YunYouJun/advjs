import type { MarkdownParser } from '../src'
import { describe, expect, it } from 'vitest'
import { extractCharacterRefs, mdRender, parseAst, remarkMarkdownParser, stringifyDialogue } from '../src'

describe('advScript inline text', () => {
  it.each(['\n', '  \r\n', '\\\r'])('keeps a physical break %j after the speaker and between lines', async (eol) => {
    const source = ['\uFEFF@向导（微笑）', '欢迎**回来**', '第二行'].join(eol)
    const { children } = await parseAst(source)
    expect(children).toMatchObject([{
      type: 'dialog',
      character: { name: '向导', status: '微笑' },
      children: [{ type: 'text', value: '欢迎回来' }, { type: 'break', value: '\n' }, { type: 'text', value: '第二行' }],
      position: { start: { offset: 1 }, end: { offset: source.length } },
    }])
  })

  it('keeps all plain paragraph fragments, inline formatting and image labels', async () => {
    const { children } = await parseAst('甲**乙**丙  \n[丁](url)![月亮](moon.png)戊\n\n**开头**和结尾')
    expect(children).toMatchObject([
      { type: 'text', value: '甲乙丙\n丁月亮戊' },
      { type: 'text', value: '开头和结尾' },
    ])
  })

  it.each(['&#10;', '&#x0a;', '&NewLine;'])('separates literal %s from authored lines, even inside formatting', async (entity) => {
    const text = [
      `@guide${entity}欢迎`,
      '',
      `@guide${entity}伪角色\n继续`,
      '',
      `@guide\nA${entity}\n**B${entity}C**\n结束`,
      '',
      `> A${entity}\r\n> B&amp;C\n> 最后`,
    ].join('\n')
    expect((await parseAst(text)).children).toMatchObject([
      { type: 'text', value: '@guide\n欢迎' },
      { type: 'text', value: '@guide\n伪角色\n继续' },
      { type: 'dialog', children: [{ value: 'A\n' }, { type: 'break' }, { value: 'B\nC' }, { type: 'break' }, { value: '结束' }] },
      { type: 'narration', children: ['A\n', 'B&C', '最后'] },
    ])
  })

  it.each([
    ['> A&#10;\r\n> B&amp;C\n> 最后', '> A&#10;\n> B&amp;C\n> 最后'],
    ['@向导\r\nA&#10;  \r\nB&amp;C', '@向导\nA&#10;\nB&amp;C'],
    ['> \\&#10;\n> \\*字面量\\*', '> &amp;#10;\n> \\*字面量\\*'],
  ])('writes the same authored lines back for %j', async (source, expected) => {
    const [node] = (await parseAst(source)).children
    if (node.type !== 'dialog' && node.type !== 'narration')
      throw new Error('Expected a spoken passage')
    const written = stringifyDialogue(node)
    expect(written).toBe(expected)
    const children = node.type === 'dialog'
      ? node.children.map(part => ({ type: part.type, value: 'value' in part ? part.value : undefined }))
      : node.children
    expect((await parseAst(written)).children).toMatchObject([{ type: node.type, children }])
  })

  it('keeps entity whitespace around source lines and a final voice marker', async () => {
    const marker = ' {#line_019d137e-7abc-7000-8000-000000000001}'
    const source = `@向导\n&#32;起点&#32;&#32;\n&#9;结尾&#32;${marker}`
    const [node] = (await parseAst(source)).children
    if (node.type !== 'dialog')
      throw new Error('Expected dialogue')
    expect(node.children.map(part => 'value' in part ? part.value : undefined)).toEqual([' 起点  ', '\n', '\t结尾 '])
    expect((await parseAst(stringifyDialogue(node))).children).toMatchObject([{ lineId: node.lineId, children: node.children.map(part => ({ type: part.type, value: 'value' in part ? part.value : undefined })) }])
  })

  it('preserves escaped glossary keys independently of their decoded display labels', async () => {
    const glossary = '[^A\\]B]: 括号\n\n[^A&amp;B]: 符号\n\n[^A&#10;B]: 换行'
    const source = '@向导\n看[^A\\]B][^A&amp;B][^A&#10;B]'
    const [node] = (await parseAst(`\uFEFF${source.replace('\n', '\r\n')}`, glossary)).children
    if (node.type !== 'dialog')
      throw new Error('Expected dialogue')
    expect(stringifyDialogue(node)).toBe(source)
    expect((await parseAst(stringifyDialogue(node), glossary)).children).toMatchObject([{
      children: [
        { value: '看' },
        { identifier: 'a\\]b', value: '[A]B]', definition: '括号' },
        { identifier: 'a&amp;b', value: '[A&B]', definition: '符号' },
        { identifier: 'a&#10;b', value: '[A\nB]', definition: '换行' },
      ],
    }])
  })

  it('keeps source lines beside automatic links, including links created from decoded text', async () => {
    const source = '> A&#10;www.example.com\r\n> B&#10;hello@example.com\r\n> C'
    const [node] = (await parseAst(source)).children
    expect(node).toMatchObject({ type: 'narration', children: ['A\nwww.example.com', 'B\nhello@example.com', 'C'] })
    if (node.type === 'narration')
      expect((await parseAst(stringifyDialogue(node))).children[0]).toMatchObject({ children: node.children })
  })

  it('requests explicit breaks from an adapter for both initial and glossary parses, leaving HTML alone', async () => {
    const modes: boolean[] = []
    const parser: MarkdownParser = {
      parse(source, options) {
        if (source.includes('@甲'))
          modes.push(Boolean(options?.breaks))
        return remarkMarkdownParser.parse(source, options)
      },
    }
    const source = '@甲\nA&#10;\nB[^Sky]'
    expect((await parseAst(source, '[^Sky]: 天空', parser)).children[0]).toMatchObject({
      type: 'dialog',
      children: [{ value: 'A\n' }, { type: 'break' }, { value: 'B' }, { definition: '天空' }],
    })
    expect(await mdRender('@甲\nA', parser)).toBe('<p>@甲\nA</p>')
    expect(modes).toEqual([true, true, false])
  })

  it('avoids converting literal URLs and numbering into new Markdown syntax on write', async () => {
    const children = ['1.', '2)', 'https://a.b/?a&b=1*', 'WWW.example.com&#10;', 'mail@example.com&']
    const source = stringifyDialogue({ type: 'narration', children })
    expect((await parseAst(source)).children).toMatchObject([{ type: 'narration', children }])
    const [node] = (await parseAst('@向导\n&#58;---')).children
    if (node.type !== 'dialog')
      throw new Error('Expected dialogue')
    expect((await parseAst(stringifyDialogue(node))).children).toMatchObject([{ type: 'dialog', children: [{ value: ':---' }] }])
  })

  it('keeps line breaks in link labels while leaving code, YAML and image buffers alone', async () => {
    const source = '---\ntitle: 测试\n---\n\n@甲\n[甲&#10;\n乙](url)\n`a\nb`![a\nb](image)'
    expect((await parseAst(source)).children).toMatchObject([{
      type: 'dialog',
      children: [{ value: '甲\n' }, { type: 'break' }, { value: '乙' }, { type: 'break' }, { value: 'a\nba\nb' }],
    }])
  })

  it('agrees with character validation on nested status descriptions and a backslash break', async () => {
    const source = '@周朴园（汗涔涔（形容汗水不断地下流。）地）\\\r\n哦。\n\n@向导&#10;单行'
    expect(extractCharacterRefs(source)).toEqual(['周朴园'])
    expect((await parseAst(source)).children).toMatchObject([
      { type: 'dialog', character: { name: '周朴园', status: '汗涔涔（形容汗水不断地下流。）地' } },
      { type: 'text', value: '@向导\n单行' },
    ])
  })

  it('accepts explicit break nodes from an adapter without changing HTML or inline code', async () => {
    const source = '@向导\nA&#10;\nB'
    const explicit = await parseAst(source, '', {
      parse: () => ({
        type: 'root',
        children: [{
          type: 'paragraph',
          position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 3, column: 2, offset: source.length } },
          children: [
            { type: 'text', value: '@向导' },
            { type: 'break' },
            { type: 'text', value: 'A\n', position: { start: { line: 2, column: 1 }, end: { line: 2, column: 7 } } },
            { type: 'break', position: { start: { line: 2, column: 7, offset: 10 }, end: { line: 3, column: 1, offset: 11 } } },
            { type: 'text', value: 'B' },
          ],
        }],
      }),
    })
    expect(explicit.children[0]).toMatchObject({ type: 'dialog', children: [{ value: 'A\n' }, { type: 'break' }, { value: 'B' }] })
    expect((await parseAst(source)).children[0]).toMatchObject(explicit.children[0])
    expect(await mdRender('甲\n乙  \n丙')).toBe('<p>甲\n乙<br>\n丙</p>')
    expect((await parseAst('@向导\n`&#10;`')).children).toMatchObject([{ type: 'dialog', children: [{ value: '&#10;' }] }])
  })

  it('maps each physical break back to the exact original UTF-16 span after entities and glossary batching', async () => {
    const source = '\uFEFF@向导\r\n🌙&#10;\r\n看[^sky]  \r**蓝**\\\n最后'
    const [dialog] = (await parseAst(source, '[^sky]: 天空')).children
    if (dialog.type !== 'dialog')
      throw new Error('Expected dialogue')
    const breaks = dialog.children.filter(child => child.type === 'break')
    expect(breaks.map(({ position }) => position && [
      position.start.line,
      position.start.column,
      source.slice(position.start.offset, position.end.offset),
    ])).toEqual([[2, 8, '\r\n'], [3, 8, '  \r'], [4, 6, '\\\n']])
  })

  it('keeps deliberately blank quote lines separate from newlines within a text value', async () => {
    const source = '> A&#10;\r\n>\r\n> B'
    const [node] = (await parseAst(source)).children
    expect(node).toMatchObject({ type: 'narration', children: ['A\n', '', 'B'] })
    if (node.type === 'narration')
      expect(stringifyDialogue(node)).toBe('> A&#10;\n> \n> B')
  })
})
