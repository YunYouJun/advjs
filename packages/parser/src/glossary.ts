import type { AdvAst } from '@advjs/types'
import type { Content, FootnoteDefinition, Paragraph, Root } from 'mdast'
import type { MarkdownParser } from './markdown'
import { remark } from 'remark'
import { readGlossaryContent } from './glossary-content'
import { mdParseSync, remarkMarkdownParser } from './markdown'
import { markdownContentStart } from './markdown/source'

/** Legacy safe text fallback: never HTML, link destinations or author notes. */
function plainText(node: Content): string {
  if (node.type === 'break')
    return '\n'
  if (node.type === 'html')
    return ''
  if (node.type === 'image')
    return node.alt ?? ''
  if ('value' in node)
    return String(node.value)
  if ('children' in node)
    return node.children.filter(child => child.type !== 'footnoteDefinition').map(child => plainText(child as Content)).join(node.type === 'footnoteDefinition' ? '\n\n' : '')
  return ''
}

/** Copy semantic Markdown nodes, deliberately discarding URLs, HTML and notes. */
function glossaryContentAst(definition: FootnoteDefinition): AdvAst.GlossaryContent | undefined {
  let remaining = 1024
  let exceeded = false
  const enter = (depth: number) => {
    if (--remaining < 0 || depth > 12) {
      exceeded = true
      return false
    }
    return true
  }
  const inline = (node: Content, depth: number): AdvAst.GlossaryInline[] => {
    if (!enter(depth) || node.type === 'html' || node.type === 'footnoteDefinition' || node.type === 'definition')
      return []
    if (node.type === 'text' || node.type === 'inlineCode')
      return [{ type: node.type, value: node.value }]
    if (node.type === 'image' || node.type === 'imageReference')
      return node.alt ? [{ type: 'text', value: node.alt }] : []
    if (node.type === 'break')
      return [{ type: 'text', value: '\n' }]
    if ('children' in node) {
      const children = node.children.flatMap(child => inline(child as Content, depth + 1))
      if (!children.length)
        return []
      return node.type === 'strong' || node.type === 'emphasis'
        ? [{ type: node.type, children }]
        : children
    }
    return []
  }
  const block = (node: Content, depth: number): AdvAst.GlossaryBlock[] => {
    if (!enter(depth) || node.type === 'html' || node.type === 'footnoteDefinition' || node.type === 'definition')
      return []
    if (node.type === 'list') {
      const children = node.children.map(item => ({ type: 'listItem' as const, children: item.children.flatMap(child => block(child, depth + 1)) })).filter(item => item.children.length)
      return children.length ? [{ type: 'list', ordered: Boolean(node.ordered), ...(node.ordered && node.start !== null && node.start !== undefined ? { start: node.start } : {}), children }] : []
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      const children = node.children.flatMap(child => inline(child, depth + 1))
      return children.length ? [{ type: 'paragraph', children }] : []
    }
    if ('children' in node)
      return node.children.flatMap(child => block(child as Content, depth + 1))
    // Unsupported block constructs retain inert text, rather than renderer code.
    if ('value' in node)
      return [{ type: 'paragraph', children: [{ type: 'text', value: String(node.value) }] }]
    return []
  }
  const content = definition.children.flatMap(node => block(node, 0))
  if (exceeded)
    return undefined
  // Leave ordinary plain-text definitions byte-compatible with old programs.
  if (content.length === 1 && content[0].type === 'paragraph' && content[0].children.every(node => node.type === 'text'))
    return undefined
  return readGlossaryContent(content)
}

let glossaryRemark: ReturnType<typeof remark> | undefined
const MAX_FOOTNOTE_LABEL_CACHE = 512
const MAX_GLOSSARY_CONTENT_CACHE = 16

interface ExtractedGlossaryItem {
  identifier: string
  label?: string | null
  position: FootnoteDefinition['position']
  entry: AdvAst.GlossaryDefinition
}

