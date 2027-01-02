import type { AdvAst } from '@advjs/types'
import type { PhrasingContent, Text } from 'mdast'
import { AdvLineIdSyntaxError, parseDialogueLineIdentity } from './line-id'

type Inline = AdvAst.PhrasingContent
export interface InlineContext {
  glossary?: ReadonlyMap<string, AdvAst.GlossaryDefinition>
  source?: string
  syntaxVersion?: 1 | 2
  allowDirectives?: boolean
  diagnostics?: NonNullable<AdvAst.Root['inlineDiagnostics']>
}

const MAX_RUBY_ANNOTATION_LENGTH = 64
const MIN_WAIT_MS = 50
const MAX_WAIT_MS = 5000
const TONE_ROLES = new Set<AdvAst.InlineToneRole>(['accent', 'muted', 'whisper', 'shout', 'danger'])
const SPEED_RATES = new Set<AdvAst.InlineSpeedRate>(['slow', 'normal', 'fast', 'instant'])

function appendText(out: Inline[], value: string) {
  if (!value)
    return
  const tail = out.at(-1)
  if (tail?.type === 'text')
    tail.value += value
  else
    out.push({ type: 'text', value })
}

// Markdown text has already lost entity spelling and container prefixes.
// Advance through the corresponding raw span, never by the decoded length.
function softBreak(source: string, from: NonNullable<Text['position']>['start'], limit: number) {
  if (from.offset === undefined || from.offset < 0 || limit > source.length)
    return
  let offset = from.offset
  while (offset < limit && source[offset] !== '\r' && source[offset] !== '\n')
    offset++
  if (offset >= limit)
    return
  return {
    start: { line: from.line, column: from.column + offset - from.offset, offset },
    end: { line: from.line + 1, column: 1, offset: offset + (source.startsWith('\r\n', offset) ? 2 : 1) },
  }
}

/**
 * Inspect the raw Markdown span of a text node to tell literal `{` apart from
 * backslash escapes (`\{`) and HTML character references (`&#123;`, `&lbrace;`).
 */
