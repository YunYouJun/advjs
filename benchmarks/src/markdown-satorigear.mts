import type { MarkdownParser } from '@advjs/parser'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Load a separately installed candidate only when requested by the benchmark. */
export async function loadSatoriGear(entry: string, breaks: boolean): Promise<MarkdownParser> {
  const { createParser } = await import(pathToFileURL(resolve(entry)).href)
  return createParser({
    features: { autolinkLiteral: true, footnote: true, frontmatter: true, strikethrough: true, table: true, taskList: true, breaks },
  })
}
