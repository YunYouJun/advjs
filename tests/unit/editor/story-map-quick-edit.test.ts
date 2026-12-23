import { describe, expect, it } from 'vitest'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../editor/core/app/utils/story-quick-edit'

describe('story quick edit helpers', () => {
  it('parses and patches dialogue lines and choice lines while preserving CRLF endings', () => {
    const crlf = '# 标题 {#start}\r\n\r\n> 原台词。\r\n\r\n- [旧选项](ch2#next)\r\n'
    const lineTarget = readStoryQuickEditTarget(crlf, 3)!
    expect(lineTarget).toMatchObject({ kind: 'line', line: 3, text: '> 原台词。' })
    const patchedLine = patchStoryQuickEditLine(crlf, lineTarget, { text: '> 新台词。' })
    expect(patchedLine).toBe('# 标题 {#start}\r\n\r\n> 新台词。\r\n\r\n- [旧选项](ch2#next)\r\n')

    const choiceTarget = readStoryQuickEditTarget(crlf, 5)!
    expect(choiceTarget).toMatchObject({ kind: 'choice', line: 5, label: '旧选项', target: 'ch2#next' })
    const patchedChoice = patchStoryQuickEditLine(crlf, choiceTarget, { label: '新选项', target: 'ch3#end' })
    expect(patchedChoice).toContain('- [新选项](ch3#end)\r\n')
  })

  it('rejects fences, frontmatter delimiters, multiline edits, invalid delimiters, and conflicts', () => {
    const md = '---\ntitle: Test\n---\n\n```yaml\ntype: end\n```\n\n> 台词\n'
    expect(readStoryQuickEditTarget(md, 1)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 5)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 7)).toBeUndefined()

    const lineTarget = readStoryQuickEditTarget(md, 9)!
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: 'line1\nline2' })).toThrow('ADV_QUICK_EDIT_MULTILINE')
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: '   ' })).toThrow('ADV_QUICK_EDIT_EMPTY')
    expect(() => patchStoryQuickEditLine(md.replace('> 台词', '> 外部修改'), lineTarget, { text: '> 我的修改' }))
      .toThrow('ADV_QUICK_EDIT_CONFLICT')

    const choiceMd = '- [选项](#a)\n'
    const choiceTarget = readStoryQuickEditTarget(choiceMd, 1)!
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { label: 'bad]label' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { target: '#a)' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
  })
})
