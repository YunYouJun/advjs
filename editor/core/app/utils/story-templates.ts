import type { editor as MonacoEditor } from 'monaco-editor'

export type StoryTemplateKind = 'dialogue' | 'choice' | 'nvl-letter' | 'page-break'

function hasSyntaxV2Frontmatter(content: string): boolean {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(content)
  return Boolean(match && /^[ \t]*syntax[ \t]*:[ \t]*2[ \t]*\r?$/mu.test(match[1]))
}

/** Insert a Markdown block through Monaco's edit stack, preserving the draft and undo. */
export function insertStoryTemplate(editor: MonacoEditor.IStandaloneCodeEditor, kind: StoryTemplateKind, locale: string) {
  const model = editor.getModel()
  const range = editor.getSelection()
  if (!model || !range)
    return false
  const zh = locale === 'zh-CN'
  const content = model.getValue()
  const placeholder = kind === 'dialogue'
    ? (zh ? '角色' : 'Character')
    : kind === 'choice'
      ? (zh ? '选项一' : 'Option one')
      : kind === 'nvl-letter'
        ? (zh ? '信件标题' : 'Letter title')
        : ''
  const block = kind === 'dialogue'
    ? `@${placeholder}\n${zh ? '对白内容。' : 'Dialogue text.'}`
    : kind === 'choice'
      ? `- [ ] ${placeholder}\n- [ ] ${zh ? '选项二' : 'Option two'}`
      : kind === 'nvl-letter'
        ? `\`\`\`yaml\ntype: reading\naction: enter\nsurface: letter\ntitle: ${placeholder}\nchoiceStyle: inline\nechoChoice: true\ntransition: fade\n\`\`\`\n\n> ${zh ? '书信正文。' : 'Letter body.'}`
        : hasSyntaxV2Frontmatter(content)
          ? '---'
          : '```yaml\ntype: reading\naction: page-break\n```'
  const start = model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn })
  const end = model.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn })
  const before = content.slice(0, start).replaceAll('\r\n', '\n')
  const after = content.slice(end).replaceAll('\r\n', '\n')
  const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  const eol = model.getEOL()
  const formattedBlock = block.replaceAll('\n', eol)
  const text = `${prefix.replaceAll('\n', eol)}${formattedBlock}${suffix.replaceAll('\n', eol)}`
  editor.pushUndoStop()
  const inserted = editor.executeEdits('advjs.story-template', [{ range, text, forceMoveMarkers: true }])
  editor.pushUndoStop()
  if (!inserted)
    return false
  const baseOffset = start + prefix.replaceAll('\n', eol).length
  const relativeOffset = kind === 'dialogue'
    ? 1
    : kind === 'choice'
      ? 6
      : kind === 'nvl-letter'
        ? formattedBlock.indexOf(placeholder)
        : formattedBlock.length
  const selectionStart = model.getPositionAt(baseOffset + relativeOffset)
  const selectionEnd = model.getPositionAt(baseOffset + relativeOffset + placeholder.length)
  editor.setSelection({ startLineNumber: selectionStart.lineNumber, startColumn: selectionStart.column, endLineNumber: selectionEnd.lineNumber, endColumn: selectionEnd.column })
  editor.revealPositionInCenterIfOutsideViewport(selectionStart)
  editor.focus()
  return true
}
