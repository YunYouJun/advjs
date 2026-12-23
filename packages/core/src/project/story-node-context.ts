import type {
  AdvProjectCompileOptions,
  AdvProjectCompileResult,
  AdvProjectDiagnostic,
  AdvProjectFileMap,
  RuntimeAddress,
  RuntimeNode,
} from '@advjs/types'
import { parseChapterMd } from '@advjs/parser'
import { compileProject, discoverProjectRevisionFiles, normalizeProjectFileMap, resolveCompiledProjectRoot } from './compile'

export const STORY_CONTEXT_LIMITS = {
  maxBytes: 128 * 1024,
  defaultMaxBytes: 32 * 1024,
  defaultContextLines: 12,
  maxContextLines: 40,
  maxSnippetBytes: 16 * 1024,
  maxPlotSummaryBytes: 2048,
  maxEdges: 16,
  maxDiagnostics: 20,
} as const

export interface StoryNodeContextInput {
  files: AdvProjectFileMap
  chapterId: string
  nodeId?: string
  choiceId?: string
  compilation?: AdvProjectCompileResult
  sourcePath?: string
  sourceLine?: number
  compileOptions?: AdvProjectCompileOptions
  contextLines?: number
  maxBytes?: number
}

export interface StoryNodeContextEdge {
  direction: 'incoming' | 'outgoing'
  from: RuntimeAddress
  to: RuntimeAddress
  kind: 'next' | 'choice' | 'jump'
  label?: string
  choiceId?: string
  conditional?: boolean
  crossChapter: boolean
}

export interface StoryNodeContextSourceLocation {
  path: string
  line: number
  column: number
}

export interface StoryNodeContextAnchor {
  chapterId: string
  chapterTitle: string
  nodeId?: string
  nodeKind?: string
  choiceId?: string
  choiceLabel?: string
  source?: StoryNodeContextSourceLocation
}

export interface StoryNodeContextSourceWindow {
  path: string
  startLine: number
  endLine: number
  focusLine: number
  text: string
  truncated: boolean
}

export interface StoryNodeContextResult {
  schemaVersion: 1
  projectRevision: string
  anchor: StoryNodeContextAnchor
  plotSummary?: string
  sourceWindow?: StoryNodeContextSourceWindow
  incoming: StoryNodeContextEdge[]
  outgoing: StoryNodeContextEdge[]
  omittedIncoming: number
  omittedOutgoing: number
  diagnostics: AdvProjectDiagnostic[]
  markdown: string
  byteLength: number
  truncated: boolean
}

const textEncoder = new TextEncoder()

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength
}

function truncateUtf8(text: string, maxBytes: number): { text: string, truncated: boolean } {
  if (maxBytes <= 0)
    return { text: '', truncated: text.length > 0 }
  if (utf8ByteLength(text) <= maxBytes)
    return { text, truncated: false }
  let bytes = 0
  let end = 0
  for (const char of text) {
    const charBytes = utf8ByteLength(char)
    if (bytes + charBytes > maxBytes)
      break
    bytes += charBytes
    end += char.length
  }
  return { text: text.slice(0, end), truncated: true }
}

export function resolveCanonicalRoot(files: AdvProjectFileMap): string {
  return resolveCompiledProjectRoot(files)
}

function snapshotFiles(files: AdvProjectFileMap): AdvProjectFileMap {
  return normalizeProjectFileMap(files)
}

/**
 * Compute a deterministic SHA-256 revision over compilation-relevant project files.
 * Safe across Browser, Node/MCP, and iOS JavaScriptCore runtimes.
 */
export async function computeCanonicalProjectRevision(files: AdvProjectFileMap): Promise<string> {
  const snapshot = snapshotFiles(files)
  const paths = discoverProjectRevisionFiles(snapshot)
  const entries = paths.map(path => [path, snapshot[path]])
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(JSON.stringify(entries)))
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return `sha256:${hex}`
}