const caches = new WeakMap<MarkdownParser, {
  declarations: Map<string, boolean>
  glossaries: Map<string, ExtractedGlossaryItem[]>
}>()

function cacheFor(parser: MarkdownParser) {
  let cache = caches.get(parser)
  if (!cache) {
    cache = { declarations: new Map(), glossaries: new Map() }
    caches.set(parser, cache)
  }
  return cache
}

function extractSafeGlossaryText(
  node: AdvAst.GlossaryBlock | AdvAst.GlossaryInline | { type: 'listItem', children: AdvAst.GlossaryBlock[] },
): string {
  if ('value' in node)
    return node.value
  return node.children
    .map(extractSafeGlossaryText)
    .join(node.type === 'paragraph' || node.type === 'strong' || node.type === 'emphasis' ? '' : '\n\n')
}

function extractGlossaryItem(definition: FootnoteDefinition): ExtractedGlossaryItem {
  const content = glossaryContentAst(definition)
  // Rich fallback must derive from the same public tree as transport, so
  // discarded HTML/URLs and block layout cannot alter export hashes.
  const text = content ? content.map(extractSafeGlossaryText).join('\n\n').trim() : plainText(definition).trim()
  return {
    identifier: definition.identifier,
    label: definition.label,
    position: definition.position,
    entry: { text, ...(content ? { content } : {}) },
  }
}

function cloneGlossaryNode<T extends AdvAst.GlossaryBlock | AdvAst.GlossaryInline | { type: 'listItem', children: AdvAst.GlossaryBlock[] }>(node: T): T {
  return 'children' in node
    ? { ...node, children: node.children.map(child => cloneGlossaryNode(child)) }
    : { ...node }
}

function cloneGlossaryEntry(entry: AdvAst.GlossaryDefinition): AdvAst.GlossaryDefinition {
  return entry.content
    ? { text: entry.text, content: entry.content.map(node => cloneGlossaryNode(node)) }
    : { text: entry.text }
}

function mayContainDefinitions(source: string, parser: MarkdownParser) {
  // Only the default GFM grammar is known to require this literal marker.
  return parser !== remarkMarkdownParser || source.includes('[^')
}

function getSharedGlossaryItems(glossaryContent: string, parser: MarkdownParser): ExtractedGlossaryItem[] {
  const { glossaries } = cacheFor(parser)
  const cached = glossaries.get(glossaryContent)
  if (cached)
    return cached
  const ast = mdParseSync(glossaryContent, parser)
  const items: ExtractedGlossaryItem[] = []
  for (const node of ast.children) {
    if (node.type === 'footnoteDefinition')
      items.push(extractGlossaryItem(node as FootnoteDefinition))
  }
  if (glossaries.size >= MAX_GLOSSARY_CONTENT_CACHE)
    glossaries.clear()
  glossaries.set(glossaryContent, items)
  return items
}

function isValidFootnoteDeclaration(declaration: string, parser: MarkdownParser): boolean {
  const { declarations } = cacheFor(parser)
  const cached = declarations.get(declaration)
  if (cached !== undefined)
    return cached
  const parsed = mdParseSync(declaration, parser)
  const valid = parsed.children.length === 1 && parsed.children[0].type === 'footnoteDefinition'
  if (declarations.size >= MAX_FOOTNOTE_LABEL_CACHE)
    declarations.clear()
  declarations.set(declaration, valid)
  return valid
}

function hasUnresolvedFootnoteText(node: Content): boolean {
  if (node.type === 'text')
    return node.value.includes('[^')
  if ('children' in node)
    return (node.children as Content[]).some(hasUnresolvedFootnoteText)
  return false
}

function countNewlines(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] !== '\n'))
      count++
  }
  return count
}

function remapParagraphPositions(
  node: Content,
  startLine: number,
  startOffset: number,
  targetPosition: NonNullable<Paragraph['position']>,
) {
  if (node.position) {
    for (const point of [node.position.start, node.position.end]) {
      if (point.line === startLine)
        point.column += targetPosition.start.column - 1
      point.line += targetPosition.start.line - startLine
      if (point.offset !== undefined)
        point.offset += (targetPosition.start.offset ?? 0) - startOffset
    }
  }
  if ('children' in node) {
    for (const child of node.children)
      remapParagraphPositions(child as Content, startLine, startOffset, targetPosition)
  }
}

