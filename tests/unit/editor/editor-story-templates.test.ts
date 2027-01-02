import type { editor as MonacoEditor } from 'monaco-editor'
import { describe, expect, it } from 'vitest'
import { insertStoryTemplate } from '../../../editor/core/app/utils/story-templates'

interface Position {
  lineNumber: number
  column: number
}

interface Selection {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
}

function createFakeEditor(initial: string, eol: '\n' | '\r\n' = '\n', initialOffset = initial.length) {
  let value = initial
  let undoStops = 0
  let focused = false
  let revealed: Position | undefined

  const getOffsetAt = (pos: Position) => {
    let line = 1
    let col = 1
    for (let i = 0; i < value.length; i++) {
      if (line === pos.lineNumber && col === pos.column)
        return i
      if (value[i] === '\r' && value[i + 1] === '\n') {
        line++
        col = 1
        i++
      }
      else if (value[i] === '\n') {
        line++
        col = 1
      }
      else {
        col++
      }
    }
    return value.length
  }

  const getPositionAt = (offset: number): Position => {
    const clamped = Math.max(0, Math.min(offset, value.length))
    let lineNumber = 1
    let column = 1
    for (let i = 0; i < clamped; i++) {
      if (value[i] === '\r' && value[i + 1] === '\n') {
        lineNumber++
        column = 1
        i++
      }
      else if (value[i] === '\n') {
        lineNumber++
        column = 1
      }
      else {
        column++
      }
    }
    return { lineNumber, column }
  }

  const startPos = getPositionAt(initialOffset)
  let selection: Selection = {
    startLineNumber: startPos.lineNumber,
    startColumn: startPos.column,
    endLineNumber: startPos.lineNumber,
    endColumn: startPos.column,
  }

  const model = {
    getOffsetAt,
    getPositionAt,
    getValue: () => value,
    getEOL: () => eol,
  }

  const editor = {
    getModel: () => model,
    getSelection: () => selection,
    pushUndoStop: () => { undoStops++ },
    executeEdits: (_source: string, edits: { range: Selection, text: string }[]) => {
      const edit = edits[0]
      const from = getOffsetAt({ lineNumber: edit.range.startLineNumber, column: edit.range.startColumn })
      const to = getOffsetAt({ lineNumber: edit.range.endLineNumber, column: edit.range.endColumn })
      value = `${value.slice(0, from)}${edit.text}${value.slice(to)}`
      return true
    },
    setSelection: (next: Selection) => { selection = next },
    revealPositionInCenterIfOutsideViewport: (pos: Position) => { revealed = pos },
    focus: () => { focused = true },
  } as unknown as MonacoEditor.IStandaloneCodeEditor

  const getSelectedText = () => {
    const from = getOffsetAt({ lineNumber: selection.startLineNumber, column: selection.startColumn })
    const to = getOffsetAt({ lineNumber: selection.endLineNumber, column: selection.endColumn })
    return value.slice(from, to)
  }

  return {
    editor,
    getValue: () => value,
    getSelectedText,
    getUndoStops: () => undoStops,
    isFocused: () => focused,
    getRevealed: () => revealed,
    getSelection: () => selection,
  }
}

describe('insertStoryTemplate', () => {
  it('inserts dialogue template with placeholder selected and undo stops', () => {
    const fake = createFakeEditor('#intro')
    expect(insertStoryTemplate(fake.editor, 'dialogue', 'zh-CN')).toBe(true)
    expect(fake.getValue()).toBe('#intro\n\n@角色\n对白内容。\n\n')
    expect(fake.getSelectedText()).toBe('角色')
    expect(fake.getUndoStops()).toBe(2)
    expect(fake.isFocused()).toBe(true)
    expect(fake.getRevealed()).toBeDefined()
  })

  it('inserts choice template with first option selected in English', () => {
    const fake = createFakeEditor('Line one\n', '\n')
    expect(insertStoryTemplate(fake.editor, 'choice', 'en')).toBe(true)
    expect(fake.getValue()).toBe('Line one\n\n- [ ] Option one\n- [ ] Option two\n\n')
    expect(fake.getSelectedText()).toBe('Option one')
  })

  it('inserts nvl-letter template in zh-CN with LF and selects the title placeholder', () => {
    const fake = createFakeEditor('## 书信')
    expect(insertStoryTemplate(fake.editor, 'nvl-letter', 'zh-CN')).toBe(true)
    expect(fake.getValue()).toBe([
      '## 书信',
      '',
      '```yaml',
      'type: reading',
      'action: enter',
      'surface: letter',
      'title: 信件标题',
      'choiceStyle: inline',
      'echoChoice: true',
      'transition: fade',
      '```',
      '',
      '> 书信正文。',
      '',
      '',
    ].join('\n'))
    expect(fake.getSelectedText()).toBe('信件标题')
  })

  it('preserves exact title placeholder selection for nvl-letter with CRLF line endings', () => {
    const initial = '## Letter\r\nNext'
    const insertAt = '## Letter'.length
    const fake = createFakeEditor(initial, '\r\n', insertAt)
    expect(insertStoryTemplate(fake.editor, 'nvl-letter', 'en')).toBe(true)
    expect(fake.getValue()).toBe([
      '## Letter',
      '',
      '```yaml',
      'type: reading',
      'action: enter',
      'surface: letter',
      'title: Letter title',
      'choiceStyle: inline',
      'echoChoice: true',
      'transition: fade',
      '```',
      '',
      '> Letter body.',
      '',
      'Next',
    ].join('\r\n'))
    expect(fake.getSelectedText()).toBe('Letter title')
  })

  it('inserts explicit reading page-break YAML in default syntax 1 chapters', () => {
    const fake = createFakeEditor('> First page.\r\n', '\r\n')
    expect(insertStoryTemplate(fake.editor, 'page-break', 'zh-CN')).toBe(true)
    expect(fake.getValue()).toBe('> First page.\r\n\r\n```yaml\r\ntype: reading\r\naction: page-break\r\n```\r\n\r\n')
    expect(fake.getSelectedText()).toBe('')
  })

  it('inserts --- page-break divider in syntax 2 chapters with caret at end', () => {
    const fake = createFakeEditor('---\r\nsyntax: 2\r\n---\r\n\r\n> First page.\r\n', '\r\n')
    expect(insertStoryTemplate(fake.editor, 'page-break', 'zh-CN')).toBe(true)
    expect(fake.getValue()).toBe('---\r\nsyntax: 2\r\n---\r\n\r\n> First page.\r\n\r\n---\r\n\r\n')
    expect(fake.getSelectedText()).toBe('')
    const sel = fake.getSelection()
    expect(sel.startLineNumber).toBe(7)
    expect(sel.startColumn).toBe(4)
  })
})