function readChoiceList(node: RuntimeNode): Array<{ id: string, label: string, target?: RuntimeAddress, when?: string }> {
  const rawChoices = Array.isArray(node.data?.options)
    ? node.data.options
    : Array.isArray(node.data?.choices)
      ? node.data.choices
      : []
  return rawChoices
    .filter((item): item is Record<string, any> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
    .map((item, index) => {
      const id = typeof item.id === 'string' && item.id ? item.id : `choice-${index + 1}`
      const label = typeof item.label === 'string'
        ? item.label
        : typeof item.text === 'string'
          ? item.text
          : id
      const target = isRuntimeAddress(item.target) ? item.target : undefined
      const when = item.when === undefined || item.when === null
        ? undefined
        : typeof item.when === 'string'
          ? item.when
          : JSON.stringify(item.when)
      return { id, label, target, when }
    })
}

function isRuntimeAddress(value: unknown): value is RuntimeAddress {
  if (!value || typeof value !== 'object')
    return false
  const candidate = value as { chapterId?: unknown, nodeId?: unknown }
  return typeof candidate.chapterId === 'string' && typeof candidate.nodeId === 'string'
}

function formatAddress(address: RuntimeAddress): string {
  return `${address.chapterId}#${address.nodeId}`
}

function collectTransitions(
  program: NonNullable<AdvProjectCompileResult['project']['program']>,
  chapterId: string,
  nodeId?: string,
  priorityChoiceId?: string,
): {
  incoming: StoryNodeContextEdge[]
  outgoing: StoryNodeContextEdge[]
  omittedIncoming: number
  omittedOutgoing: number
} {
  const incomingAll: StoryNodeContextEdge[] = []
  const outgoingAll: StoryNodeContextEdge[] = []

  const pushEdge = (
    from: RuntimeAddress,
    to: RuntimeAddress,
    kind: StoryNodeContextEdge['kind'],
    meta: { label?: string, choiceId?: string, conditional?: boolean } = {},
  ) => {
    const crossChapter = from.chapterId !== to.chapterId
    if (nodeId) {
      if (from.chapterId === chapterId && from.nodeId === nodeId) {
        outgoingAll.push({ direction: 'outgoing', from, to, kind, crossChapter, ...meta })
      }
      if (to.chapterId === chapterId && to.nodeId === nodeId) {
        incomingAll.push({ direction: 'incoming', from, to, kind, crossChapter, ...meta })
      }
    }
    else if (crossChapter) {
      if (from.chapterId === chapterId) {
        outgoingAll.push({ direction: 'outgoing', from, to, kind, crossChapter, ...meta })
      }
      if (to.chapterId === chapterId) {
        incomingAll.push({ direction: 'incoming', from, to, kind, crossChapter, ...meta })
      }
    }
  }

  for (const [sourceChapterId, chapter] of Object.entries(program.chapters)) {
    for (const [sourceNodeId, node] of Object.entries(chapter.nodes)) {
      const from: RuntimeAddress = { chapterId: sourceChapterId, nodeId: sourceNodeId }
      let hasChoiceOptions = false
      if (node.kind === 'choices') {
        const choices = readChoiceList(node)
        hasChoiceOptions = choices.length > 0
        for (const choice of choices) {
          if (choice.target) {
            pushEdge(from, choice.target, 'choice', {
              label: choice.label,
              choiceId: choice.id,
              conditional: Boolean(node.when || choice.when),
            })
          }
        }
      }
      if (node.kind === 'jump' && isRuntimeAddress(node.data?.target)) {
        pushEdge(from, node.data.target, 'jump', { conditional: Boolean(node.when) })
      }
      if (node.next) {
        pushEdge(from, node.next, 'next', { conditional: Boolean(node.when || hasChoiceOptions) })
      }
    }
  }

  if (priorityChoiceId) {
    outgoingAll.sort((left, right) => {
      const lp = left.choiceId === priorityChoiceId ? 0 : 1
      const rp = right.choiceId === priorityChoiceId ? 0 : 1
      return lp - rp
    })
  }
  const incoming = incomingAll.slice(0, STORY_CONTEXT_LIMITS.maxEdges)
  const outgoing = outgoingAll.slice(0, STORY_CONTEXT_LIMITS.maxEdges)
  return {
    incoming,
    outgoing,
    omittedIncoming: Math.max(0, incomingAll.length - incoming.length),
    omittedOutgoing: Math.max(0, outgoingAll.length - outgoing.length),
  }
}

function buildSourceWindow(
  files: AdvProjectFileMap,
  source: StoryNodeContextSourceLocation | undefined,
  contextLines: number,
): StoryNodeContextSourceWindow | undefined {
  if (!source || !Object.hasOwn(files, source.path))
    return undefined
  const content = files[source.path]!
  const lines = content.split(/\r?\n/u)
  const focusLine = Math.max(1, Math.min(source.line || 1, Math.max(1, lines.length)))
  const radius = Math.max(1, Math.min(contextLines, STORY_CONTEXT_LIMITS.maxContextLines))
  const startLine = Math.max(1, focusLine - radius)
  const endLine = Math.min(lines.length, focusLine + radius)
  const numbered = lines
    .slice(startLine - 1, endLine)
    .map((line, index) => `L${startLine + index}: ${line}`)
    .join('\n')
  const { text, truncated } = truncateUtf8(numbered, STORY_CONTEXT_LIMITS.maxSnippetBytes)
  if (!truncated)
    return { path: source.path, startLine, endLine, focusLine, text, truncated }
  // Preserve the focus line when truncating long lines or large context windows.
  const focusOffset = focusLine - startLine
  const focusText = `L${focusLine}: ${lines[focusLine - 1] ?? ''}`
  if (utf8ByteLength(focusText) >= STORY_CONTEXT_LIMITS.maxSnippetBytes) {
    const clippedFocus = truncateUtf8(focusText, STORY_CONTEXT_LIMITS.maxSnippetBytes)
    return { path: source.path, startLine: focusLine, endLine: focusLine, focusLine, text: clippedFocus.text, truncated: true }
  }
  const picked: string[] = [focusText]
  let usedBytes = utf8ByteLength(focusText)
  let top = focusOffset - 1
  let bottom = focusOffset + 1
  let winStart = focusLine
  let winEnd = focusLine
  const slice = lines.slice(startLine - 1, endLine)
  while (top >= 0 || bottom < slice.length) {
    let added = false
    if (top >= 0) {
      const candidate = `L${startLine + top}: ${slice[top]}`
      const cost = utf8ByteLength(candidate) + 1
      if (usedBytes + cost <= STORY_CONTEXT_LIMITS.maxSnippetBytes) {
        picked.unshift(candidate)
        usedBytes += cost
        winStart = startLine + top
        added = true
      }
      top -= 1
    }
    if (bottom < slice.length) {
      const candidate = `L${startLine + bottom}: ${slice[bottom]}`
      const cost = utf8ByteLength(candidate) + 1
      if (usedBytes + cost <= STORY_CONTEXT_LIMITS.maxSnippetBytes) {
        picked.push(candidate)
        usedBytes += cost
        winEnd = startLine + bottom
        added = true
      }
      bottom += 1
    }
    if (!added)
      break
  }
  return { path: source.path, startLine: winStart, endLine: winEnd, focusLine, text: picked.join('\n'), truncated: true }
}

function renderMarkdown(result: Omit<StoryNodeContextResult, 'markdown' | 'byteLength' | 'truncated'>): string {
  const sections: string[] = []
  const anchorLines = [
    '# ADV.JS Story Context',
    '',
    `- **projectRevision**: \`${result.projectRevision}\``,
    `- **chapter**: \`${result.anchor.chapterId}\` (${result.anchor.chapterTitle})`,
  ]
  if (result.anchor.nodeId) {
    const kindLabel = result.anchor.nodeKind ? ` (${result.anchor.nodeKind})` : ''
    anchorLines.push(`- **node**: \`${result.anchor.chapterId}#${result.anchor.nodeId}\`${kindLabel}`)
  }
  if (result.anchor.choiceId) {
    anchorLines.push(`- **choice**: \`${result.anchor.choiceId}\`${result.anchor.choiceLabel ? ` (${result.anchor.choiceLabel})` : ''}`)
  }
  if (result.anchor.source) {
    anchorLines.push(`- **source**: \`${result.anchor.source.path}:${result.anchor.source.line}:${result.anchor.source.column}\``)
  }
  sections.push(anchorLines.join('\n'))

  if (result.plotSummary) {
    sections.push(`## Plot Summary\n\n${result.plotSummary}`)
  }

  if (result.sourceWindow) {
    const { path, startLine, endLine, text, truncated } = result.sourceWindow
    const header = `## Source Snippet (\`${path}:${startLine}-${endLine}\`${truncated ? ', truncated' : ''})`
    sections.push(`${header}\n\n\`\`\`text\n${text}\n\`\`\``)
  }

  if (result.incoming.length || result.outgoing.length || result.omittedIncoming || result.omittedOutgoing) {
    const lines = ['## Transitions', '']
    for (const edge of result.incoming) {
      const extra = edge.choiceId ? ` [${edge.choiceId}: ${edge.label ?? ''}]` : ''
      const cond = edge.conditional ? ' (conditional)' : ''
      lines.push(`- in: \`${formatAddress(edge.from)}\` -> \`${formatAddress(edge.to)}\` (${edge.kind}${extra})${cond}`)
    }
    if (result.omittedIncoming)
      lines.push(`- ... ${result.omittedIncoming} more incoming transition(s) omitted`)
    for (const edge of result.outgoing) {
      const extra = edge.choiceId ? ` [${edge.choiceId}: ${edge.label ?? ''}]` : ''
      const cond = edge.conditional ? ' (conditional)' : ''
      lines.push(`- out: \`${formatAddress(edge.from)}\` -> \`${formatAddress(edge.to)}\` (${edge.kind}${extra})${cond}`)
    }
    if (result.omittedOutgoing)
      lines.push(`- ... ${result.omittedOutgoing} more outgoing transition(s) omitted`)
    sections.push(lines.join('\n'))
  }

  if (result.diagnostics.length) {
    const lines = ['## Diagnostics', '']
    for (const issue of result.diagnostics) {
      const loc = issue.path ? ` (\`${issue.path}${issue.line ? `:${issue.line}` : ''}\`)` : ''
      lines.push(`- [${issue.severity}] \`${issue.code}\`${loc}: ${issue.message}`)
    }
    sections.push(lines.join('\n'))
  }

  return `${sections.join('\n\n')}\n`
}

/**
 * Build a deterministic, byte-bounded context package for an AI agent targeting
 * a chapter, story node, or choice inside a compiled ADV.JS project.
 */
export async function buildStoryNodeContext(input: StoryNodeContextInput): Promise<StoryNodeContextResult> {
  if (input.choiceId && !input.nodeId) {
    throw new Error('ADV_STORY_CONTEXT_INVALID_TARGET: choiceId requires nodeId.')
  }
  const filesSnapshot = snapshotFiles(input.files)
  const projectRevision = await computeCanonicalProjectRevision(filesSnapshot)
  const compilation = input.compilation ?? await compileProject({ files: filesSnapshot }, input.compileOptions)
  const program = compilation.project.program
  const chapter = program?.chapters[input.chapterId]
  if (!program || !chapter) {
    throw new Error(`ADV_STORY_CONTEXT_CHAPTER_NOT_FOUND: Chapter "${input.chapterId}" not found`)
  }

  let node: RuntimeNode | undefined
  let choiceLabel: string | undefined
  if (input.nodeId) {
    node = chapter.nodes[input.nodeId]
    if (!node) {
      throw new Error(`ADV_STORY_CONTEXT_NODE_NOT_FOUND: Node "${input.chapterId}#${input.nodeId}" not found`)
    }
    if (input.choiceId) {
      const choice = readChoiceList(node).find(item => item.id === input.choiceId)
      if (!choice) {
        throw new Error(`ADV_STORY_CONTEXT_CHOICE_NOT_FOUND: Choice "${input.choiceId}" not found in "${input.chapterId}#${input.nodeId}"`)
      }
      choiceLabel = choice.label
    }
  }

  const mapEntry = input.nodeId
    ? compilation.sourceMap.nodes?.[`${input.chapterId}#${input.nodeId}`]
    : undefined
  const chapterFallbackPath = compilation.sourceMap.chapters[input.chapterId]?.[0]
  const sourcePath = input.sourcePath ?? mapEntry?.path ?? chapterFallbackPath
  let sourceLine = input.sourceLine ?? mapEntry?.line ?? 1
  const sourceColumn = mapEntry?.column ?? 1
  if (choiceLabel && sourcePath && Object.hasOwn(filesSnapshot, sourcePath)) {
    const fileLines = filesSnapshot[sourcePath]!.split(/\r?\n/u)
    const startIdx = Math.max(0, sourceLine - 1)
    const foundIdx = fileLines.findIndex((line, idx) => idx >= startIdx && line.includes(`[${choiceLabel}]`))
    if (foundIdx >= 0)
      sourceLine = foundIdx + 1
  }
  const source: StoryNodeContextSourceLocation | undefined = sourcePath
    ? { path: sourcePath, line: sourceLine, column: sourceColumn }
    : undefined

  let plotSummary: string | undefined
  let parsedChapterTitle: string | undefined
  if (source?.path.endsWith('.adv.md') && Object.hasOwn(filesSnapshot, source.path)) {
    try {
      const filename = source.path.split('/').at(-1) ?? source.path
      const parsed = parseChapterMd(filesSnapshot[source.path]!, filename)
      const fallbackName = filename.replace(/\.adv\.md$/iu, '')
      if (parsed.title?.trim() && parsed.title.trim() !== fallbackName) {
        parsedChapterTitle = parsed.title.trim()
      }
      if (parsed.plotSummary?.trim()) {
        plotSummary = truncateUtf8(parsed.plotSummary.trim(), STORY_CONTEXT_LIMITS.maxPlotSummaryBytes).text
      }
    }
    catch {
      // Ignore malformed frontmatter when building best-effort authoring context.
    }
  }

  const contextLines = input.contextLines ?? STORY_CONTEXT_LIMITS.defaultContextLines
  const sourceWindow = buildSourceWindow(filesSnapshot, source, contextLines)
  const transitions = collectTransitions(program, input.chapterId, input.nodeId, input.choiceId)
  const nodeKey = input.nodeId ? `${input.chapterId}#${input.nodeId}` : undefined
  const diagnostics = compilation.diagnostics
    .filter((issue) => {
      if (source?.path && issue.path === source.path)
        return true
      if (nodeKey && issue.message.includes(nodeKey))
        return true
      if (!nodeKey && issue.message.includes(input.chapterId))
        return true
      return false
    })
    .slice(0, STORY_CONTEXT_LIMITS.maxDiagnostics)

  const anchor: StoryNodeContextAnchor = {
    chapterId: input.chapterId,
    chapterTitle: (chapter.title && chapter.title !== input.chapterId) ? chapter.title : (parsedChapterTitle || chapter.title || input.chapterId),
    ...(input.nodeId ? { nodeId: input.nodeId, nodeKind: node?.kind } : {}),
    ...(input.choiceId ? { choiceId: input.choiceId, choiceLabel } : {}),
    ...(source ? { source } : {}),
  }

  const basePayload = {
    schemaVersion: 1 as const,
    projectRevision,
    anchor,
    ...(plotSummary ? { plotSummary } : {}),
    ...(sourceWindow ? { sourceWindow } : {}),
    incoming: transitions.incoming,
    outgoing: transitions.outgoing,
    omittedIncoming: transitions.omittedIncoming,
    omittedOutgoing: transitions.omittedOutgoing,
    diagnostics,
  }

  const maxBytes = Math.min(Math.max(input.maxBytes ?? STORY_CONTEXT_LIMITS.defaultMaxBytes, 1024), STORY_CONTEXT_LIMITS.maxBytes)
  let markdown = renderMarkdown(basePayload)
  let truncated = Boolean(sourceWindow?.truncated)
  if (utf8ByteLength(markdown) > maxBytes) {
    const notice = '\n\n_(Context truncated to fit byte budget)_\n'
    const clipped = truncateUtf8(markdown, Math.max(256, maxBytes - utf8ByteLength(notice)))
    markdown = clipped.text + notice
    truncated = true
  }

  return {
    ...basePayload,
    markdown,
    byteLength: utf8ByteLength(markdown),
    truncated,
  }
}