export function prepareGlossary(content: string, glossaryContent: string, parser: MarkdownParser = remarkMarkdownParser): {
  definitions: Map<string, AdvAst.GlossaryDefinition>
  diagnostics: NonNullable<AdvAst.Root['glossaryDiagnostics']>
  ast: Root
} {
  const ast = mdParseSync(content, parser, { breaks: true })
  const definitions = new Map<string, AdvAst.GlossaryDefinition>()
  const diagnostics: NonNullable<AdvAst.Root['glossaryDiagnostics']> = []

  const recordDefinition = (item: ExtractedGlossaryItem, isShared: boolean) => {
    if (definitions.has(item.identifier)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_DUPLICATE_GLOSSARY_DEFINITION',
        message: `Duplicate glossary definition: ${item.label ?? item.identifier}`,
        position: item.position && { start: { ...item.position.start }, end: { ...item.position.end } },
        source: isShared ? 'glossary' : undefined,
      })
    }
    else {
      definitions.set(item.identifier, isShared ? cloneGlossaryEntry(item.entry) : item.entry)
    }
  }

  for (const node of ast.children) {
    if (node.type === 'footnoteDefinition')
      recordDefinition(extractGlossaryItem(node as FootnoteDefinition), false)
  }
  if (glossaryContent && mayContainDefinitions(glossaryContent, parser)) {
    for (const item of getSharedGlossaryItems(glossaryContent, parser))
      recordDefinition(item, true)
  }

  // Resolve only actual paragraph AST nodes. Prepending synthetic declarations
  // lets the native parser decide whether a candidate is an escaped marker,
  // inline code, or a real reference (including unresolved references). Unlike
  // appending to a whole chapter, an unclosed fence cannot swallow declarations.
  if (content.includes('[^')) {
    const linkDefinitions = ast.children.filter(node => node.type === 'definition').map(node => content.slice(node.position?.start.offset, node.position?.end.offset)).join('\n\n')
    const allDeclarations = new Set<string>()
    const batchItems: Array<{
      paragraph: Paragraph
      position: NonNullable<Paragraph['position']>
      raw: string
      startOffset: number
      startLine: number
    }> = []

    for (const paragraph of ast.children) {
      if (paragraph.type !== 'paragraph' || !paragraph.position || !hasUnresolvedFootnoteText(paragraph))
        continue
      const position = paragraph.position
      const raw = content.slice(position.start.offset, position.end.offset)
      let hasCandidate = false
      // This scan proposes labels only; the native parser validates every
      // declaration, including escaped brackets and invalid/space-containing IDs.
      for (let start = raw.indexOf('[^'); start !== -1; start = raw.indexOf('[^', start + 2)) {
        for (let end = start + 2; end < raw.length && end - start <= 1002; end++) {
          if (raw[end] === '\\' && ['[', ']', '\\'].includes(raw[end + 1])) {
            end++
            continue
          }
          if (raw[end] === '[' || raw[end] === '\n' || raw[end] === '\r')
            break
          if (raw[end] !== ']')
            continue
          const declaration = `${raw.slice(start, end + 1)}: .`
          if (isValidFootnoteDeclaration(declaration, parser)) {
            allDeclarations.add(declaration)
            hasCandidate = true
          }
          break
        }
      }
      if (hasCandidate)
        batchItems.push({ paragraph, position, raw, startOffset: 0, startLine: 0 })
    }

    if (batchItems.length) {
      const separator = '\n\n<!--adv-p-->\n\n'
      const prefix = `${linkDefinitions}\n\n${[...allDeclarations].join('\n\n')}\n\n`
      const prefixLines = countNewlines(prefix)
      let batched = prefix
      let currentLine = prefixLines + 1
      for (let i = 0; i < batchItems.length; i++) {
        const item = batchItems[i]
        item.startOffset = batched.length
        item.startLine = currentLine
        batched += item.raw
        currentLine += countNewlines(item.raw)
        if (i < batchItems.length - 1) {
          batched += separator
          currentLine += 4
        }
      }
      const batchedAst = mdParseSync(batched, parser, { breaks: true })
      const parsedByOffset = new Map<number, Paragraph>()
      for (const node of batchedAst.children) {
        if (node.type === 'paragraph' && node.position?.start.offset !== undefined)
          parsedByOffset.set(node.position.start.offset, node)
      }
      for (const item of batchItems) {
        let parsed = parsedByOffset.get(item.startOffset)
        let startLine = item.startLine
        let startOffset = item.startOffset
        if (!parsed) {
          parsed = mdParseSync(prefix + item.raw, parser, { breaks: true }).children.find((node): node is Paragraph => node.type === 'paragraph' && (node.position?.start.offset ?? -1) >= prefix.length)
          startLine = prefixLines + 1
          startOffset = prefix.length
        }
        if (!parsed)
          continue
        for (const child of parsed.children)
          remapParagraphPositions(child, startLine, startOffset, item.position)
        item.paragraph.children = parsed.children
      }
    }
  }
  return { definitions, diagnostics, ast }
}

