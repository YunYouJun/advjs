import type { MarkdownParser } from '@advjs/parser'
import { createMarkdownOffsetMapper, extractCharacterRefs, extractSceneRefs, mdParse, mdParseSync, mdRender, normalizeMarkdownSource, parseAst, projectGlossarySource, remarkMarkdownParser } from '@advjs/parser'
import { describe, expect, it } from 'vitest'

describe('advScript source coordinates', () => {
  it('maps diagnostic coordinates into a raw source or an LF textarea, preserving authored whitespace and inline BOMs', () => {
    const raw = '\uFEFF\uFEFF# 开始  \r\n\r🌧\t&amp;\uFEFF尾声\n'
    const normalized = '# 开始  \n\n🌧\t&amp;\uFEFF尾声\n'
    expect(normalizeMarkdownSource(raw)).toBe(normalized)
    expect(normalizeMarkdownSource(normalized)).toBe(normalized)
    for (const text of [raw, raw.replace(/\r\n?/g, '\n'), normalized]) {
      const offset = createMarkdownOffsetMapper(text)
      expect(offset(1, 1)).toBe(text.indexOf('#'))
      expect(offset(1, 300)).toBe(text.indexOf('  ') + 2)
      expect(offset(3, 4)).toBe(text.indexOf('&'))
      expect(offset(50, 1)).toBe(text.length)
      const [heading, paragraph] = mdParseSync(text).children
      expect(heading.position?.start.offset).toBe(offset(1, 1))
      expect(text.slice(paragraph.position!.start.offset, paragraph.position!.end.offset)).toBe('🌧\t&amp;\uFEFF尾声')
    }
  })

  it('extracts the same references during project checks for BOMs and legacy carriage returns', () => {
    const content = '\uFEFF【站台，夜，外】\r\r@林（开心）\r你好\r\r@云\r\n欢迎'
    expect(extractCharacterRefs(content)).toEqual(['林', '云'])
    expect(extractSceneRefs(content)).toEqual(['站台'])
  })

  it('normalizes dialogue and narration while retaining the original UTF-16 ranges', async () => {
    const source = '\uFEFF@小云\r\n🌙 你好\r\n\n> 第一行\r\n> 第二行\r\r尾声'
    const tree = await parseAst(source)
    expect(tree.children).toMatchObject([
      { type: 'dialog', character: { name: '小云' }, children: [{ value: '🌙 你好' }] },
      { type: 'narration', children: ['第一行', '第二行'] },
      { type: 'text', value: '尾声' },
    ])
    for (const root of [tree, mdParseSync(source)]) {
      expect(root.children.map(({ position }) => source.slice(position!.start.offset, position!.end.offset))).toEqual([
        '@小云\r\n🌙 你好',
        '> 第一行\r\n> 第二行',
        '尾声',
      ])
      expect(root.children[0].position?.start).toEqual({ line: 1, column: 1, offset: 1 })
      expect(root.children[2].position?.start.line).toBe(7)
    }
  })

  it('uses the selected parser for the chapter, HTML preview and shared footnotes without affecting Remark', async () => {
    const parser: MarkdownParser = {
      parse(source) {
        expect(source).not.toMatch(/[\uFEFF\r]/u)
        return remarkMarkdownParser.parse(source.replaceAll('blue', 'gold'))
      },
    }
    const source = '\uFEFF@Blue\r\nblue[^sky]'
    const glossary = '\uFEFF[^sky]: blue\r\n'
    const original = await parseAst(source, glossary)
    expect(await parseAst(source, glossary, parser)).toMatchObject({
      children: [{ type: 'dialog', children: [{ value: 'gold' }, { identifier: 'sky', definition: 'gold' }] }],
    })
    expect(await parseAst(source, glossary)).toEqual(original)
    expect(await mdParse(source, parser)).toEqual(mdParseSync(source.replace('blue', 'gold')))
    expect(await mdRender('\uFEFF**blue**\r\n', parser)).toBe('<p><strong>gold</strong></p>')
    expect(await mdRender('**blue**')).toBe('<p><strong>blue</strong></p>')
  })

  it('does not share mutable positions between duplicate-definition diagnostics', async () => {
    const glossary = '\uFEFF[^sky]: 甲\r\n\r\n[^sky]: 乙'
    const first = await parseAst('晴天', glossary)
    first.glossaryDiagnostics![0].position!.start.line = 100
    const second = await parseAst('阴天', glossary)
    expect(second.glossaryDiagnostics?.[0].position?.start.line).toBe(3)
  })

  it('maps batched footnote references and projects definitions without moving the BOM or leaking notes', async () => {
    const source = '\uFEFF@A\r星🌟[^a]\r\r@B\r\n天[^b]\r\n\r\n[^private]: PRIVATE'
    const tree = await parseAst(source, '\uFEFF[^a]: 甲\r\n\r\n[^b]: 乙')
    const references = tree.children.flatMap(node => node.type === 'dialog'
      ? node.children.filter(child => child.type === 'glossaryReference')
      : [])
    expect(references.map(({ position }) => [
      position!.start.line,
      source.slice(position!.start.offset, position!.end.offset),
    ])).toEqual([[2, '[^a]'], [5, '[^b]']])
    const projected = projectGlossarySource(source, new Map([['a', '甲']]))
    expect(projected.startsWith('\uFEFF')).toBe(true)
    expect(projected).not.toContain('PRIVATE')
    expect(projected).toContain('@A\r星🌟[^a]\r\r@B\r\n天[^b]')
  })
})
