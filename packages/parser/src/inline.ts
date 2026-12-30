import type { AdvAst } from '@advjs/types'
import type { PhrasingContent, Text } from 'mdast'
import { parseDialogueLineIdentity } from './line-id'

type Inline = AdvAst.PhrasingContent
export interface InlineContext {
  glossary?: ReadonlyMap<string, AdvAst.GlossaryDefinition>
  source?: string
}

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

function appendLines(out: Inline[], node: Text, source?: string) {
  const { value, position } = node
  let from = 0
  if (position ? position.start.line !== position.end.line : source === undefined) {
    let point = position?.start
    for (let i = value.indexOf('\n'); i !== -1; i = value.indexOf('\n', i + 1)) {
      appendText(out, value.slice(from, i))
      const boundary: AdvAst.Break = { type: 'break', value: '\n' }
      if (source && point && position?.end.offset !== undefined) {
        boundary.position = softBreak(source, point, position.end.offset)
        point = boundary.position?.end
      }
      out.push(boundary)
      from = i + 1
    }
  }
  appendText(out, value.slice(from))
}

/** Flatten Markdown formatting once, retaining authored boundaries and glossary spans. */
export function readInline(nodes: PhrasingContent[], context?: InlineContext, out: Inline[] = []): Inline[] {
  for (const node of nodes) {
    if (node.type === 'text') {
      appendLines(out, node, context?.source)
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

export function inlineText(children: Inline[]): string {
  let value = ''
  for (const child of children)
    value += child.value
  return value
}

export function inlineLines(parts: Inline[]): string[] {
  const lines = ['']
  for (const part of parts) {
    if (part.type === 'break')
      lines.push('')
    else
      lines[lines.length - 1] += part.value
  }
  return lines
}

/** Remove one final authored identity without slicing through a glossary reference. */
export function takeLineId(children: Inline[]): string | undefined {
  if (!children.some(child => child.value.includes('{#line_')))
    return
  const text = inlineText(children)
  const identity = parseDialogueLineIdentity(text)
  let trim = text.length - identity.text.length
  while (trim > 0) {
    const last = children.at(-1)!
    if (last.value.length > trim) {
      last.value = last.value.slice(0, -trim)
      break
    }
    trim -= last.value.length
    children.pop()
  }
  return identity.lineId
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
