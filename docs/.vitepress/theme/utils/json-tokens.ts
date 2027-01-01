export type JsonTokenKind = 'key' | 'str' | 'num' | 'bool' | 'null' | 'muted'

export interface JsonToken {
  text: string
  kind?: JsonTokenKind
}

const JSON_TOKEN_RE = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])|\b(true|false)\b|\b(null)\b/g

/** Splits formatted JSON into lines of syntax-tagged tokens without pulling in Shiki. */
export function tokenizeJson(text: string): JsonToken[][] {
  return text.split('\n').map((line) => {
    const tokens: JsonToken[] = []
    let last = 0
    for (const m of line.matchAll(JSON_TOKEN_RE)) {
      if (m.index! > last)
        tokens.push({ text: line.slice(last, m.index) })
      if (m[1]) {
        tokens.push({ text: m[1], kind: m[2] ? 'key' : 'str' })
        if (m[2])
          tokens.push({ text: m[2], kind: 'muted' })
      }
      else if (m[3]) {
        tokens.push({ text: m[3], kind: 'num' })
      }
      else if (m[4]) {
        tokens.push({ text: m[4], kind: 'muted' })
      }
      else if (m[5]) {
        tokens.push({ text: m[5], kind: 'bool' })
      }
      else if (m[6]) {
        tokens.push({ text: m[6], kind: 'null' })
      }
      last = m.index! + m[0].length
    }
    if (last < line.length)
      tokens.push({ text: line.slice(last) })
    return tokens
  })
}

export function formatJsonTokens(value: unknown, space = 2): JsonToken[][] {
  const serialized = JSON.stringify(value, null, space)
  return serialized ? tokenizeJson(serialized) : []
}

/** Returns the unquoted key name if the token line starts a top-level object property. */
export function topLevelJsonKey(tokens: JsonToken[], indent = '  '): string | undefined {
  if (!indent)
    return undefined
  return tokens[0]?.text === indent && tokens[1]?.kind === 'key'
    ? tokens[1].text.slice(1, -1)
    : undefined
}