function findRawBraceKinds(node: Text, source?: string): boolean[] | undefined {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (!source || start === undefined || end === undefined || start < 0 || end > source.length)
    return undefined
  const raw = source.slice(start, end)
  const kinds: boolean[] = []
  let i = 0
  while (i < raw.length) {
    if (raw[i] === '\\' && i + 1 < raw.length) {
      if (raw[i + 1] === '{')
        kinds.push(false)
      i += 2
      continue
    }
    if (raw[i] === '&') {
      const entity = /^&(?:#123|#x7b|lbrace);/iu.exec(raw.slice(i))
      if (entity) {
        kinds.push(false)
        i += entity[0].length
        continue
      }
      const other = /^&(?:#\d+|#x[\da-f]+|[a-z]+);/iu.exec(raw.slice(i))
      if (other) {
        i += other[0].length
        continue
      }
    }
    if (raw[i] === '{')
      kinds.push(true)
    i++
  }
  return kinds
}

function parseWaitDuration(raw: string): number | undefined {
  const trimmed = raw.trim()
  const msMatch = /^(\d+)(?:ms)?$/u.exec(trimmed)
  if (msMatch) {
    const ms = Number(msMatch[1])
    if (Number.isSafeInteger(ms) && ms >= MIN_WAIT_MS && ms <= MAX_WAIT_MS)
      return ms
    return undefined
  }
  const secMatch = /^(\d+(?:\.\d+)?)s$/u.exec(trimmed)
  if (secMatch) {
    const ms = Math.round(Number(secMatch[1]) * 1000)
    if (Number.isSafeInteger(ms) && ms >= MIN_WAIT_MS && ms <= MAX_WAIT_MS)
      return ms
    return undefined
  }
  return undefined
}

function pushInvalidDirective(context: InlineContext | undefined, message: string, position?: Text['position']) {
  context?.diagnostics?.push({
    code: 'ADV_RUNTIME_INVALID_INLINE_DIRECTIVE',
    message,
    ...(position ? { position } : {}),
  })
}

function parseBracedDirective(
  content: string,
  context: InlineContext | undefined,
  position?: Text['position'],
): Inline | 'invalid' | undefined {
  if (content.startsWith('#'))
    return undefined

  // Known keyword directives take precedence over `{base|annotation}` ruby.
  const colon = content.indexOf(':')
  if (colon > 0) {
    const key = content.slice(0, colon)
    const body = content.slice(colon + 1)

    if (key === 'wait') {
      const durationMs = parseWaitDuration(body)
      if (durationMs === undefined) {
        pushInvalidDirective(context, `Invalid wait directive "{wait:${body}}". Expected 50..5000 ms (e.g. {wait:400} or {wait:0.4s}).`, position)
        return 'invalid'
      }
      return { type: 'waitCue', durationMs, ...(position ? { position } : {}) }
    }

    if (key === 'speed') {
      const rate = body.trim() as AdvAst.InlineSpeedRate
      if (!SPEED_RATES.has(rate)) {
        pushInvalidDirective(context, `Invalid speed directive "{speed:${body}}". Expected slow, normal, fast, or instant.`, position)
        return 'invalid'
      }
      return { type: 'speedCue', rate, ...(position ? { position } : {}) }
    }

    if (TONE_ROLES.has(key as AdvAst.InlineToneRole)) {
      if (!body.length) {
        pushInvalidDirective(context, `Tone directive "{${key}:}" must not be empty.`, position)
        return 'invalid'
      }
      return {
        type: 'tone',
        role: key as AdvAst.InlineToneRole,
        children: [{ type: 'text', value: body }],
        ...(position ? { position } : {}),
      }
    }
  }

  // Ruby syntax: `{base|annotation}`.
  const pipe = content.indexOf('|')
  if (pipe !== -1) {
    if (content.includes('|', pipe + 1) || content.includes('{'))
      return undefined
    const base = content.slice(0, pipe)
    const annotation = content.slice(pipe + 1)
    if (!base.trim() || !annotation.trim()) {
      pushInvalidDirective(context, `Invalid ruby directive "{${content}}". Both base text and annotation are required.`, position)
      return 'invalid'
    }
    if (annotation.length > MAX_RUBY_ANNOTATION_LENGTH) {
      pushInvalidDirective(context, `Ruby annotation exceeds ${MAX_RUBY_ANNOTATION_LENGTH} UTF-16 code units.`, position)
      return 'invalid'
    }
    return {
      type: 'ruby',
      value: base,
      annotation,
      ...(position ? { position } : {}),
    }
  }

  return undefined
}

function appendDirectivesFromLine(
  out: Inline[],
  value: string,
  context: InlineContext | undefined,
  position: Text['position'] | undefined,
  braceKinds: boolean[] | undefined,
  braceCursor: { index: number },
) {
  let cursor = 0
  let i = 0
  while (i < value.length) {
    if (value[i] !== '{') {
      i++
      continue
    }
    const isLiteral = braceKinds ? braceKinds[braceCursor.index++] !== false : true
    if (!isLiteral) {
      i++
      continue
    }
    const close = value.indexOf('}', i + 1)
    if (close === -1) {
      i++
      continue
    }
    const inner = value.slice(i + 1, close)
    // Skip nested `{` inside an outer non-directive span so `{a {wait:100}}` still sees the inner token.
    if (inner.includes('{')) {
      i++
      continue
    }
    const parsed = parseBracedDirective(inner, context, position)
    if (!parsed) {
      i = close + 1
      continue
    }
    if (cursor < i)
      appendText(out, value.slice(cursor, i))
    if (parsed !== 'invalid')
      out.push(parsed)
    cursor = close + 1
    i = close + 1
  }
  if (cursor < value.length)
    appendText(out, value.slice(cursor))
}

function appendLines(out: Inline[], node: Text, context?: InlineContext) {
  const { value, position } = node
  const source = context?.source
  const parseDirectives = context?.syntaxVersion === 2 && context.allowDirectives !== false && value.includes('{')
  const braceKinds = parseDirectives ? findRawBraceKinds(node, source) : undefined
  const braceCursor = { index: 0 }
  let from = 0
  if (position ? position.start.line !== position.end.line : source === undefined) {
    let point = position?.start
    for (let i = value.indexOf('\n'); i !== -1; i = value.indexOf('\n', i + 1)) {
      const slice = value.slice(from, i)
      if (parseDirectives)
        appendDirectivesFromLine(out, slice, context, position, braceKinds, braceCursor)
      else
        appendText(out, slice)
      const boundary: AdvAst.Break = { type: 'break', value: '\n' }
      if (source && point && position?.end.offset !== undefined) {
        boundary.position = softBreak(source, point, position.end.offset)
        point = boundary.position?.end
      }
      out.push(boundary)
      from = i + 1
    }
  }
  const tail = value.slice(from)
  if (parseDirectives)
    appendDirectivesFromLine(out, tail, context, position, braceKinds, braceCursor)
  else
    appendText(out, tail)
}

/**
 * Flatten Markdown formatting for syntax: 1, or preserve semantic formatting,
 * ruby annotations and inline directives for syntax: 2.
 */
export function readInline(nodes: PhrasingContent[], context?: InlineContext, out: Inline[] = []): Inline[] {
  const v2 = context?.syntaxVersion === 2
  const allowDirectives = v2 && context?.allowDirectives !== false

  for (const node of nodes) {
    if (node.type === 'text') {
      appendLines(out, node, context)
    }
    else if (node.type === 'break') {
      out.push({ type: 'break', value: '\n', position: node.position })
    }
    else if (node.type === 'footnoteReference') {
      const definition = context?.glossary?.get(node.identifier)
      const label = node.label ?? node.identifier
      const reference: AdvAst.GlossaryReference = {
        type: 'glossaryReference',
        identifier: node.identifier,
        value: `[${label}]`,
        definition: definition?.text,
        definitionContent: definition?.content,
        position: node.position,
      }
      // The label is decoded for display, but the identifier tracks the
      // original Markdown spelling, including escapes and character references.
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      const source = context?.source
      if (start !== undefined && end !== undefined && source?.startsWith('[^', start) && source[end - 1] === ']') {
        const raw = source.slice(start + 2, end - 1)
        if (raw !== label)
          reference.sourceLabel = raw
      }
      out.push(reference)
    }
    else if (v2 && allowDirectives && (node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete')) {
      const children = readInline(node.children as PhrasingContent[], context, [])
      if (children.length)
        out.push({ type: node.type, children, position: node.position })
    }
    else if (v2 && allowDirectives && node.type === 'inlineCode') {
      out.push({ type: 'inlineCode', value: node.value, position: node.position })
    }
    else if ('children' in node) {
      readInline(node.children as PhrasingContent[], context, out)
    }
    else if (node.type === 'image' || node.type === 'imageReference') {
      appendText(out, node.alt ?? '')
    }
    else if ('value' in node) {
      appendText(out, node.value)
    }
  }
  return out
}

function nodeText(child: Inline): string {
  if (child.type === 'waitCue' || child.type === 'speedCue')
    return ''
  if ('children' in child)
    return inlineText(child.children)
  return child.value
}

export function inlineText(children: Inline[]): string {
  let value = ''
  for (const child of children)
    value += nodeText(child)
  return value
}

export function inlineLines(parts: Inline[]): string[] {
  const lines = ['']
  const visit = (list: Inline[]) => {
    for (const part of list) {
      if (part.type === 'break')
        lines.push('')
      else if (part.type === 'waitCue' || part.type === 'speedCue')
        continue
      else if ('children' in part)
        visit(part.children)
      else
        lines[lines.length - 1] += part.value
    }
  }
  visit(parts)
  return lines
}

function hasLineIdMarker(children: Inline[]): boolean {
  for (const child of children) {
    if (child.type === 'waitCue' || child.type === 'speedCue')
      continue
    if ('children' in child) {
      if (hasLineIdMarker(child.children))
        return true
    }
    else if (child.value.includes('{#line_')) {
      return true
    }
  }
  return false
}

function canTrimTrailingText(children: readonly Inline[], trim: number): boolean {
  let remaining = trim
  for (let i = children.length - 1; i >= 0 && remaining > 0; i--) {
    const last = children[i]
    if (last.type === 'waitCue' || last.type === 'speedCue')
      return false
    if ('children' in last) {
      const innerLen = inlineText(last.children).length
      const take = Math.min(remaining, innerLen)
      if (!canTrimTrailingText(last.children, take))
        return false
      remaining -= take
      continue
    }
    remaining -= last.value.length
  }
  return remaining <= 0
}

function trimTrailingText(children: Inline[], trim: number): number {
  while (trim > 0 && children.length) {
    const last = children.at(-1)!
    if (last.type === 'waitCue' || last.type === 'speedCue')
      break
    if ('children' in last) {
      const before = trim
      trim = trimTrailingText(last.children, trim)
      if (!last.children.length)
        children.pop()
      else if (trim === before)
        break
      continue
    }
    if (last.value.length > trim) {
      last.value = last.value.slice(0, -trim)
      return 0
    }
    trim -= last.value.length
    children.pop()
  }
  return trim
}

/** Remove one final authored identity without slicing through a glossary reference or trailing cue. */
export function takeLineId(children: Inline[]): string | undefined {
  if (!hasLineIdMarker(children))
    return
  const text = inlineText(children)
  const identity = parseDialogueLineIdentity(text)
  const toTrim = text.length - identity.text.length
  if (!identity.lineId || toTrim <= 0)
    return
  if (!canTrimTrailingText(children, toTrim))
    throw new AdvLineIdSyntaxError('A dialogue line identity must be a complete final {#line_<uuidv7>} token')
  trimTrailingText(children, toTrim)
  return identity.lineId
}

export function hasRichInline(children: Inline[]): boolean {
  for (const child of children) {
    if (child.type === 'strong' || child.type === 'emphasis' || child.type === 'delete'
      || child.type === 'inlineCode' || child.type === 'ruby' || child.type === 'tone'
      || child.type === 'waitCue' || child.type === 'speedCue' || child.type === 'glossaryReference') {
      return true
    }
  }
  return false
}

export function readSpeaker(value: string): AdvAst.Character | undefined {
  if (!value.startsWith('@') || /[\r\n]/u.test(value))
    return
  const header = value.slice(1).trim()
  const open = header.endsWith('）') ? header.indexOf('（') : header.endsWith(')') ? header.indexOf('(') : -1
  return {
    type: 'character',
    name: open < 0 ? header : header.slice(0, open).trim(),
    status: open < 0 ? '' : header.slice(open + 1, -1).trim(),
  }
}

export function readDialogue(parts: Inline[]): AdvAst.Dialog | undefined {
  if (parts[0]?.type !== 'text' || parts[1]?.type !== 'break')
    return
  const character = readSpeaker(parts[0].value)
  if (!character)
    return
  const children = parts.slice(2)
  const lineId = takeLineId(children)
  return { type: 'dialog', character, children, ...(lineId ? { lineId } : {}) }
}
