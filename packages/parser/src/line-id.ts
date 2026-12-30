import type { AdvAst } from '@advjs/types'

const lineIdPattern = /^line_[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u
const markerPattern = /\{#line_[^}\r\n]*\}/gu

export function isDialogueLineId(value: unknown): value is string {
  return typeof value === 'string' && lineIdPattern.test(value)
}

export class AdvLineIdSyntaxError extends Error {
  readonly code = 'ADV_RUNTIME_INVALID_LINE_ID'
  line = 1
  column = 1

  constructor(message: string) {
    super(message)
    this.name = 'AdvLineIdSyntaxError'
  }
}

/** Parse exactly one final token. Never infer an identity from text or position. */
export function parseDialogueLineIdentity(text: string): { text: string, lineId?: string } {
  if (!text.includes('{#line_'))
    return { text }
  const markers = [...text.matchAll(markerPattern)]
  if (!markers.length)
    throw new AdvLineIdSyntaxError('A dialogue line identity must be a complete final {#line_<uuidv7>} token')
  const marker = markers[0]
  const lineId = marker[0].slice(2, -1)
  if (markers.length !== 1 || !isDialogueLineId(lineId)
    || text.slice(marker.index + marker[0].length).trim()
    || (marker.index > 0 && !/\s/u.test(text[marker.index - 1]))) {
    throw new AdvLineIdSyntaxError('A dialogue requires at most one final {#line_<uuidv7>} token with a valid UUIDv7')
  }
  // Consume the one separator that the writer appends. Whitespace before it
  // may have come from a character reference and belongs to the line.
  return { text: text.slice(0, marker.index).replace(/[ \t]$/u, ''), lineId }
}

// Emit literal text, including entities, without creating new Markdown blocks
// or reinterpreting escapes as formatting. Only an authored break emits LF.
function writeText(value: string): string {
  return value
    .replace(/[\\\x60*_~[\]<>|]/gu, '\\$&')
    .replace(/^(?:[#=+-]|:(?=-)|\d{1,9}[.)](?=\s|$))/u, token => `${token.slice(0, -1)}\\${token.at(-1)}`)
    // A literal GFM URL would swallow adjacent escapes and character references.
    .replace(/https?(?=:\/\/)|www(?=\.)/giu, '$&\\')
    .replaceAll('&', '&amp;')
    .replace(/^[ \t]|[ \t]$/gu, char => char === ' ' ? '&#32;' : '&#9;')
    .replaceAll('\n', '&#10;')
    .replaceAll('\r', '&#13;')
}

function dialogueText(node: AdvAst.Dialog): string {
  let result = ''
  for (const child of node.children) {
    if (child.type === 'break')
      result += '\n'
    else if (child.type === 'glossaryReference')
      result += `[^${child.sourceLabel ?? child.value.slice(1, -1)}]`
    else
      result += writeText(child.value)
  }
  return result
}

/** Authoring serializer used by both hosts when a dialogue is edited or moved. */
export function stringifyDialogue(node: AdvAst.Dialog | AdvAst.Narration): string {
  if (node.lineId !== undefined && !isDialogueLineId(node.lineId))
    throw new AdvLineIdSyntaxError(`Invalid dialogue line ID: ${node.lineId}`)
  const marker = node.lineId ? ` {#${node.lineId}}` : ''
  if (node.type === 'dialog') {
    const status = node.character.status ? `(${writeText(node.character.status)})` : ''
    return `@${writeText(node.character.name)}${status}\n${dialogueText(node)}${marker}`
  }
  return node.children.map(line => `> ${writeText(line)}`).join('\n') + marker
}
