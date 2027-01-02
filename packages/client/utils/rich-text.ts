import type { AdvAst } from '@advjs/types'
import type { GlossaryReference } from './glossary'
import { glossaryReferences } from './glossary'

export type InlineMark = AdvAst.RuntimeInlineMark
export type InlineCue = AdvAst.RuntimeInlineCue
export type InlineToneRole = AdvAst.InlineToneRole
export type InlineSpeedRate = AdvAst.InlineSpeedRate

export const MAX_RUBY_ANNOTATION_LENGTH = 64
export const MAX_INLINE_CUES = 64
export const MAX_INLINE_WAIT_MS = 15_000
export const MIN_WAIT_MS = 50
export const MAX_WAIT_MS = 5000

const SIMPLE_MARK_TYPES = new Set(['strong', 'em', 'del', 'code'])
const TONE_ROLES = new Set<InlineToneRole>(['accent', 'muted', 'whisper', 'shout', 'danger'])
const SPEED_RATES = new Set<InlineSpeedRate>(['slow', 'normal', 'fast', 'instant'])

function isSurrogateSplit(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length)
    return false
  const prev = text.charCodeAt(offset - 1)
  const next = text.charCodeAt(offset)
  return prev >= 0xD800 && prev <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF
}

/** Validate untrusted inline marks from a RuntimeProgram against canonical plain text. */
export function validateInlineMarks(value: unknown, text: string): InlineMark[] {
  if (!Array.isArray(value))
    return []
  const result: InlineMark[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object')
      continue
    const raw = item as Record<string, unknown>
    if (typeof raw.type !== 'string' || !Number.isInteger(raw.start) || !Number.isInteger(raw.end))
      continue
    const start = raw.start as number
    const end = raw.end as number
    if (start < 0 || end <= start || end > text.length || isSurrogateSplit(text, start) || isSurrogateSplit(text, end))
      continue

    if (SIMPLE_MARK_TYPES.has(raw.type)) {
      result.push({ type: raw.type as 'strong' | 'em' | 'del' | 'code', start, end })
      continue
    }
    if (raw.type === 'ruby') {
      if (typeof raw.annotation !== 'string' || !raw.annotation.trim() || raw.annotation.length > MAX_RUBY_ANNOTATION_LENGTH)
        continue
      // Reject overlapping ruby annotations that cannot share one <ruby> element cleanly.
      if (result.some(existing => existing.type === 'ruby' && start < existing.end && end > existing.start))
        continue
      result.push({ type: 'ruby', start, end, annotation: raw.annotation })
      continue
    }
    if (raw.type === 'tone' && typeof raw.role === 'string' && TONE_ROLES.has(raw.role as InlineToneRole)) {
      result.push({ type: 'tone', role: raw.role as InlineToneRole, start, end })
    }
  }
  return result
}

/** Validate untrusted inline cues from a RuntimeProgram with defensive limits. */
export function validateInlineCues(value: unknown, text: string): InlineCue[] {
  if (!Array.isArray(value))
    return []
  const result: InlineCue[] = []
  let totalWaitMs = 0
  for (const item of value) {
    if (result.length >= MAX_INLINE_CUES)
      break
    if (!item || typeof item !== 'object')
      continue
    const raw = item as Record<string, unknown>
    if (!Number.isInteger(raw.at))
      continue
    const at = raw.at as number
    if (at < 0 || at > text.length || isSurrogateSplit(text, at))
      continue
    if (raw.type === 'wait' && typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs)) {
      const durationMs = Math.round(raw.durationMs)
      if (durationMs < MIN_WAIT_MS || durationMs > MAX_WAIT_MS)
        continue
      if (totalWaitMs + durationMs > MAX_INLINE_WAIT_MS)
        continue
      totalWaitMs += durationMs
      result.push({ type: 'wait', at, durationMs })
      continue
    }
    if (raw.type === 'speed' && typeof raw.rate === 'string' && SPEED_RATES.has(raw.rate as InlineSpeedRate)) {
      result.push({ type: 'speed', at, rate: raw.rate as InlineSpeedRate })
    }
  }
  return result.sort((a, b) => a.at - b.at)
}

