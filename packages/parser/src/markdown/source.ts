import type { Content, Root } from 'mdast'

/** Some concatenation tools leave more than one signature at the start. */
export function markdownContentStart(source: string) {
  let start = 0
  while (source.charCodeAt(start) === 0xFEFF)
    start++
  return start
}

/** The parser sees LF and no file signature. Keep all other whitespace verbatim. */
export function normalizeMarkdownSource(source: string): string {
  const text = source.slice(markdownContentStart(source))
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
}

/** Map 1-based parser coordinates to a UTF-16 offset in this exact string. */
export function createMarkdownOffsetMapper(source: string) {
  const starts = [markdownContentStart(source)]
  const ends: number[] = []
  for (const match of source.matchAll(/\r\n?|\n/g)) {
    ends.push(match.index)
    starts.push(match.index + match[0].length)
  }
  ends.push(source.length)
  return (line: number, column: number) => {
    const index = Math.min(Math.max(line - 1, 0), starts.length - 1)
    return Math.min(starts[index] + Math.max(column - 1, 0), ends[index])
  }
}

/** Lines and columns refer to visible text. Offsets must index the original JS string. */
export function restoreSourceOffsets(tree: Root, source: string) {
  const offset = createMarkdownOffsetMapper(source)
  const visit = (node: Root | Content) => {
    if (node.position) {
      for (const point of [node.position.start, node.position.end])
        point.offset = offset(point.line, point.column)
    }
    if ('children' in node)
      node.children.forEach(visit)
  }
  visit(tree)
}
