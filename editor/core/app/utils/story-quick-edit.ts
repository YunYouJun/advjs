import type { ProjectFlowViewNode } from './project-flow-view'
import { parseRuntimeTarget } from '@advjs/core'
import { markdownContentStart, mdParseSync } from '@advjs/parser'

export function canQuickEditStoryNode(node: ProjectFlowViewNode) {
  return Boolean(node.source?.path.endsWith('.adv.md') && node.address
    && (node.kind === 'choice' || (node.kind === 'story' && (node.runtimeKind === 'dialog' || node.runtimeKind === 'narration'))))
}

export type StoryQuickEditLineKind = 'blockquote-narration' | 'paren-narration' | 'plain'

export type StoryQuickEditTarget
  = | {
    kind: 'choice'
    line: number
    label: string
    target: string
    prefix: string
    suffix: string
    originalLine: string
    startOffset: number
    endOffset: number
  }
  | {
    kind: 'line'
    line: number
    lineKind: StoryQuickEditLineKind
    prefix: string
    suffix: string
    lineId?: string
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

interface FenceState {
  char: '`' | '~'
  length: number
}

const CHOICE_LINE_RE = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ x]\]\s+)?)(\S.*)$/iu
const CHOICE_LINK_RE = /^\[([^\]]+)\]\(([^)]+)\)$/u
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/u
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u
const SETEXT_UNDERLINE_RE = /^ {0,3}(?:=+|-+)[ \t]*$/u
const THEMATIC_BREAK_RE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/u
const HEADING_RE = /^ {0,3}#/u
const SPEAKER_RE = /^\s*@/u
const BLOCKQUOTE_RE = /^(\s*>[ \t]*)([^\t ].*)$/u
const PAREN_NARRATION_RE = /^(\s*（)(.+)(）)$/u
const SCENE_RE = /^【.+】$/u
const LINE_ID_SUFFIX_RE = /[ \t]+\{#(line_[^}\r\n]*)\}[ \t]*$/u

function splitLineSpans(content: string): LineSpan[] {
  const spans: LineSpan[] = []
  let offset = markdownContentStart(content)
  let line = 1
  for (const match of content.matchAll(/\r\n?|\n/gu)) {
    spans.push({ line, text: content.slice(offset, match.index), startOffset: offset, endOffset: match.index })
    offset = match.index + match[0].length
    line++
  }
  spans.push({ line, text: content.slice(offset), startOffset: offset, endOffset: content.length })
  return spans
}

function buildExcludedLines(spans: LineSpan[]): Set<number> {
  const excluded = new Set<number>()
  let idx = 0
  // Exclude leading YAML frontmatter block strictly between line-1 `---` (allowing UTF-8 BOM) and closing `---`.
  const firstLine = spans[0]?.text
  if (firstLine !== undefined && /^---[ \t]*$/u.test(firstLine)) {
    excluded.add(spans[0]!.line)
    idx = 1
    while (idx < spans.length) {
      excluded.add(spans[idx]!.line)
      if (/^---[ \t]*$/u.test(spans[idx]!.text)) {
        idx += 1
        break
      }
      idx += 1
    }
  }
  // Exclude fenced code blocks using CommonMark opener delimiter type and length.
  let fence: FenceState | undefined
  for (; idx < spans.length; idx++) {
    const span = spans[idx]!
    if (!fence) {
      const open = FENCE_OPEN_RE.exec(span.text)
      if (open) {
        const marker = open[1]!
        const char = marker[0] as '`' | '~'
        // Backtick info strings cannot contain backticks in CommonMark.
        const rest = span.text.slice(open[0].length)
        if (char === '~' || !rest.includes('`')) {
          excluded.add(span.line)
          fence = { char, length: marker.length }
          continue
        }
      }
      if (THEMATIC_BREAK_RE.test(span.text))
        excluded.add(span.line)
    }
    else {
      excluded.add(span.line)
      const close = FENCE_CLOSE_RE.exec(span.text)
      if (close) {
        const marker = close[1]!
        if (marker[0] === fence.char && marker.length >= fence.length)
          fence = undefined
      }
    }
  }
  // Exclude Setext headings (content line + underline line).
  for (let i = 0; i < spans.length - 1; i++) {
    const current = spans[i]!
    const next = spans[i + 1]!
    if (
      !excluded.has(current.line)
      && !excluded.has(next.line)
      && current.text.trim().length > 0
      && !HEADING_RE.test(current.text)
      && !SPEAKER_RE.test(current.text)
      && !CHOICE_LINE_RE.test(current.text)
      && !BLOCKQUOTE_RE.test(current.text)
      && SETEXT_UNDERLINE_RE.test(next.text)
    ) {
      excluded.add(current.line)
      excluded.add(next.line)
    }
    // Also exclude `---` style Setext underline even if thematic-break pass already marked `next`.
    else if (
      !excluded.has(current.line)
      && current.text.trim().length > 0
      && !HEADING_RE.test(current.text)
      && !SPEAKER_RE.test(current.text)
      && !CHOICE_LINE_RE.test(current.text)
      && !BLOCKQUOTE_RE.test(current.text)
      && !THEMATIC_BREAK_RE.test(current.text)
      && /^ {0,3}(?:=+|-+)[ \t]*$/u.test(next.text)
    ) {
      excluded.add(current.line)
      excluded.add(next.line)
    }
  }
  return excluded
}

function hasHardBreak(node: ReturnType<typeof mdParseSync>['children'][number]): boolean {
  return node.type === 'break' || ('children' in node && node.children.some(hasHardBreak))
}

function parseEditableLine(span: LineSpan, next?: LineSpan): StoryQuickEditTarget | undefined {
  let body = span.text
  let trailingSuffix = ''
  let lineId: string | undefined

  const lineIdMatch = LINE_ID_SUFFIX_RE.exec(body)
  if (lineIdMatch) {
    trailingSuffix = body.slice(lineIdMatch.index)
    body = body.slice(0, lineIdMatch.index)
    lineId = lineIdMatch[1]
  }
  else {
    // A backslash at a paragraph boundary is literal. Ask Markdown about the
    // two adjacent lines only when the line actually ends in a backslash.
    let end = body.length
    while (end && (body[end - 1] === ' ' || body[end - 1] === '\t'))
      end--
    if (body.endsWith('\\') && next?.text.trim() && mdParseSync(`${body}\n${next.text}`).children.some(hasHardBreak))
      end--
    trailingSuffix = body.slice(end)
    body = body.slice(0, end)
  }

  const blockquote = BLOCKQUOTE_RE.exec(body)
  if (blockquote) {
    const prefix = blockquote[1]!
    const text = blockquote[2]!
    if (!text.trim())
      return undefined
    return {
      kind: 'line',
      line: span.line,
      lineKind: 'blockquote-narration',
      prefix,
      suffix: trailingSuffix,
      lineId,
      text,
      originalLine: span.text,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
    }
  }

  const paren = PAREN_NARRATION_RE.exec(body)
  if (paren) {
    const text = paren[2]!
    if (!text.trim())
      return undefined
    return {
      kind: 'line',
      line: span.line,
      lineKind: 'paren-narration',
      prefix: paren[1]!,
      suffix: `${paren[3]!}${trailingSuffix}`,
      lineId,
      text,
      originalLine: span.text,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
    }
  }

  const leading = /^\s*/u.exec(body)?.[0] ?? ''
  const text = body.slice(leading.length)
  if (!text.trim() || SCENE_RE.test(text.trim()))
    return undefined

  return {
    kind: 'line',
    line: span.line,
    lineKind: 'plain',
    prefix: leading,
    suffix: trailingSuffix,
    lineId,
    text,
    originalLine: span.text,
    startOffset: span.startOffset,
    endOffset: span.endOffset,
  }
}

/**
 * Inspect a 1-indexed line of an `.adv.md` file for thin single-line surgical editing.
 * Excludes frontmatter interiors (with optional BOM), fenced blocks, ATX/Setext headings,
 * thematic breaks, scenes, and blank lines. When pointing at a `@speaker` line, advances
 * only to the immediately adjacent non-blank dialogue line without crossing paragraph breaks.
 */
export function readStoryQuickEditTarget(content: string, line: number): StoryQuickEditTarget | undefined {
  if (!Number.isInteger(line) || line < 1)
    return undefined
  const spans = splitLineSpans(content)
  if (line > spans.length)
    return undefined
  const excluded = buildExcludedLines(spans)
  let span = spans[line - 1]!
  if (excluded.has(span.line))
    return undefined

  // Advance only to the immediately following line after `@speaker`; never cross blank lines.
  if (SPEAKER_RE.test(span.text)) {
    const nextSpan = spans[line]
    if (
      !nextSpan
      || !nextSpan.text.trim()
      || excluded.has(nextSpan.line)
      || SPEAKER_RE.test(nextSpan.text)
      || HEADING_RE.test(nextSpan.text)
      || CHOICE_LINE_RE.test(nextSpan.text)
    ) {
      return undefined
    }
    span = nextSpan
  }

  const trimmed = span.text.trim()
  if (!trimmed || HEADING_RE.test(span.text))
    return undefined

  const choice = CHOICE_LINE_RE.exec(span.text)
  if (choice) {
    const body = choice[2]!.trimEnd()
    const link = CHOICE_LINK_RE.exec(body)
    // Leave richer Markdown to the source editor instead of flattening it into a plain choice.
    if (!link && /[[\]]/u.test(body))
      return undefined
    return {
      kind: 'choice',
      line: span.line,
      prefix: choice[1]!,
      suffix: choice[2]!.slice(body.length),
      label: link?.[1] ?? body,
      target: link?.[2] ?? '',
      originalLine: span.text,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
    }
  }
  return parseEditableLine(span, spans[span.line])
}

function assertSingleLine(value: string, field: string): void {
  if (/[\r\n\0]/u.test(value))
    throw new Error(`ADV_QUICK_EDIT_MULTILINE: "${field}" must stay on a single line. Open source or use an AI proposal for multi-line edits.`)
}

/**
 * Replace only the exact character span of the target line so untouched line endings,
 * structural delimiters, `{#line_...}` identities, and unrelated bytes remain intact.
 */
export function patchStoryQuickEditLine(
  content: string,
  target: StoryQuickEditTarget,
  next: { text?: string, label?: string, target?: string },
  options?: { chapterId?: string },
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
    if ((!destination && target.target) || destination.includes(')'))
      throw new Error('ADV_QUICK_EDIT_INVALID_CHOICE: Choice target cannot be empty or contain ")".')
    if (destination) {
      const parsedTarget = parseRuntimeTarget(destination, options?.chapterId || 'chapter')
      if (!parsedTarget.ok)
        throw new Error(`ADV_QUICK_EDIT_INVALID_CHOICE: ${parsedTarget.message}`)
    }
    replacement = target.prefix + (destination ? `[${label}](${destination})` : label) + target.suffix
  }
  else {
    const text = next.text ?? target.text
    assertSingleLine(text, 'text')
    if (!text.trim())
      throw new Error('ADV_QUICK_EDIT_EMPTY: Line content cannot be empty. Open source to delete lines.')
    if (text.includes('{#line_'))
      throw new Error('ADV_QUICK_EDIT_INVALID_LINE: Quick edit preserves line identities automatically; do not include "{#line_".')
    if (target.lineKind === 'paren-narration' && text.includes('）'))
      throw new Error('ADV_QUICK_EDIT_INVALID_LINE: Narration text cannot contain a closing full-width parenthesis "）".')
    if (
      target.lineKind === 'plain'
      && (
        HEADING_RE.test(text)
        || SPEAKER_RE.test(text)
        || FENCE_OPEN_RE.test(text)
        || BLOCKQUOTE_RE.test(text)
        || THEMATIC_BREAK_RE.test(text)
        || CHOICE_LINE_RE.test(text)
        || SCENE_RE.test(text.trim())
        || PAREN_NARRATION_RE.test(text)
      )
    ) {
      throw new Error('ADV_QUICK_EDIT_INVALID_LINE: Quick edit cannot convert this line into a different Markdown block or node kind.')
    }
    if (
      target.lineKind === 'blockquote-narration'
      && (HEADING_RE.test(text) || FENCE_OPEN_RE.test(text) || THEMATIC_BREAK_RE.test(text))
    ) {
      throw new Error('ADV_QUICK_EDIT_INVALID_LINE: Narration text cannot start with heading, code fence, or thematic break syntax.')
    }
    replacement = `${target.prefix}${text}${target.suffix}`
  }

  return `${content.slice(0, target.startOffset)}${replacement}${content.slice(target.endOffset)}`
}
