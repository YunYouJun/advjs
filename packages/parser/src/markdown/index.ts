import type { Root } from 'mdast'
import rehypeStringify from 'rehype-stringify'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { normalizeMarkdownSource, restoreSourceOffsets } from './source'

export { createMarkdownOffsetMapper, markdownContentStart, normalizeMarkdownSource } from './source'

export interface MarkdownParseOptions {
  /** Preserve physical breaks in phrasing content as positioned mdast nodes. */
  breaks: boolean
}

/**
 * Synchronous adapter for a fixed syntax configuration. Input uses LF without
 * a BOM. Return a fresh, mutable mdast with UTF-16 positions for each parse.
 */
export interface MarkdownParser {
  readonly parse: (source: string, options?: MarkdownParseOptions) => Root
}

function createRemark() {
  return unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm)
}

const remarkProcessor = createRemark().freeze()
const scriptProcessor = createRemark()
  .data('fromMarkdownExtensions', [{
    enter: {
      lineEnding(token) {
        const parent = this.stack.at(-1)
        if (!parent || this.data.atHardBreak || this.data.setextHeadingSlurpLineEnding || !this.config.canContainEols.includes(parent.type))
          return
        // Only a link label is phrasing content among Remark's temporary
        // buffers. Code, alt text, destinations and YAML use literal newlines.
        if (parent.type === 'fragment' && (this.stack.at(-2)?.type !== 'link' || this.data.inReference))
          return
        // Mark the source boundary before GFM can split decoded text into
        // positionless auto-links. The regular exit handler finishes the range.
        this.enter({ type: 'break' }, token)
        this.exit(token)
        this.data.atHardBreak = true
      },
    },
  }])
  .freeze()

export const remarkMarkdownParser: MarkdownParser = Object.freeze({
  parse: (source: string, options?: MarkdownParseOptions) => (options?.breaks ? scriptProcessor : remarkProcessor).parse(source),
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
export function mdParseSync(content: string, parser: MarkdownParser = remarkMarkdownParser, options?: MarkdownParseOptions): Root {
  const normalized = normalizeMarkdownSource(content)
  const tree = parser.parse(normalized, options)
  if (normalized.length !== content.length)
    restoreSourceOffsets(tree, content)
  return tree
}