export interface RichCharToken {
  text: string
  start: number
  end: number
  strong?: boolean
  em?: boolean
  del?: boolean
  code?: boolean
  tone?: InlineToneRole
}

export type RichTextNode
  = | { kind: 'char', token: RichCharToken }
    | { kind: 'ruby', start: number, end: number, annotation: string, chars: RichCharToken[] }
    | { kind: 'glossary', start: number, end: number, reference: GlossaryReference, children: Array<{ kind: 'char', token: RichCharToken } | { kind: 'ruby', start: number, end: number, annotation: string, chars: RichCharToken[] }> }

function charStyleAt(offset: number, marks: readonly InlineMark[]): Omit<RichCharToken, 'text' | 'start' | 'end'> {
  const style: Omit<RichCharToken, 'text' | 'start' | 'end'> = {}
  for (const mark of marks) {
    if (offset < mark.start || offset >= mark.end)
      continue
    if (mark.type === 'strong')
      style.strong = true
    else if (mark.type === 'em')
      style.em = true
    else if (mark.type === 'del')
      style.del = true
    else if (mark.type === 'code')
      style.code = true
    else if (mark.type === 'tone')
      style.tone = mark.role
  }
  return style
}

function appendInlineRuns(
  out: RichTextNode[],
  text: string,
  from: number,
  to: number,
  marks: readonly InlineMark[],
  rubies: readonly Extract<InlineMark, { type: 'ruby' }>[],
): void {
  let offset = from
  while (offset < to) {
    const ruby = rubies.find(item => item.start === offset && item.end <= to)
    if (ruby) {
      const chars: RichCharToken[] = []
      let pos = ruby.start
      for (const ch of text.slice(ruby.start, ruby.end)) {
        chars.push({ text: ch, start: pos, end: pos + ch.length, ...charStyleAt(pos, marks) })
        pos += ch.length
      }
      out.push({ kind: 'ruby', start: ruby.start, end: ruby.end, annotation: ruby.annotation, chars })
      offset = ruby.end
      continue
    }
    const codePoint = text.codePointAt(offset)
    const step = codePoint !== undefined && codePoint > 0xFFFF ? 2 : 1
    const ch = text.slice(offset, offset + step)
    out.push({ kind: 'char', token: { text: ch, start: offset, end: offset + step, ...charStyleAt(offset, marks) } })
    offset += step
  }
}

/**
 * Build stable semantic containers (`<ruby>` and glossary `<button>`) so
 * character-level reveal and voice highlighting never split a ruby or create
 * duplicate tab stops for one glossary term.
 */
export function buildRichTextNodes(
  text: string,
  options?: { marks?: unknown, glossary?: unknown },
): RichTextNode[] {
  const marks = validateInlineMarks(options?.marks, text)
  const references = glossaryReferences(options?.glossary, text)
  const rubies = marks
    .filter((mark): mark is Extract<InlineMark, { type: 'ruby' }> => mark.type === 'ruby')
    .sort((a, b) => a.start - b.start)

  const nodes: RichTextNode[] = []
  let offset = 0
  for (const reference of references) {
    if (offset < reference.start)
      appendInlineRuns(nodes, text, offset, reference.start, marks, rubies)
    // Exclude ruby annotations that cross a glossary boundary so both containers stay well-formed.
    const innerRubies = rubies.filter(ruby => ruby.start >= reference.start && ruby.end <= reference.end)
    const children: RichTextNode[] = []
    appendInlineRuns(children, text, reference.start, reference.end, marks, innerRubies)
    nodes.push({
      kind: 'glossary',
      start: reference.start,
      end: reference.end,
      reference,
      children: children as Array<{ kind: 'char', token: RichCharToken } | { kind: 'ruby', start: number, end: number, annotation: string, chars: RichCharToken[] }>,
    })
    offset = reference.end
  }
  if (offset < text.length)
    appendInlineRuns(nodes, text, offset, text.length, marks, rubies)
  return nodes
}