/** Preserve author source separately; only referenced safe content crosses to a player. */
export function projectGlossarySource(content: string, references: ReadonlyMap<string, string | AdvAst.GlossaryDefinition>, parser: MarkdownParser = remarkMarkdownParser): string {
  if (!references.size && !mayContainDefinitions(content, parser))
    return content
  const ast = mdParseSync(content, parser)
  const ranges: Array<{ start: number, end: number }> = []
  const collect = (node: Content | Root) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (node.type === 'footnoteDefinition' && start !== undefined && end !== undefined)
      ranges.push({ start, end })
    if ('children' in node)
      node.children.forEach(child => collect(child as Content))
  }
  collect(ast)
  ranges.sort((left, right) => left.start - right.start || right.end - left.end)
  const merged: typeof ranges = []
  for (const range of ranges) {
    const previous = merged.at(-1)
    if (previous && range.start <= previous.end)
      previous.end = Math.max(previous.end, range.end)
    else
      merged.push({ ...range })
  }
  let projected = content
  // Nested definitions can overlap their parent definition. Replace their union
  // once, backwards, retaining unrelated bytes, line endings and UTF-16 offsets.
  for (const { start, end } of merged.reverse()) {
    projected = projected.slice(0, start)
      + content.slice(start, end).replace(/[^\r\n]/gu, value => ' '.repeat(value.length))
      + projected.slice(end)
  }
  const escape = (text: string) => text.replace(/([\\`*{}[\]()#+.!_<>&~-])/gu, '\\$1')
  const definitions = [...references].map(([id, definition]) => {
    const text = typeof definition === 'string' ? definition : definition.text
    const content = typeof definition === 'string' ? undefined : readGlossaryContent(definition.content)
    // remark escapes literal Markdown punctuation and code delimiters. Only
    // allowlisted AST nodes enter it; raw HTML/URLs/author source never do.
    const markdown = content
      ? (glossaryRemark ??= remark().freeze()).stringify({ type: 'root', children: content } as Root).trimEnd()
      : escape(text)
    return `[^${id}]: ${markdown.replaceAll('\n', '\n    ')}`
  }).join('\n\n')
  if (!definitions)
    return projected
  // Keep YAML frontmatter at document start and definitions outside any story
  // code fence. All source files remain separate in the existing chapter model.
  const frontmatter = ast.children[0]?.type === 'yaml' ? ast.children[0] : undefined
  const offset = frontmatter?.position?.end.offset ?? markdownContentStart(content)
  return `${projected.slice(0, offset)}\n\n${definitions}\n\n${projected.slice(offset)}`
}
