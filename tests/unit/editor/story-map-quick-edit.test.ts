// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../editor/core/app/utils/story-quick-edit'

describe('story quick edit helpers', () => {
  it.each(['- ', '1. ', '- [ ] ', '* [x] '])('keeps the original %s marker when renaming or linking a sequential choice', (marker) => {
    const source = `${marker}继续  \r\n\n下一句。`
    const target = readStoryQuickEditTarget(source, 1)!
    expect(target).toMatchObject({ kind: 'choice', label: '继续', target: '' })
    expect(patchStoryQuickEditLine(source, target, { label: '前进' })).toBe(`${marker}前进  \r\n\n下一句。`)
    expect(patchStoryQuickEditLine(source, target, { target: 'result#arrival' })).toBe(`${marker}[继续](result#arrival)  \r\n\n下一句。`)
  })

  it('keeps complex Markdown in source editing and rejects accidental link removal', () => {
    expect(readStoryQuickEditTarget('- [正文](#start) 还有说明', 1)).toBeUndefined()
    const md = '- [出发](#start)'
    expect(() => patchStoryQuickEditLine(md, readStoryQuickEditTarget(md, 1)!, { target: '' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
  })

  it('parses and patches dialogue lines (advancing past @speaker) and choice lines while preserving mixed line endings', () => {
    const mixed = '# 标题 {#start}\r\n\r\n@小雨\n原台词。\n\n- [旧选项](ch2#next)\r\n'
    const speakerTarget = readStoryQuickEditTarget(mixed, 3)!
    expect(speakerTarget).toMatchObject({ kind: 'line', line: 4, lineKind: 'plain', text: '原台词。' })
    const patchedLine = patchStoryQuickEditLine(mixed, speakerTarget, { text: '新台词。' })
    expect(patchedLine).toBe('# 标题 {#start}\r\n\r\n@小雨\n新台词。\n\n- [旧选项](ch2#next)\r\n')

    const choiceTarget = readStoryQuickEditTarget(mixed, 6)!
    expect(choiceTarget).toMatchObject({ kind: 'choice', line: 6, label: '旧选项', target: 'ch2#next' })
    const patchedChoice = patchStoryQuickEditLine(mixed, choiceTarget, { label: '新选项', target: 'ch3#end' })
    expect(patchedChoice).toBe('# 标题 {#start}\r\n\r\n@小雨\n原台词。\n\n- [新选项](ch3#end)\r\n')
  })

  it('excludes BOM frontmatter, mismatched fences, Setext headings, thematic breaks, and blank lines after @speaker', () => {
    const md = [
      '\uFEFF---',
      'title: BOM Frontmatter',
      '---',
      '',
      'Setext 标题',
      '===',
      '',
      '````md',
      '```',
      'still inside 4-backtick fence',
      '~~~',
      '````',
      '',
      '---',
      '',
      '@小雨',
      '',
      '另一段正文。',
      '',
      '【教室，白天，内】',
      '',
    ].join('\n')

    expect(readStoryQuickEditTarget(md, 1)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 2)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 3)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 5)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 6)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 8)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 9)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 10)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 11)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 12)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 14)).toBeUndefined()
    // @speaker must not skip across a blank paragraph boundary.
    expect(readStoryQuickEditTarget(md, 16)).toBeUndefined()
    // Scene lines are excluded.
    expect(readStoryQuickEditTarget(md, 20)).toBeUndefined()
  })

  it('preserves narration delimiters and {#line_...} identities while rejecting structural hijacking', () => {
    const lineId = 'line_01937f5a-6b2c-7a80-8b01-123456789abc'
    const blockquoteMd = `> 旧旁白 {#${lineId}}\n`
    const bqTarget = readStoryQuickEditTarget(blockquoteMd, 1)!
    expect(bqTarget).toMatchObject({ kind: 'line', lineKind: 'blockquote-narration', text: '旧旁白', lineId })
    expect(patchStoryQuickEditLine(blockquoteMd, bqTarget, { text: '新旁白' }))
      .toBe(`> 新旁白 {#${lineId}}\n`)
    expect(() => patchStoryQuickEditLine(blockquoteMd, bqTarget, { text: '---' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(blockquoteMd, bqTarget, { text: '篡改 {#line_other}' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')

    const parenMd = `（旧内心独白） {#${lineId}}\n`
    const parenTarget = readStoryQuickEditTarget(parenMd, 1)!
    expect(parenTarget).toMatchObject({ kind: 'line', lineKind: 'paren-narration', text: '旧内心独白', lineId })
    expect(patchStoryQuickEditLine(parenMd, parenTarget, { text: '新内心独白' }))
      .toBe(`（新内心独白） {#${lineId}}\n`)
    expect(() => patchStoryQuickEditLine(parenMd, parenTarget, { text: '含闭合）括号' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')

    const plainMd = `@小雨\n旧台词 {#${lineId}}\n`
    const plainTarget = readStoryQuickEditTarget(plainMd, 1)!
    expect(plainTarget).toMatchObject({ kind: 'line', lineKind: 'plain', text: '旧台词', lineId })
    expect(patchStoryQuickEditLine(plainMd, plainTarget, { text: '新台词' }))
      .toBe(`@小雨\n新台词 {#${lineId}}\n`)
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '## 伪造标题' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '@别人' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '> 改成旁白' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '---' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '* [伪选项](#start)' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd, plainTarget, { text: '（改成旁白）' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(plainMd.replace('旧台词', '外部修改'), plainTarget, { text: '我的修改' }))
      .toThrow('ADV_QUICK_EDIT_CONFLICT')
  })

  it('supports *, +, and ordered-list choices and shares compiler runtime target syntax', () => {
    for (const marker of ['-', '*', '+', '1.', '2)']) {
      const md = `${marker} [选项](#a.b)\n`
      const target = readStoryQuickEditTarget(md, 1)!
      expect(target).toMatchObject({ kind: 'choice', label: '选项', target: '#a.b' })
      expect(patchStoryQuickEditLine(md, target, { label: '已改', target: 'start' }, { chapterId: 'ch1' }))
        .toBe(`${marker} [已改](start)\n`)
    }

    const choiceMd = '- [选项](#a)\n'
    const choiceTarget = readStoryQuickEditTarget(choiceMd, 1)!
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { label: 'bad]label' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { label: 'trailing\\' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { target: 'result#arrival bad' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { target: '#a)' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
  })

  it('patches just the selected text across CR, CRLF and LF without removing hard breaks or a BOM', () => {
    const source = '\uFEFF@向导\r第一句  \r\n第二句\\\n最后一句。'
    const first = readStoryQuickEditTarget(source, 1)!
    expect(first).toMatchObject({ line: 2, text: '第一句', suffix: '  ' })
    const next = patchStoryQuickEditLine(source, first, { text: '改写' })
    expect(next).toBe(source.replace('第一句', '改写'))
    const second = readStoryQuickEditTarget(next, 3)!
    expect(second).toMatchObject({ line: 3, text: '第二句', suffix: '\\' })
    expect(patchStoryQuickEditLine(next, second, { text: '再改' })).toBe(next.replace('第二句', '再改'))
  })

  it('keeps signatures outside the editable range and recognizes first-line Markdown syntax', () => {
    const signature = '\uFEFF\uFEFF'
    expect(readStoryQuickEditTarget(`${signature}# 标题\r\n`, 1)).toBeUndefined()
    expect(readStoryQuickEditTarget(`${signature}~~~adv\r@甲\n示例\r~~~`, 3)).toBeUndefined()
    const source = `${signature}> 开场\r尾声`
    const target = readStoryQuickEditTarget(source, 1)!
    expect(target).toMatchObject({ startOffset: 2, originalLine: '> 开场', text: '开场' })
    expect(patchStoryQuickEditLine(source, target, { text: '新开场' })).toBe(`${signature}> 新开场\r尾声`)
  })

  it.each(['', '\n', '\r\n\r\n下一段', '\n# 章节', '\r> 旁白'])('keeps a literal backslash editable at paragraph end %j', (suffix) => {
    const source = `@甲\n路径\\${suffix}`
    const target = readStoryQuickEditTarget(source, 1)!
    expect(target).toMatchObject({ text: '路径\\', suffix: '' })
    expect(patchStoryQuickEditLine(source, target, { text: '新路径' })).toBe(`@甲\n新路径${suffix}`)
  })
})
