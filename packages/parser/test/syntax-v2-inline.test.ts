import { describe, expect, it } from 'vitest'
import { parseAst, stringifyDialogue } from '../src'

describe('syntax: 2 inline formatting, ruby, tones and cues', () => {
  it('keeps syntax: 1 flattening behavior unchanged by default', async () => {
    const ast = await parseAst('@小云\n**加粗** `{wait:400}` {星海|せいかい}')
    expect(ast.syntaxVersion).toBeUndefined()
    expect(ast.children[0].type).toBe('dialog')
    if (ast.children[0].type !== 'dialog')
      throw new Error('Expected dialog')
    expect(ast.children[0].children.every(child => child.type === 'text')).toBe(true)
  })

  it('parses formatting, ruby, tones, cues, escapes, entities and inline code shielding under syntax: 2', async () => {
    const content = `---
syntax: 2
---

@小云
**加粗** *斜体* ~~删除~~ \`{wait:999}\` {星海|せいかい} {accent:重要|原样} {wait:0.4s} {speed:fast} \\{wait:200} &#123;speed:slow} {unknown} {#line_019d137e-7abc-7000-8000-000000000001}`
    const ast = await parseAst(content)
    expect(ast.syntaxVersion).toBe(2)
    expect(ast.inlineDiagnostics).toBeUndefined()
    const dialog = ast.children.find(node => node.type === 'dialog')
    expect(dialog).toBeDefined()
    if (!dialog || dialog.type !== 'dialog')
      throw new Error('Expected dialog')

    expect(dialog.lineId).toBe('line_019d137e-7abc-7000-8000-000000000001')
    expect(dialog.children.some(c => c.type === 'strong')).toBe(true)
    expect(dialog.children.some(c => c.type === 'emphasis')).toBe(true)
    expect(dialog.children.some(c => c.type === 'delete')).toBe(true)
    expect(dialog.children.some(c => c.type === 'inlineCode' && c.value === '{wait:999}')).toBe(true)
    expect(dialog.children.some(c => c.type === 'ruby' && c.value === '星海' && c.annotation === 'せいかい')).toBe(true)
    expect(dialog.children.some(c => c.type === 'tone' && c.role === 'accent' && c.children[0]?.type === 'text' && c.children[0].value === '重要|原样')).toBe(true)
    expect(dialog.children.some(c => c.type === 'waitCue' && c.durationMs === 400)).toBe(true)
    expect(dialog.children.some(c => c.type === 'speedCue' && c.rate === 'fast')).toBe(true)
    const plain = dialog.children.filter(c => c.type === 'text').map(c => c.value).join('')
    expect(plain).toContain('{wait:200}')
    expect(plain).toContain('{speed:slow}')
    expect(plain).toContain('{unknown}')

    // Round-trip through stringifyDialogue and confirm re-parse preserves structure.
    const serialized = `---\nsyntax: 2\n---\n\n${stringifyDialogue(dialog)}`
    const reparsed = await parseAst(serialized)
    expect(reparsed.inlineDiagnostics).toBeUndefined()
    const nextDialog = reparsed.children.find(node => node.type === 'dialog')
    expect(nextDialog).toBeDefined()
    if (!nextDialog || nextDialog.type !== 'dialog')
      throw new Error('Expected reparsed dialog')
    expect(nextDialog.lineId).toBe(dialog.lineId)
    expect(nextDialog.children.filter(c => c.type === 'ruby')).toEqual(
      dialog.children.filter(c => c.type === 'ruby').map(({ position: _, ...rest }) => expect.objectContaining(rest)),
    )
    expect(nextDialog.children.filter(c => c.type === 'waitCue')).toEqual(
      dialog.children.filter(c => c.type === 'waitCue').map(({ position: _, ...rest }) => expect.objectContaining(rest)),
    )
  })

  it('reports invalid inline directives and forbids directives in speaker headers, headings and choices', async () => {
    const content = `---
syntax: 2
---

# 标题 {wait:200}

@小云{wait:200}
{wait:abc} {wait:99999} {speed:turbo} {空|} {正文|${'注'.repeat(65)}}

- [选项 {wait:200}](#end)`
    const ast = await parseAst(content)
    const codes = (ast.inlineDiagnostics ?? []).map(d => d.code)
    expect(codes.filter(code => code === 'ADV_RUNTIME_INVALID_INLINE_DIRECTIVE')).toHaveLength(5)
    expect(ast.children.find(n => n.type === 'heading')).toMatchObject({ value: '标题 {wait:200}' })
    const choices = ast.children.find(n => n.type === 'choices')
    expect(choices?.type === 'choices' && choices.choices[0].text).toBe('选项 {wait:200}')
  })

  it('preserves Narration.children plain lines while attaching inline AST for syntax: 2', async () => {
    const ast = await parseAst('---\nsyntax: 2\n---\n\n> 第一行 **重点** {wait:300}\n> {星海|せいかい}')
    const narration = ast.children.find(n => n.type === 'narration')
    expect(narration?.type).toBe('narration')
    if (!narration || narration.type !== 'narration')
      throw new Error('Expected narration')
    expect(narration.children).toEqual(['第一行 重点 ', '星海'])
    expect(narration.inline?.length).toBeGreaterThan(0)
    const roundTrip = await parseAst(`---\nsyntax: 2\n---\n\n${stringifyDialogue(narration)}`)
    const reparsed = roundTrip.children.find(n => n.type === 'narration')
    expect(reparsed?.type === 'narration' && reparsed.children).toEqual(narration.children)
  })

  it('handles Codex regression cases: trailing lineId+cue, parenthesized rich narration, CRLF breaks, escaped directive payloads and malformed frontmatter', async () => {
    // Trailing line ID followed by a wait cue must terminate and report an invalid line ID instead of hanging.
    await expect(parseAst('---\nsyntax: 2\n---\n\n> **Hello {#line_019d137e-7abc-7000-8000-000000000001}{wait:200}**')).rejects.toThrow(/Invalid|final/u)

    // Syntax v1 parenthesized glossary paragraph stays a paragraph with glossary metadata.
    const v1Glossary = await parseAst('（hello[^abc]）\n\n[^abc]: def')
    expect(v1Glossary.children[0].type).toBe('paragraph')

    // Adjacent strong spans round-trip without colliding into `****`.
    const adj = await parseAst('---\nsyntax: 2\n---\n\n@小云\n**foo**__bar__')
    const adjDialog = adj.children.find(n => n.type === 'dialog')
    if (!adjDialog || adjDialog.type !== 'dialog')
      throw new Error('Expected adjacent dialog')
    expect(stringifyDialogue(adjDialog)).toContain('**foo**__bar__')

    // Parenthesized narration keeps rich inline nodes and trailing lineId.
    const paren = await parseAst('---\nsyntax: 2\n---\n\n（**旁白**{wait:100}） {#line_019d137e-7abc-7000-8000-000000000002}')
    expect(paren.children[0]).toMatchObject({
      type: 'narration',
      lineId: 'line_019d137e-7abc-7000-8000-000000000002',
      children: ['旁白'],
      syntaxVersion: 2,
    })

    // Direct parseAst() recognizes CRLF standalone `---` page breaks.
    const crlf = await parseAst('---\r\nsyntax: 2\r\n---\r\n\r\n> 第一页\r\n\r\n---\r\n\r\n> 第二页\r\n')
    expect(crlf.children.some(n => n.type === 'code' && n.meta === 'page-break')).toBe(true)

    // Escaped Markdown metacharacters inside directive payloads round-trip cleanly.
    const toneAst = await parseAst('---\nsyntax: 2\n---\n\n@小云\n{accent:\\*hello\\*}')
    const toneDialog = toneAst.children.find(n => n.type === 'dialog')
    if (!toneDialog || toneDialog.type !== 'dialog')
      throw new Error('Expected dialog')
    const reparsedTone = await parseAst(`---\nsyntax: 2\n---\n\n${stringifyDialogue(toneDialog)}`)
    const nextTone = reparsedTone.children.find(n => n.type === 'dialog')
    expect(nextTone?.type === 'dialog' && nextTone.children[0]).toMatchObject({
      type: 'tone',
      role: 'accent',
      children: [{ type: 'text', value: '*hello*' }],
    })

    // Plain syntax-2 escaped directives keep escaping when serialized without explicit option.
    const escapedAst = await parseAst('---\nsyntax: 2\n---\n\n@小云\n\\{wait:400} hello')
    const escapedDialog = escapedAst.children.find(n => n.type === 'dialog')
    if (!escapedDialog || escapedDialog.type !== 'dialog')
      throw new Error('Expected escaped dialog')
    expect(stringifyDialogue(escapedDialog)).toContain('\\{wait:400}')

    // Malformed YAML containing reading/syntax reports a diagnostic instead of failing silently.
    const badYaml = await parseAst('---\nsyntax: 2\nreading: [nvl\n---\n\n> 正文')
    expect(badYaml.inlineDiagnostics?.some(d => d.code === 'ADV_RUNTIME_INVALID_READING')).toBe(true)
  })
})
