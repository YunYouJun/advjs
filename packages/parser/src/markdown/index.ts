import type { Root } from 'mdast'
import rehypeStringify from 'rehype-stringify'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { normalizeMarkdownSource, restoreSourceOffsets } from './source'

export { createMarkdownOffsetMapper, normalizeMarkdownSource } from './source'

/**
 * Synchronous adapter for a fixed syntax configuration. Input uses LF without
 * a BOM. Return a fresh, mutable mdast with UTF-16 positions for each parse.
 */
export interface MarkdownParser {
  readonly parse: (source: string) => Root
}

const remarkProcessor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter)
  .use(remarkGfm)
  .freeze()

export const remarkMarkdownParser: MarkdownParser = Object.freeze({
  parse: (source: string) => remarkProcessor.parse(source),
})

function createRenderer() {
  return unified().use(remarkRehype).use(rehypeStringify).freeze()
}

let renderer: ReturnType<typeof createRenderer> | undefined

export async function mdRender(content: string, parser?: MarkdownParser) {
  renderer ??= createRenderer()
  return renderer.stringify(await renderer.run(mdParseSync(content, parser)))
}

export async function mdParse(content: string, parser?: MarkdownParser): Promise<Root> {
  return mdParseSync(content, parser)
}

/** Syntax-only parse with offsets into the unmodified input. */
export function mdParseSync(content: string, parser: MarkdownParser = remarkMarkdownParser): Root {
  const normalized = normalizeMarkdownSource(content)
  const tree = parser.parse(normalized)
  if (normalized.length !== content.length)
    restoreSourceOffsets(tree, content)
  return tree
}
