export type StoryQuickEditTarget
  = | {
    kind: 'choice'
    line: number
    label: string
    target: string
    originalLine: string
  }
  | {
    kind: 'line'
    line: number
    text: string
    originalLine: string
  }

const CHOICE_LINE_RE = /^(\s*-\s*\[)([^\]]+)(\]\()([^)]+)(\).*)$/u
const FENCE_RE = /^\s*(?:```|~~~)/u

/**
 * Inspect a 1-indexed line of an `.adv.md` file for thin single-line surgical editing.
 * Returns `undefined` for frontmatter, fenced blocks, or blank lines (use Monaco or AI proposals instead).
 */
export function readStoryQuickEditTarget(content: string, line: number): StoryQuickEditTarget | undefined {
  const lines = content.split(/\r?\n/u)
  const index = line - 1
  if (!Number.isInteger(line) || index < 0 || index >= lines.length)
    return undefined
  const originalLine = lines[index]!
  const trimmed = originalLine.trim()
  if (!trimmed || trimmed === '---' || FENCE_RE.test(originalLine))
    return undefined
  const choice = CHOICE_LINE_RE.exec(originalLine)
  if (choice) {
    return {
      kind: 'choice',
      line,
      label: choice[2]!,
      target: choice[4]!,
      originalLine,
    }
  }
  return {
    kind: 'line',
    line,
    text: originalLine,
    originalLine,
  }
}

function assertSingleLine(value: string, field: string): void {
  if (/[\r\n\0]/u.test(value))
    throw new Error(`ADV_QUICK_EDIT_MULTILINE: "${field}" must stay on a single line. Open source or use an AI proposal for multi-line edits.`)
}

/**
 * Apply a single-line surgical edit while preserving original line endings and checking baseline equality.
 */
export function patchStoryQuickEditLine(
  content: string,
  target: StoryQuickEditTarget,
  next: { text?: string, label?: string, target?: string },
): string {
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split(/\r?\n/u)
  const index = target.line - 1
  if (index < 0 || index >= lines.length || lines[index] !== target.originalLine) {
    throw new Error('ADV_QUICK_EDIT_CONFLICT: Source line changed externally. Reload before saving.')
  }

  let replacement: string
  if (target.kind === 'choice') {
    const label = next.label ?? target.label
    const destination = next.target ?? target.target
    assertSingleLine(label, 'label')
    assertSingleLine(destination, 'target')
    if (!label.trim() || label.includes(']') || label.includes('['))
      throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Choice label must be non-empty and cannot contain brackets.')
    if (!destination.trim() || destination.includes(')') || destination.includes('('))
      throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Choice target must be non-empty and cannot contain parentheses.')
    const match = CHOICE_LINE_RE.exec(target.originalLine)
    if (!match)
      throw new Error('ADV_QUICK_EDIT_CONFLICT: Source line is no longer a choice item.')
    replacement = `${match[1]}${label}${match[3]}${destination}${match[5]}`
  }
  else {
    const text = next.text ?? target.text
    assertSingleLine(text, 'text')
    if (!text.trim())
      throw new Error('ADV_QUICK_EDIT_EMPTY: Line content cannot be empty. Open source to delete lines.')
    replacement = text
  }

  lines[index] = replacement
  return lines.join(newline)
}
