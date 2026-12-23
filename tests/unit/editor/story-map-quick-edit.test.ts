// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { patchStoryQuickEditLine, readStoryQuickEditTarget } from '../../../editor/core/app/utils/story-quick-edit'

describe('story quick edit helpers', () => {
  it('parses and patches dialogue lines (advancing past @speaker) and choice lines while preserving mixed line endings', () => {
    const mixed = '# 标题 {#start}\r\n\r\n@小雨\n原台词。\n\n- [旧选项](ch2#next)\r\n'
    const speakerTarget = readStoryQuickEditTarget(mixed, 3)!
    expect(speakerTarget).toMatchObject({ kind: 'line', line: 4, text: '原台词。' })
    const patchedLine = patchStoryQuickEditLine(mixed, speakerTarget, { text: '新台词。' })
    expect(patchedLine).toBe('# 标题 {#start}\r\n\r\n@小雨\n新台词。\n\n- [旧选项](ch2#next)\r\n')

    const choiceTarget = readStoryQuickEditTarget(mixed, 6)!
    expect(choiceTarget).toMatchObject({ kind: 'choice', line: 6, label: '旧选项', target: 'ch2#next' })
    const patchedChoice = patchStoryQuickEditLine(mixed, choiceTarget, { label: '新选项', target: 'ch3#end' })
    expect(patchedChoice).toBe('# 标题 {#start}\r\n\r\n@小雨\n原台词。\n\n- [新选项](ch3#end)\r\n')
  })

  it('rejects frontmatter interiors, fenced interiors, headings, malformed choices, and conflicts', () => {
    const md = [
      '---',
      'title: Test',
      '---',
      '',
      '## 章节 {#start}',
      '',
      '```yaml',
      'type: end',
      '```',
      '',
      '> 台词',
      '',
    ].join('\n')
    expect(readStoryQuickEditTarget(md, 1)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 2)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 5)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 7)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 8)).toBeUndefined()
    expect(readStoryQuickEditTarget(md, 9)).toBeUndefined()

    const lineTarget = readStoryQuickEditTarget(md, 11)!
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: 'line1\nline2' })).toThrow('ADV_QUICK_EDIT_MULTILINE')
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: '   ' })).toThrow('ADV_QUICK_EDIT_EMPTY')
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: '## 伪造标题' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(md, lineTarget, { text: '@别人' })).toThrow('ADV_QUICK_EDIT_INVALID_LINE')
    expect(() => patchStoryQuickEditLine(md.replace('> 台词', '> 外部修改'), lineTarget, { text: '> 我的修改' }))
      .toThrow('ADV_QUICK_EDIT_CONFLICT')

    const choiceMd = '- [选项](#a)\n'
    const choiceTarget = readStoryQuickEditTarget(choiceMd, 1)!
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { label: 'bad]label' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { label: 'trailing\\' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { target: 'result#arrival bad' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
    expect(() => patchStoryQuickEditLine(choiceMd, choiceTarget, { target: '#a)' })).toThrow('ADV_QUICK_EDIT_INVALID_CHOICE')
  })
})
