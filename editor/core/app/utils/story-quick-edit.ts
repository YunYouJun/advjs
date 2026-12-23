export type StoryQuickEditTarget
  = | {
    kind: 'choice'
    line: number
    label: string
    target: string
    originalLine: string
    startOffset: number
    endOffset: number
  }
  | {
    kind: 'line'
    line: number
    text: string
    originalLine: string
    startOffset: number
    endOffset: number
  }

interface LineSpan {
  line: number
  text: string
  startOffset: number
  endOffset: number
}

const CHOICE_LINE_RE = /^(\s*-\s*\[)([^\]]+)(\]\()([^)]+)(\).*)$/u
const CHOICE_TARGET_RE = /^[\w-]*#[\w-]+$/u
const FENCE_RE = /^\s*(?:```|~~~)/u
const HEADING_RE = /^\s*#/u
const SPEAKER_RE = /^\s*@/u

function splitLineSpans(content: string): LineSpan[] {
  const spans: LineSpan[] = []
  let offset = 0
  let line = 1
  while (offset <= content.length) {
    const lf = content.indexOf('\n', offset)
    if (lf === -1) {
      spans.push({ line, text: content.slice(offset), startOffset: offset, endOffset: content.length })
      break
    }
    const endOffset = lf > offset && content[lf - 1] === '\r' ? lf - 1 : lf
    spans.push({ line, text: content.slice(offset, endOffset), startOffset: offset, endOffset })
    offset = lf + 1
    line += 1
  }
  return spans
}

function buildExcludedLines(spans: LineSpan[]): Set<number> {
  const excluded = new Set<number>()
  let idx = 0
  // Exclude leading YAML frontmatter block strictly between line-1 `---` and standalone closing `---`.
  if (spans[0] && /^---[ \t]*$/u.test(spans[0].text)) {
    excluded.add(spans[0].line)
    idx = 1
    while (idx < spans.length) {
      excluded.add(spans[idx].line)
      if (/^---[ \t]*$/u.test(spans[idx].text)) {
        idx += 1
        break
      }
      idx += 1
    }
  }
  // Exclude all fenced code blocks (including interiors and fence lines).
  let inFence = false
  for (; idx < spans.length; idx++) {
    const span = spans[idx]!
    if (FENCE_RE.test(span.text)) {
      excluded.add(span.line)
      inFence = !inFence
      continue
    }
    if (inFence)
      excluded.add(span.line)
  }
  return excluded
}

/**
 * Inspect a 1-indexed line of an `.adv.md` file for thin single-line surgical editing.
 * Excludes frontmatter interiors, fenced blocks, headings (preserving `{#anchors}`),
 * and blank lines. When pointing at a `@speaker` line, advances to the following dialogue line.
 */
export function readStoryQuickEditTarget(content: string, line: number): StoryQuickEditTarget | undefined {
  if (!Number.isInteger(line) || line < 1)
    return undefined
  const spans = splitLineSpans(content)
  if (line > spans.length)
    return undefined
  const excluded = buildExcludedLines(spans)
  let index = line - 1
  let span = spans[index]!
  if (excluded.has(span.line))
    return undefined

  // Advance past a `@speaker` declaration so dialogue Quick Edit modifies spoken text instead of the speaker tag.
  if (SPEAKER_RE.test(span.text)) {
    let nextIdx = index + 1
    while (nextIdx < spans.length && !spans[nextIdx]!.text.trim())
      nextIdx += 1
    if (nextIdx >= spans.length)
      return undefined
    const nextSpan = spans[nextIdx]!
    if (
      excluded.has(nextSpan.line)
      || SPEAKER_RE.test(nextSpan.text)
      || HEADING_RE.test(nextSpan.text)
      || CHOICE_LINE_RE.test(nextSpan.text)
    ) {
      return undefined
    }
    index = nextIdx
    span = nextSpan
  }

  const trimmed = span.text.trim()
  if (!trimmed || HEADING_RE.test(span.text))
    return undefined

  const choice = CHOICE_LINE_RE.exec(span.text)
  if (choice) {
    return {
      kind: 'choice',
      line: span.line,
      label: choice[2]!,
      target: choice[4]!,
      originalLine: span.text,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
    }
  }
  return {
    kind: 'line',
    line: span.line,
    text: span.text,
    originalLine: span.text,
    startOffset: span.startOffset,
    endOffset: span.endOffset,
  }
}

function assertSingleLine(value: string, field: string): void {
  if (/[\r\n\0]/u.test(value))
    throw new Error(`ADV_QUICK_EDIT_MULTILINE: "${field}" must stay on a single line. Open source or use an AI proposal for multi-line edits.`)
}

/**
 * Replace only the exact character span of the target line so untouched line endings
 * and unrelated bytes elsewhere in the file remain byte-for-byte identical.
 */
export function patchStoryQuickEditLine(
  content: string,
  target: StoryQuickEditTarget,
  next: { text?: string, label?: string, target?: string },
): string {
  const actual = content.slice(target.startOffset, target.endOffset)
  if (actual !== target.originalLine) {
    throw new Error('ADV_QUICK_EDIT_CONFLICT: Source line changed externally. Reload before saving.')
  }

  let replacement: string
  if (target.kind === 'choice') {
    const label = next.label ?? target.label
    const destination = next.target ?? target.target
    assertSingleLine(label, 'label')
    assertSingleLine(destination, 'target')
    if (!label.trim() || label.includes(']') || label.includes('[') || label.endsWith('\\'))
      throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Choice label must be non-empty, cannot contain brackets, and cannot end with a backslash.')
    if (!CHOICE_TARGET_RE.test(destination))
      throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Choice target must be a valid "#anchor" or "chapter#anchor" identifier without spaces.')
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
    if (HEADING_RE.test(text) || SPEAKER_RE.test(text) || FENCE_RE.test(text))
      throw new Error('ADV_QUICK_EDIT_INVALID_LINE: Quick edit cannot convert dialogue into a heading, speaker tag, or code fence.')
    replacement = text
  }

  return `${content.slice(0, target.startOffset)}${replacement}${content.slice(target.endOffset)}`
}
