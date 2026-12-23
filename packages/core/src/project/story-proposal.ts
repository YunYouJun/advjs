import type {
  AdvProjectCompileOptions,
  AdvProjectCompileResult,
  AdvProjectDiagnostic,
  AdvProjectFileMap,
  JsonValue,
  RuntimeNode,
  RuntimeProgram,
} from '@advjs/types'
import { readFrontmatterSource, writeFrontmatterSource } from '@advjs/parser'
import { compileProject, discoverConfiguredMarkdownChapterPaths, normalizeProjectFileMap, readConfiguredRequiredPlugins } from './compile'
import { computeCanonicalProjectRevision } from './story-node-context'

export const STORY_PROPOSAL_LIMITS = {
  schemaVersion: 1,
  maxBytes: 256 * 1024,
  maxPatches: 50,
  maxDiffLinesPerFile: 400,
} as const

export const STORY_PROPOSAL_PATCH_KINDS = ['raw-text', 'frontmatter-set'] as const
export type StoryProposalPatchKind = (typeof STORY_PROPOSAL_PATCH_KINDS)[number]

export const STORY_CHAPTER_FRONTMATTER_KEYS = [
  'title',
  'id',
  'plotSummary',
  'summary',
  'description',
  'tags',
] as const
export type StoryChapterFrontmatterKey = (typeof STORY_CHAPTER_FRONTMATTER_KEYS)[number]

export type MarkdownStoryPatch
  = | { readonly kind: 'raw-text', readonly path: string, readonly content: string }
    | { readonly kind: 'frontmatter-set', readonly path: string, readonly key: StoryChapterFrontmatterKey, readonly value: JsonValue | undefined }

export interface MarkdownStoryProposal {
  readonly schemaVersion: 1
  readonly projectRevision: string
  readonly summary?: string
  readonly patches: readonly MarkdownStoryPatch[]
}

export type StoryNodeDiffStatus = 'added' | 'modified' | 'removed' | 'ambiguous'
export type StoryNodeChangedField = 'kind' | 'when' | 'next' | 'actions' | 'data' | 'identity'
export type StoryFileLineEnding = 'LF' | 'CRLF' | 'mixed' | 'none'

export interface StoryProposalSourceLocation {
  readonly path: string
  readonly line: number
  readonly column: number
}

export interface StoryNodeDiffEntry {
  readonly chapterId: string
  readonly nodeId: string
  readonly beforeNodeId?: string
  readonly afterNodeId?: string
  readonly kind: string
  readonly status: StoryNodeDiffStatus
  readonly changedFields: readonly StoryNodeChangedField[]
  readonly label: string
  readonly detail?: string
  readonly source?: StoryProposalSourceLocation
}

export interface StoryChapterDiffSummary {
  readonly chapterId: string
  readonly status: 'added' | 'modified' | 'removed' | 'unchanged'
  readonly added: number
  readonly modified: number
  readonly removed: number
  readonly ambiguous: number
}

export interface StoryProposalFileDiffLine {
  readonly type: 'context' | 'added' | 'removed'
  readonly beforeLine?: number
  readonly afterLine?: number
  readonly text: string
}

export interface StoryProposalFileDiff {
  readonly path: string
  readonly before: string
  readonly after: string
  readonly addedLines: number
  readonly removedLines: number
  readonly beforeLineEnding: StoryFileLineEnding
  readonly afterLineEnding: StoryFileLineEnding
  readonly lineEndingChanged: boolean
  readonly lines: readonly StoryProposalFileDiffLine[]
  readonly truncated: boolean
}

export interface StoryProposalWriteOperation {
  readonly path: string
  readonly expected: string
  readonly content: string
}

export interface StoryProposalDiffCounts {
  readonly added: number
  readonly modified: number
  readonly removed: number
  readonly ambiguous: number
}

export interface MarkdownStoryProposalReview {
  readonly schemaVersion: 1
  readonly projectRevision: string
  readonly currentRevision: string
  readonly afterRevision: string
  readonly summary?: string
  readonly canApply: boolean
  readonly blockedReasons: readonly string[]
  readonly beforeDiagnostics: readonly AdvProjectDiagnostic[]
  readonly afterDiagnostics: readonly AdvProjectDiagnostic[]
  readonly beforeErrorCount: number
  readonly afterErrorCount: number
  readonly warningDelta: number
  readonly chapters: readonly StoryChapterDiffSummary[]
  readonly nodeChanges: readonly StoryNodeDiffEntry[]
  readonly counts: StoryProposalDiffCounts
  readonly fileDiffs: readonly StoryProposalFileDiff[]
  readonly writes: readonly StoryProposalWriteOperation[]
}

export interface ReviewMarkdownStoryProposalInput {
  files: AdvProjectFileMap
  proposal: string | unknown
  compilation?: AdvProjectCompileResult
  compileOptions?: AdvProjectCompileOptions
}

const TOP_LEVEL_KEYS = new Set(['schemaVersion', 'projectRevision', 'summary', 'patches'])
const RAW_TEXT_PATCH_KEYS = new Set(['kind', 'path', 'content'])
const FRONTMATTER_PATCH_KEYS = new Set(['kind', 'path', 'key', 'value'])
const ALLOWED_PATCH_KINDS = new Set<string>(STORY_PROPOSAL_PATCH_KINDS)
const ALLOWED_FRONTMATTER_KEYS = new Set<string>(STORY_CHAPTER_FRONTMATTER_KEYS)
const POSITIONAL_ID_RE = /^(?:node|stmt|choice|dialog|line)-\d+(?:\.dialog-\d+)?$/u
const PLUGIN_DIAGNOSTIC_CODES = new Set(['ADV_PROJECT_UNKNOWN_PLUGIN', 'ADV_PROJECT_PLUGIN_VERSION_MISMATCH'])
const textEncoder = new TextEncoder()

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength
}

function snapshotFiles(files: AdvProjectFileMap): AdvProjectFileMap {
  return normalizeProjectFileMap(files)
}

function truncateCodePoints(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('')
}

function extractLineEndingSequence(text: string): string {
  const markers: string[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r' && text[i + 1] === '\n') {
      markers.push('C')
      i += 1
    }
    else if (text[i] === '\n') {
      markers.push('L')
    }
  }
  return markers.join('')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasUnpairedSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = text.charCodeAt(i + 1)
      if (!(next >= 0xDC00 && next <= 0xDFFF))
        return true
      i += 1
    }
    else if (code >= 0xDC00 && code <= 0xDFFF) {
      return true
    }
  }
  return false
}

function assertValidTextEncoding(value: unknown, label: string): void {
  if (typeof value === 'string') {
    if (hasUnpairedSurrogate(value))
      throw new Error(`ADV_STORY_PROPOSAL_ENCODING_INVALID: ${label} contains an unpaired Unicode surrogate that cannot round-trip through UTF-8.`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertValidTextEncoding(item, `${label}[${index}]`))
    return
  }
  if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      assertValidTextEncoding(key, `${label}.${key}`)
      assertValidTextEncoding(item, `${label}.${key}`)
    }
  }
}

function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 32)
    return false
  if (value === null || typeof value === 'boolean' || typeof value === 'string')
    return true
  if (typeof value === 'number')
    return Number.isFinite(value)
  if (Array.isArray(value))
    return value.every(item => isJsonValue(item, depth + 1))
  if (isPlainObject(value))
    return Object.values(value).every(item => isJsonValue(item, depth + 1))
  return false
}

function canonicalStringify(value: unknown): string {
  if (value === undefined)
    return 'undefined'
  if (value === null || typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(item => canonicalStringify(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalStringify(item)}`).join(',')}}`
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object')
    return value
  if (!Object.isFrozen(value))
    Object.freeze(value)
  if (Array.isArray(value)) {
    for (const item of value)
      deepFreeze(item)
  }
  else {
    for (const key of Object.keys(value as Record<string, unknown>))
      deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: Set<string>, label: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key))
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: Unexpected key "${key}" in ${label}.`)
  }
}

function detectLineEnding(text: string): StoryFileLineEnding {
  let hasCRLF = false
  let hasLF = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r' && text[i + 1] === '\n') {
      hasCRLF = true
      i += 1
    }
    else if (text[i] === '\n') {
      hasLF = true
    }
  }
  if (hasCRLF && hasLF)
    return 'mixed'
  if (hasCRLF)
    return 'CRLF'
  if (hasLF)
    return 'LF'
  return 'none'
}

/**
 * Strictly validate and clone an untrusted Markdown story proposal payload.
 * Authorizes only actual compiled `.adv.md` chapter sources, allowlisted patch kinds,
 * clean UTF-8 encoding (no unpaired surrogates), and bounded size/count.
 */
export function parseMarkdownStoryProposal(raw: string | unknown, files: AdvProjectFileMap): MarkdownStoryProposal {
  const filesSnapshot = snapshotFiles(files)
  let parsed: unknown
  if (typeof raw === 'string') {
    if (utf8ByteLength(raw) > STORY_PROPOSAL_LIMITS.maxBytes) {
      throw new Error(`ADV_STORY_PROPOSAL_SIZE_LIMIT: Proposal exceeds ${STORY_PROPOSAL_LIMITS.maxBytes} bytes.`)
    }
    try {
      parsed = JSON.parse(raw)
    }
    catch (error) {
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: Invalid JSON (${error instanceof Error ? error.message : String(error)}).`)
    }
  }
  else {
    let serialized: string
    try {
      serialized = JSON.stringify(raw)
    }
    catch {
      throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Proposal must be JSON-serializable.')
    }
    if (typeof serialized !== 'string')
      throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Proposal must be a JSON object.')
    if (utf8ByteLength(serialized) > STORY_PROPOSAL_LIMITS.maxBytes) {
      throw new Error(`ADV_STORY_PROPOSAL_SIZE_LIMIT: Proposal exceeds ${STORY_PROPOSAL_LIMITS.maxBytes} bytes.`)
    }
    parsed = JSON.parse(serialized)
  }

  if (!isPlainObject(parsed))
    throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Proposal root must be an object.')
  assertAllowedKeys(parsed, TOP_LEVEL_KEYS, 'proposal')

  if (parsed.schemaVersion !== STORY_PROPOSAL_LIMITS.schemaVersion) {
    throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: schemaVersion must be ${STORY_PROPOSAL_LIMITS.schemaVersion}.`)
  }
  if (typeof parsed.projectRevision !== 'string' || !parsed.projectRevision.trim()) {
    throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: projectRevision must be a non-empty string.')
  }
  if (parsed.summary !== undefined && typeof parsed.summary !== 'string') {
    throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: summary must be a string when provided.')
  }
  if (parsed.summary !== undefined)
    assertValidTextEncoding(parsed.summary, 'proposal.summary')
  if (!Array.isArray(parsed.patches) || parsed.patches.length === 0) {
    throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: patches must be a non-empty array.')
  }
  if (parsed.patches.length > STORY_PROPOSAL_LIMITS.maxPatches) {
    throw new Error(`ADV_STORY_PROPOSAL_SIZE_LIMIT: Proposal exceeds max ${STORY_PROPOSAL_LIMITS.maxPatches} patches.`)
  }

  const allowedChapters = new Set(discoverConfiguredMarkdownChapterPaths(filesSnapshot))
  const patches: MarkdownStoryPatch[] = parsed.patches.map((entry, index) => {
    const label = `patches[${index}]`
    if (!isPlainObject(entry))
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: ${label} must be an object.`)
    if (typeof entry.kind !== 'string' || !ALLOWED_PATCH_KINDS.has(entry.kind)) {
      throw new Error(`ADV_STORY_PROPOSAL_KIND_FORBIDDEN: ${label}.kind "${String(entry.kind)}" is not allowed.`)
    }
    if (typeof entry.path !== 'string' || !allowedChapters.has(entry.path)) {
      throw new Error(`ADV_STORY_PROPOSAL_PATH_FORBIDDEN: ${label}.path "${String(entry.path)}" is not an active compiled chapter Markdown source.`)
    }

    if (entry.kind === 'raw-text') {
      assertAllowedKeys(entry, RAW_TEXT_PATCH_KEYS, label)
      if (typeof entry.content !== 'string')
        throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: ${label}.content must be a string.`)
      assertValidTextEncoding(entry.content, `${label}.content`)
      return {
        kind: 'raw-text',
        path: entry.path,
        content: entry.content,
      }
    }

    assertAllowedKeys(entry, FRONTMATTER_PATCH_KEYS, label)
    if (typeof entry.key !== 'string' || !ALLOWED_FRONTMATTER_KEYS.has(entry.key)) {
      throw new Error(`ADV_STORY_PROPOSAL_KEY_FORBIDDEN: ${label}.key "${String(entry.key)}" is not allowed for chapter frontmatter.`)
    }
    if (entry.value !== undefined && !isJsonValue(entry.value)) {
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: ${label}.value must be a valid JSON value or undefined.`)
    }
    if (entry.value !== undefined)
      assertValidTextEncoding(entry.value, `${label}.value`)
    return {
      kind: 'frontmatter-set',
      path: entry.path,
      key: entry.key as StoryChapterFrontmatterKey,
      value: entry.value === undefined ? undefined : cloneJson(entry.value),
    }
  })

  return deepFreeze({
    schemaVersion: 1 as const,
    projectRevision: parsed.projectRevision.trim(),
    ...(parsed.summary !== undefined ? { summary: parsed.summary } : {}),
    patches,
  })
}

function patchChapterFrontmatter(text: string, key: StoryChapterFrontmatterKey, value: JsonValue | undefined): string {
  const prefersCRLF = detectLineEnding(text) === 'CRLF'
  const leading = text.trimStart()
  let parsedSource: ReturnType<typeof readFrontmatterSource>
  if (leading.startsWith('---')) {
    try {
      parsedSource = readFrontmatterSource(text)
    }
    catch (error) {
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: Existing frontmatter is invalid YAML (${error instanceof Error ? error.message : String(error)}).`)
    }
    if (!parsedSource)
      throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Unterminated Markdown frontmatter block.')
  }

  const data: Record<string, unknown> = parsedSource ? cloneJson(parsedSource.data) : {}
  if (value === undefined)
    delete data[key]
  else
    data[key] = cloneJson(value)

  if (!parsedSource && Object.keys(data).length === 0)
    return text

  const bodyRaw = parsedSource ? parsedSource.bodyRaw : (text ? `\n${text}` : '\n')
  let rendered: string
  if (Object.keys(data).length === 0) {
    rendered = bodyRaw.replace(/^\r?\n/u, '')
  }
  else {
    rendered = writeFrontmatterSource(data, bodyRaw)
  }

  if (prefersCRLF) {
    const bodyIndex = parsedSource ? rendered.indexOf('---', 3) : -1
    if (bodyIndex >= 0) {
      const fmPart = rendered.slice(0, bodyIndex + 3).replace(/\r?\n/gu, '\r\n')
      rendered = fmPart + rendered.slice(bodyIndex + 3)
    }
    else if (!parsedSource) {
      const closeIndex = rendered.indexOf('---', 3)
      if (closeIndex >= 0) {
        const fmPart = rendered.slice(0, closeIndex + 3).replace(/\r?\n/gu, '\r\n')
        const rest = rendered.slice(closeIndex + 3).replace(/^\n/u, '\r\n')
        rendered = fmPart + rest
      }
    }
  }

  // Re-parse to guarantee emitted YAML frontmatter round-trips the requested key and leaves the body intact.
  const reparsed = Object.keys(data).length > 0 ? readFrontmatterSource(rendered) : undefined
  if (Object.keys(data).length > 0) {
    if (!reparsed)
      throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Patched frontmatter failed to re-parse.')
    const expectedBody = parsedSource ? parsedSource.bodyRaw : bodyRaw
    if (reparsed.bodyRaw !== expectedBody)
      throw new Error('ADV_STORY_PROPOSAL_SCHEMA_INVALID: Patched frontmatter value altered the Markdown body boundary (check inline "---" delimiters).')
    if (value === undefined) {
      if (Object.hasOwn(reparsed.data, key))
        throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: Patched frontmatter failed to remove key "${key}".`)
    }
    else if (canonicalStringify(reparsed.data[key]) !== canonicalStringify(value)) {
      throw new Error(`ADV_STORY_PROPOSAL_SCHEMA_INVALID: Patched frontmatter value for "${key}" did not round-trip accurately.`)
    }
  }

  return rendered
}

/**
 * Generate a baseline JSON proposal template pinned to the current canonical projectRevision.
 */
export async function createMarkdownStoryProposalTemplate(
  files: AdvProjectFileMap,
  options?: { chapterPath?: string, summary?: string },
): Promise<MarkdownStoryProposal> {
  const filesSnapshot = snapshotFiles(files)
  const chapterPaths = discoverConfiguredMarkdownChapterPaths(filesSnapshot)
  const targetPath = options?.chapterPath && chapterPaths.includes(options.chapterPath)
    ? options.chapterPath
    : chapterPaths[0]
  if (!targetPath)
    throw new Error('ADV_STORY_PROPOSAL_PATH_FORBIDDEN: No active compiled .adv.md chapter files exist in the project.')

  const projectRevision = await computeCanonicalProjectRevision(filesSnapshot)
  return deepFreeze({
    schemaVersion: 1 as const,
    projectRevision,
    summary: options?.summary ?? '',
    patches: [{
      kind: 'raw-text' as const,
      path: targetPath,
      content: filesSnapshot[targetPath] ?? '',
    }],
  })
}

function isPositionalId(id: string): boolean {
  return POSITIONAL_ID_RE.test(id)
}

function readExplicitChoiceIds(node: RuntimeNode): string[] {
  if (node.kind !== 'choices' || !isPlainObject(node.data))
    return []
  const rawOptions = Array.isArray(node.data.options)
    ? node.data.options
    : Array.isArray(node.data.choices)
      ? node.data.choices
      : []
  const ids: string[] = []
  for (const option of rawOptions) {
    if (isPlainObject(option) && typeof option.id === 'string' && option.id && !isPositionalId(option.id))
      ids.push(option.id)
  }
  return ids.sort((left, right) => left.localeCompare(right, 'en'))
}

function readExplicitAnchorKey(node: RuntimeNode): string | undefined {
  if (isPlainObject(node.data) && typeof node.data.lineId === 'string' && node.data.lineId.trim())
    return `line:${node.data.lineId.trim()}`
  if (node.kind === 'anchor')
    return `id:${node.id}`
  if (!isPositionalId(node.id))
    return `id:${node.id}`
  const choiceIds = readExplicitChoiceIds(node)
  if (choiceIds.length > 0)
    return `choices:${choiceIds.join('|')}`
  return undefined
}

function normalizePositionalAddress(
  chapterId: string,
  addr: RuntimeNode['next'] | undefined,
): unknown {
  if (!addr)
    return null
  if (addr.chapterId === chapterId && isPositionalId(addr.nodeId))
    return { chapterId: addr.chapterId, nodeId: '$pos' }
  return addr
}

function nodePayloadSignature(chapterId: string, node: RuntimeNode): string {
  return canonicalStringify({
    kind: node.kind,
    when: node.when ?? null,
    next: normalizePositionalAddress(chapterId, node.next),
    actions: node.actions ?? null,
    data: node.data ?? null,
  })
}

function areEdgesEqual(
  chapterId: string,
  beforeNext: RuntimeNode['next'] | undefined,
  afterNext: RuntimeNode['next'] | undefined,
  beforeToAfterId: Map<string, string>,
): boolean {
  if (!beforeNext && !afterNext)
    return true
  if (!beforeNext || !afterNext)
    return false
  if (beforeNext.chapterId !== afterNext.chapterId)
    return false
  if (beforeNext.chapterId === chapterId) {
    // Use the node correspondence map exclusively; never fall back to raw positional IDs.
    return beforeToAfterId.get(beforeNext.nodeId) === afterNext.nodeId
  }
  return beforeNext.nodeId === afterNext.nodeId
}

function diffNodeFields(
  before: RuntimeNode,
  after: RuntimeNode,
  chapterId: string,
  beforeToAfterId: Map<string, string>,
): StoryNodeChangedField[] {
  const fields: StoryNodeChangedField[] = []
  if (before.kind !== after.kind)
    fields.push('kind')
  if (canonicalStringify(before.when ?? null) !== canonicalStringify(after.when ?? null))
    fields.push('when')
  if (!areEdgesEqual(chapterId, before.next, after.next, beforeToAfterId))
    fields.push('next')
  if (canonicalStringify(before.actions ?? null) !== canonicalStringify(after.actions ?? null))
    fields.push('actions')
  if (canonicalStringify(before.data ?? null) !== canonicalStringify(after.data ?? null))
    fields.push('data')
  return fields
}

function describeNodeLabel(node: RuntimeNode): string {
  const data = isPlainObject(node.data) ? node.data : undefined
  if (node.kind === 'dialogue' && data) {
    const speaker = typeof data.speaker === 'string'
      ? data.speaker
      : typeof data.character === 'string'
        ? data.character
        : ''
    const text = typeof data.text === 'string'
      ? data.text
      : typeof data.content === 'string'
        ? data.content
        : ''
    const compact = truncateCodePoints(text.replace(/\s+/gu, ' ').trim(), 48)
    if (speaker && compact)
      return `${speaker}: ${compact}`
    if (compact)
      return compact
  }
  if (node.kind === 'choices' && data) {
    const rawOptions = Array.isArray(data.options)
      ? data.options
      : Array.isArray(data.choices)
        ? data.choices
        : []
    const labels = rawOptions
      .map(item => isPlainObject(item) && typeof item.label === 'string' ? item.label : '')
      .filter(Boolean)
    if (labels.length > 0)
      return truncateCodePoints(labels.join(' / '), 64)
  }
  if (node.kind === 'actions' && Array.isArray(node.actions) && node.actions.length > 0) {
    const types = node.actions.map(action => action.type).filter(Boolean)
    if (types.length > 0)
      return truncateCodePoints(types.join(', '), 64)
  }
  if (node.kind === 'action' && data && typeof data.action === 'string')
    return data.action
  return `${node.kind} · ${node.id}`
}

/**
 * Iterative DFS traversal over a chapter's nodes.
 * Uses an explicit stack so 12,000+ node chapters never overflow the JS call stack.
 */
function orderedChapterNodes(chapter: RuntimeProgram['chapters'][string]): RuntimeNode[] {
  const orderedIds: string[] = []
  const seen = new Set<string>()
  const nodes = chapter.nodes
  const stack: string[] = []

  const pushIfValid = (id?: string) => {
    if (id && !seen.has(id) && Object.hasOwn(nodes, id))
      stack.push(id)
  }

  const drain = () => {
    while (stack.length > 0) {
      const id = stack.pop()!
      if (seen.has(id) || !Object.hasOwn(nodes, id))
        continue
      seen.add(id)
      orderedIds.push(id)
      const node = nodes[id]
      const children: string[] = []
      if (node.next && node.next.chapterId === chapter.id)
        children.push(node.next.nodeId)
      if (node.kind === 'choices' && isPlainObject(node.data)) {
        const options = Array.isArray(node.data.options)
          ? node.data.options
          : Array.isArray(node.data.choices)
            ? node.data.choices
            : []
        for (const option of options) {
          if (isPlainObject(option) && isPlainObject(option.target) && option.target.chapterId === chapter.id && typeof option.target.nodeId === 'string')
            children.push(option.target.nodeId)
        }
      }
      for (let i = children.length - 1; i >= 0; i--)
        pushIfValid(children[i])
    }
  }

  pushIfValid(chapter.entry)
  drain()
  for (const id of chapter.order ?? []) {
    pushIfValid(id)
    drain()
  }
  for (const id of Object.keys(nodes)) {
    pushIfValid(id)
    drain()
  }
  return orderedIds.map(id => nodes[id])
}

function lcsPairs(left: string[], right: string[]): Array<[number, number]> {
  const m = left.length
  const n = right.length
  if (m === 0 || n === 0)
    return []
  // Bound DP table size on huge chapters to avoid memory spikes.
  if (m * n > 250_000) {
    const rightPositions = new Map<string, number[]>()
    for (let j = 0; j < n; j++) {
      const list = rightPositions.get(right[j])
      if (list)
        list.push(j)
      else
        rightPositions.set(right[j], [j])
    }
    const pairs: Array<[number, number]> = []
    let cursor = 0
    for (let i = 0; i < m; i++) {
      const positions = rightPositions.get(left[i])
      if (!positions)
        continue
      // Find first position >= cursor with binary search.
      let lo = 0
      let hi = positions.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (positions[mid] < cursor)
          lo = mid + 1
        else
          hi = mid
      }
      if (lo < positions.length) {
        pairs.push([i, positions[lo]])
        cursor = positions[lo] + 1
      }
    }
    return pairs
  }
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (left[i] === right[j])
        dp[i][j] = dp[i + 1][j + 1] + 1
      else
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const pairs: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (left[i] === right[j]) {
      pairs.push([i, j])
      i += 1
      j += 1
    }
    else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1
    }
    else {
      j += 1
    }
  }
  return pairs
}

function readSourceLocation(
  sourceMap: AdvProjectCompileResult['sourceMap'] | undefined,
  chapterId: string,
  nodeId: string,
): StoryProposalSourceLocation | undefined {
  const loc = sourceMap?.nodes?.[`${chapterId}#${nodeId}`] ?? sourceMap?.nodes?.[nodeId]
  if (!loc)
    return undefined
  return {
    path: loc.path,
    line: loc.line ?? 1,
    column: loc.column ?? 1,
  }
}

function countByKey(items: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items)
    counts.set(item, (counts.get(item) ?? 0) + 1)
  return counts
}

function diffUnmatchedGap(
  chapterId: string,
  beforeGap: RuntimeNode[],
  afterGap: RuntimeNode[],
  beforeToAfterId: Map<string, string>,
  matchedGapPairs: Array<[RuntimeNode, RuntimeNode]>,
  beforeSourceMap: AdvProjectCompileResult['sourceMap'] | undefined,
  afterSourceMap: AdvProjectCompileResult['sourceMap'] | undefined,
  duplicateSignaturesInSection: Set<string>,
): StoryNodeDiffEntry[] {
  const entries: StoryNodeDiffEntry[] = []
  if (beforeGap.length === 0) {
    for (const node of afterGap) {
      const sig = nodePayloadSignature(chapterId, node)
      const status: StoryNodeDiffStatus = duplicateSignaturesInSection.has(sig) ? 'ambiguous' : 'added'
      entries.push({
        chapterId,
        nodeId: node.id,
        afterNodeId: node.id,
        kind: node.kind,
        status,
        changedFields: status === 'ambiguous' ? ['identity'] : ['kind', 'data'],
        label: describeNodeLabel(node),
        ...(status === 'ambiguous' ? { detail: 'Repeated identical node in section (after)' } : {}),
        source: readSourceLocation(afterSourceMap, chapterId, node.id),
      })
    }
    return entries
  }
  if (afterGap.length === 0) {
    for (const node of beforeGap) {
      const sig = nodePayloadSignature(chapterId, node)
      const status: StoryNodeDiffStatus = duplicateSignaturesInSection.has(sig) ? 'ambiguous' : 'removed'
      entries.push({
        chapterId,
        nodeId: node.id,
        beforeNodeId: node.id,
        kind: node.kind,
        status,
        changedFields: status === 'ambiguous' ? ['identity'] : ['kind', 'data'],
        label: describeNodeLabel(node),
        ...(status === 'ambiguous' ? { detail: 'Repeated identical node in section (before)' } : {}),
        source: readSourceLocation(beforeSourceMap, chapterId, node.id),
      })
    }
    return entries
  }
  if (beforeGap.length === 1 && afterGap.length === 1 && duplicateSignaturesInSection.size === 0) {
    const before = beforeGap[0]
    const after = afterGap[0]
    // Defer field/edge comparison until beforeToAfterId is completely populated.
    beforeToAfterId.set(before.id, after.id)
    matchedGapPairs.push([before, after])
    return entries
  }
  // Multi-node or duplicate-signature shift without explicit anchors: mark as ambiguous rather than fabricating 1:1 pairs.
  for (const node of beforeGap) {
    entries.push({
      chapterId,
      nodeId: node.id,
      beforeNodeId: node.id,
      kind: node.kind,
      status: 'ambiguous',
      changedFields: ['identity'],
      label: describeNodeLabel(node),
      detail: 'Unanchored shift or competing duplicate in section (before)',
      source: readSourceLocation(beforeSourceMap, chapterId, node.id),
    })
  }
  for (const node of afterGap) {
    entries.push({
      chapterId,
      nodeId: node.id,
      afterNodeId: node.id,
      kind: node.kind,
      status: 'ambiguous',
      changedFields: ['identity'],
      label: describeNodeLabel(node),
      detail: 'Unanchored shift or competing duplicate in section (after)',
      source: readSourceLocation(afterSourceMap, chapterId, node.id),
    })
  }
  return entries
}

function diffChapterNodes(
  chapterId: string,
  beforeChapter: RuntimeProgram['chapters'][string],
  afterChapter: RuntimeProgram['chapters'][string],
  beforeSourceMap: AdvProjectCompileResult['sourceMap'] | undefined,
  afterSourceMap: AdvProjectCompileResult['sourceMap'] | undefined,
): StoryNodeDiffEntry[] {
  const beforeNodes = orderedChapterNodes(beforeChapter)
  const afterNodes = orderedChapterNodes(afterChapter)
  const entries: StoryNodeDiffEntry[] = []
  const beforeToAfterId = new Map<string, string>()

  // Tier 1: Explicit anchor nodes NEVER enter unanchored LCS.
  const beforeAnchors = beforeNodes.map(node => readExplicitAnchorKey(node))
  const afterAnchors = afterNodes.map(node => readExplicitAnchorKey(node))
  const beforeAnchorCounts = countByKey(beforeAnchors.filter((item): item is string => Boolean(item)))
  const afterAnchorCounts = countByKey(afterAnchors.filter((item): item is string => Boolean(item)))

  const afterIndexByAnchor = new Map<string, number>()
  for (let j = 0; j < afterNodes.length; j++) {
    const key = afterAnchors[j]
    if (key && afterAnchorCounts.get(key) === 1)
      afterIndexByAnchor.set(key, j)
  }

  const matchedTier1Pairs: Array<[number, number]> = []
  const matchedBefore = new Set<number>()
  const matchedAfter = new Set<number>()
  const removedExplicitIndices = new Set<number>()
  const addedExplicitIndices = new Set<number>()
  const ambiguousExplicitBefore = new Set<number>()
  const ambiguousExplicitAfter = new Set<number>()

  for (let i = 0; i < beforeNodes.length; i++) {
    const key = beforeAnchors[i]
    if (!key)
      continue
    if (beforeAnchorCounts.get(key) !== 1) {
      ambiguousExplicitBefore.add(i)
      continue
    }
    const j = afterIndexByAnchor.get(key)
    if (j === undefined) {
      removedExplicitIndices.add(i)
      continue
    }
    matchedBefore.add(i)
    matchedAfter.add(j)
    matchedTier1Pairs.push([i, j])
    beforeToAfterId.set(beforeNodes[i].id, afterNodes[j].id)
  }

  for (let j = 0; j < afterNodes.length; j++) {
    const key = afterAnchors[j]
    if (!key)
      continue
    if (afterAnchorCounts.get(key) !== 1)
      ambiguousExplicitAfter.add(j)
    else if (!matchedAfter.has(j))
      addedExplicitIndices.add(j)
  }

  for (const i of ambiguousExplicitBefore) {
    const node = beforeNodes[i]
    entries.push({
      chapterId,
      nodeId: node.id,
      beforeNodeId: node.id,
      kind: node.kind,
      status: 'ambiguous',
      changedFields: ['identity'],
      label: describeNodeLabel(node),
      detail: 'Duplicate explicit anchor (before)',
      source: readSourceLocation(beforeSourceMap, chapterId, node.id),
    })
  }
  for (const j of ambiguousExplicitAfter) {
    const node = afterNodes[j]
    entries.push({
      chapterId,
      nodeId: node.id,
      afterNodeId: node.id,
      kind: node.kind,
      status: 'ambiguous',
      changedFields: ['identity'],
      label: describeNodeLabel(node),
      detail: 'Duplicate explicit anchor (after)',
      source: readSourceLocation(afterSourceMap, chapterId, node.id),
    })
  }
  for (const i of removedExplicitIndices) {
    const node = beforeNodes[i]
    entries.push({
      chapterId,
      nodeId: node.id,
      beforeNodeId: node.id,
      kind: node.kind,
      status: 'removed',
      changedFields: ['identity', 'kind', 'data'],
      label: describeNodeLabel(node),
      detail: `Explicit anchor removed (${node.id})`,
      source: readSourceLocation(beforeSourceMap, chapterId, node.id),
    })
  }
  for (const j of addedExplicitIndices) {
    const node = afterNodes[j]
    entries.push({
      chapterId,
      nodeId: node.id,
      afterNodeId: node.id,
      kind: node.kind,
      status: 'added',
      changedFields: ['identity', 'kind', 'data'],
      label: describeNodeLabel(node),
      detail: `Explicit anchor added (${node.id})`,
      source: readSourceLocation(afterSourceMap, chapterId, node.id),
    })
  }

  // Tier 2: Section-constrained LCS strictly over UNANCHORED nodes between monotonic Tier-1 anchors.
  const orderedMatchedAnchors = [...matchedTier1Pairs].sort(([a], [b]) => a - b)
  const monotonicAnchors: Array<[number, number]> = []
  let maxAfterIndex = -1
  for (const pair of orderedMatchedAnchors) {
    if (pair[1] > maxAfterIndex) {
      monotonicAnchors.push(pair)
      maxAfterIndex = pair[1]
    }
  }

  const matchedTier2Pairs: Array<[RuntimeNode, RuntimeNode]> = []
  const matchedGapPairs: Array<[RuntimeNode, RuntimeNode]> = []
  const runSection = (beforeStart: number, beforeEnd: number, afterStart: number, afterEnd: number) => {
    const sectionBefore: RuntimeNode[] = []
    const sectionAfter: RuntimeNode[] = []
    for (let i = beforeStart; i < beforeEnd; i++) {
      if (!beforeAnchors[i])
        sectionBefore.push(beforeNodes[i])
    }
    for (let j = afterStart; j < afterEnd; j++) {
      if (!afterAnchors[j])
        sectionAfter.push(afterNodes[j])
    }
    if (sectionBefore.length === 0 && sectionAfter.length === 0)
      return

    const beforeSigs = sectionBefore.map(node => nodePayloadSignature(chapterId, node))
    const afterSigs = sectionAfter.map(node => nodePayloadSignature(chapterId, node))
    const beforeSigCounts = countByKey(beforeSigs)
    const afterSigCounts = countByKey(afterSigs)
    const duplicateSignatures = new Set<string>()
    for (const [sig, count] of beforeSigCounts) {
      if (count > 1 && (afterSigCounts.get(sig) ?? 0) !== count)
        duplicateSignatures.add(sig)
    }
    for (const [sig, count] of afterSigCounts) {
      if (count > 1 && (beforeSigCounts.get(sig) ?? 0) !== count)
        duplicateSignatures.add(sig)
    }

    const pairs = lcsPairs(beforeSigs, afterSigs)
    let bCursor = 0
    let aCursor = 0
    for (const [bi, aj] of pairs) {
      entries.push(...diffUnmatchedGap(
        chapterId,
        sectionBefore.slice(bCursor, bi),
        sectionAfter.slice(aCursor, aj),
        beforeToAfterId,
        matchedGapPairs,
        beforeSourceMap,
        afterSourceMap,
        duplicateSignatures,
      ))
      beforeToAfterId.set(sectionBefore[bi].id, sectionAfter[aj].id)
      matchedTier2Pairs.push([sectionBefore[bi], sectionAfter[aj]])
      bCursor = bi + 1
      aCursor = aj + 1
    }
    entries.push(...diffUnmatchedGap(
      chapterId,
      sectionBefore.slice(bCursor),
      sectionAfter.slice(aCursor),
      beforeToAfterId,
      matchedGapPairs,
      beforeSourceMap,
      afterSourceMap,
      duplicateSignatures,
    ))
  }

  let prevBefore = 0
  let prevAfter = 0
  for (const [bi, aj] of monotonicAnchors) {
    runSection(prevBefore, bi, prevAfter, aj)
    prevBefore = bi + 1
    prevAfter = aj + 1
  }
  runSection(prevBefore, beforeNodes.length, prevAfter, afterNodes.length)

  // Now that beforeToAfterId covers Tier-1, Tier-2, and 1:1 gap matches, compare remapped edges & payloads.
  const modifiedEntryIndexByAfterId = new Map<string, number>()
  const evaluateMatchedPair = (before: RuntimeNode, after: RuntimeNode) => {
    const fields = diffNodeFields(before, after, chapterId, beforeToAfterId)
    if (fields.length > 0) {
      modifiedEntryIndexByAfterId.set(after.id, entries.length)
      entries.push({
        chapterId,
        nodeId: after.id,
        beforeNodeId: before.id,
        afterNodeId: after.id,
        kind: after.kind,
        status: 'modified',
        changedFields: fields,
        label: describeNodeLabel(after),
        detail: fields.join(', '),
        source: readSourceLocation(afterSourceMap, chapterId, after.id)
          ?? readSourceLocation(beforeSourceMap, chapterId, before.id),
      })
    }
  }
  for (const [bi, aj] of matchedTier1Pairs)
    evaluateMatchedPair(beforeNodes[bi], afterNodes[aj])
  for (const [before, after] of matchedTier2Pairs)
    evaluateMatchedPair(before, after)
  for (const [before, after] of matchedGapPairs)
    evaluateMatchedPair(before, after)

  // Flag chapter entry changes strictly by mapped identity, preserving existing modification or ambiguous entries.
  if (beforeToAfterId.get(beforeChapter.entry) !== afterChapter.entry) {
    const newEntry = afterChapter.nodes[afterChapter.entry]
    if (newEntry) {
      const existingIdx = modifiedEntryIndexByAfterId.get(newEntry.id)
        ?? entries.findIndex(item => item.afterNodeId === newEntry.id && item.status === 'ambiguous')
      if (existingIdx >= 0) {
        const existing = entries[existingIdx]
        if (!existing.changedFields.includes('identity') || !existing.detail?.includes('entry changed')) {
          entries[existingIdx] = {
            ...existing,
            changedFields: existing.changedFields.includes('identity') ? existing.changedFields : [...existing.changedFields, 'identity'],
            detail: [existing.detail, `entry changed (${beforeChapter.entry} → ${afterChapter.entry})`].filter(Boolean).join('; '),
          }
        }
      }
      else {
        entries.push({
          chapterId,
          nodeId: newEntry.id,
          afterNodeId: newEntry.id,
          kind: newEntry.kind,
          status: 'modified',
          changedFields: ['identity'],
          label: describeNodeLabel(newEntry),
          detail: `Chapter entry changed (${beforeChapter.entry} → ${afterChapter.entry})`,
          source: readSourceLocation(afterSourceMap, chapterId, newEntry.id),
        })
      }
    }
  }

  return entries
}

/**
 * Compute a two-tier semantic + structural diff between two compiled RuntimePrograms.
 */
export function diffStoryPrograms(
  beforeProgram: RuntimeProgram | undefined,
  afterProgram: RuntimeProgram | undefined,
  beforeSourceMap?: AdvProjectCompileResult['sourceMap'],
  afterSourceMap?: AdvProjectCompileResult['sourceMap'],
): {
  chapters: StoryChapterDiffSummary[]
  nodeChanges: StoryNodeDiffEntry[]
  counts: StoryProposalDiffCounts
} {
  const beforeChapters = beforeProgram?.chapters ?? {}
  const afterChapters = afterProgram?.chapters ?? {}
  const chapterIds = [...new Set([...Object.keys(beforeChapters), ...Object.keys(afterChapters)])]
    .sort((left, right) => left.localeCompare(right, 'en'))

  const chapters: StoryChapterDiffSummary[] = []
  const nodeChanges: StoryNodeDiffEntry[] = []

  for (const chapterId of chapterIds) {
    const beforeChapter = beforeChapters[chapterId]
    const afterChapter = afterChapters[chapterId]
    let changes: StoryNodeDiffEntry[] = []
    if (!beforeChapter && afterChapter) {
      changes = orderedChapterNodes(afterChapter).map(node => ({
        chapterId,
        nodeId: node.id,
        afterNodeId: node.id,
        kind: node.kind,
        status: 'added' as const,
        changedFields: ['kind', 'data'] as const,
        label: describeNodeLabel(node),
        source: readSourceLocation(afterSourceMap, chapterId, node.id),
      }))
    }
    else if (beforeChapter && !afterChapter) {
      changes = orderedChapterNodes(beforeChapter).map(node => ({
        chapterId,
        nodeId: node.id,
        beforeNodeId: node.id,
        kind: node.kind,
        status: 'removed' as const,
        changedFields: ['kind', 'data'] as const,
        label: describeNodeLabel(node),
        source: readSourceLocation(beforeSourceMap, chapterId, node.id),
      }))
    }
    else if (beforeChapter && afterChapter) {
      changes = diffChapterNodes(chapterId, beforeChapter, afterChapter, beforeSourceMap, afterSourceMap)
    }

    const added = changes.filter(item => item.status === 'added').length
    const modified = changes.filter(item => item.status === 'modified').length
    const removed = changes.filter(item => item.status === 'removed').length
    const ambiguous = changes.filter(item => item.status === 'ambiguous').length
    const status: StoryChapterDiffSummary['status']
      = !beforeChapter && afterChapter
        ? 'added'
        : beforeChapter && !afterChapter
          ? 'removed'
          : (added + modified + removed + ambiguous) > 0
              ? 'modified'
              : 'unchanged'

    chapters.push({ chapterId, status, added, modified, removed, ambiguous })
    nodeChanges.push(...changes)
  }

  const counts: StoryProposalDiffCounts = {
    added: nodeChanges.filter(item => item.status === 'added').length,
    modified: nodeChanges.filter(item => item.status === 'modified').length,
    removed: nodeChanges.filter(item => item.status === 'removed').length,
    ambiguous: nodeChanges.filter(item => item.status === 'ambiguous').length,
  }

  return { chapters, nodeChanges, counts }
}

function splitLines(text: string): string[] {
  if (!text)
    return []
  return text.split(/\r?\n/u)
}

function buildFileDiff(path: string, before: string, after: string): StoryProposalFileDiff {
  const beforeLineEnding = detectLineEnding(before)
  const afterLineEnding = detectLineEnding(after)
  const lineEndingChanged = extractLineEndingSequence(before) !== extractLineEndingSequence(after)
  const left = splitLines(before)
  const right = splitLines(after)
  const pairs = lcsPairs(left, right)
  const rawLines: StoryProposalFileDiffLine[] = []
  let i = 0
  let j = 0
  let addedLines = 0
  let removedLines = 0

  for (const [li, ri] of pairs) {
    while (i < li) {
      rawLines.push({ type: 'removed', beforeLine: i + 1, text: left[i] })
      removedLines += 1
      i += 1
    }
    while (j < ri) {
      rawLines.push({ type: 'added', afterLine: j + 1, text: right[j] })
      addedLines += 1
      j += 1
    }
    rawLines.push({ type: 'context', beforeLine: li + 1, afterLine: ri + 1, text: left[li] })
    i = li + 1
    j = ri + 1
  }
  while (i < left.length) {
    rawLines.push({ type: 'removed', beforeLine: i + 1, text: left[i] })
    removedLines += 1
    i += 1
  }
  while (j < right.length) {
    rawLines.push({ type: 'added', afterLine: j + 1, text: right[j] })
    addedLines += 1
    j += 1
  }

  const keep = new Uint8Array(rawLines.length)
  for (let idx = 0; idx < rawLines.length; idx++) {
    if (rawLines[idx].type !== 'context') {
      const start = Math.max(0, idx - 3)
      const end = Math.min(rawLines.length - 1, idx + 3)
      for (let k = start; k <= end; k++)
        keep[k] = 1
    }
  }
  const compactLines = rawLines.filter((_, idx) => keep[idx] === 1)
  const truncated = compactLines.length > STORY_PROPOSAL_LIMITS.maxDiffLinesPerFile
  const lines = truncated
    ? compactLines.slice(0, STORY_PROPOSAL_LIMITS.maxDiffLinesPerFile)
    : compactLines

  return {
    path,
    before,
    after,
    addedLines,
    removedLines,
    beforeLineEnding,
    afterLineEnding,
    lineEndingChanged,
    lines,
    truncated,
  }
}

/**
 * Validate, compile, semantically diff, and freeze a Markdown story proposal review.
 * Snapshots `input.files` synchronously before any async work and never mutates caller inputs.
 */
export async function reviewMarkdownStoryProposal(
  input: ReviewMarkdownStoryProposalInput,
): Promise<MarkdownStoryProposalReview> {
  const filesSnapshot = snapshotFiles(input.files)
  const proposal = parseMarkdownStoryProposal(input.proposal, filesSnapshot)
  const currentRevision = await computeCanonicalProjectRevision(filesSnapshot)
  const blockedReasons: string[] = []

  if (proposal.projectRevision !== currentRevision) {
    blockedReasons.push(
      `ADV_STORY_PROPOSAL_REVISION_MISMATCH: Expected baseline ${currentRevision}, got ${proposal.projectRevision}.`,
    )
  }

  const nextFiles: AdvProjectFileMap = { ...filesSnapshot }
  for (const patch of proposal.patches) {
    const source = nextFiles[patch.path]
    if (source === undefined)
      throw new Error(`ADV_STORY_PROPOSAL_PATH_FORBIDDEN: Target file does not exist: ${patch.path}`)
    nextFiles[patch.path] = patch.kind === 'raw-text'
      ? patch.content
      : patchChapterFrontmatter(source, patch.key, patch.value)
  }

  // Filter by final content equality so net-zero patch sequences do not produce no-op writes.
  const sortedTouched = Object.keys(nextFiles)
    .filter(path => nextFiles[path] !== filesSnapshot[path])
    .sort((left, right) => left.localeCompare(right, 'en'))
  const fileDiffs = sortedTouched.map(path => buildFileDiff(path, filesSnapshot[path] ?? '', nextFiles[path] ?? ''))

  if (fileDiffs.length === 0)
    blockedReasons.push('ADV_STORY_PROPOSAL_NO_CHANGES: Proposal does not modify any chapter file.')

  const beforeCompilation = input.compilation ?? await compileProject({ files: { ...filesSnapshot } }, input.compileOptions)
  const afterCompilation = await compileProject({ files: nextFiles }, input.compileOptions)
  const afterRevision = await computeCanonicalProjectRevision(nextFiles)

  const beforeDiagnostics = cloneJson(beforeCompilation.diagnostics)
  const afterDiagnostics = cloneJson(afterCompilation.diagnostics)

  // Preserve host plugin diagnostics independently of runtime program availability.
  if (input.compilation && input.compileOptions?.plugins === undefined) {
    const requiredAfter = readConfiguredRequiredPlugins(nextFiles)
    for (const issue of beforeDiagnostics) {
      if (!PLUGIN_DIAGNOSTIC_CODES.has(issue.code))
        continue
      const stillMatches = Object.keys(requiredAfter).some(name => issue.message.includes(name))
      if (stillMatches && !afterDiagnostics.some(item => item.code === issue.code && item.message === issue.message))
        afterDiagnostics.push(cloneJson(issue))
    }
  }

  if (!afterCompilation.project.program) {
    blockedReasons.push('ADV_STORY_PROPOSAL_NO_PROGRAM: Candidate did not produce an executable runtime program.')
  }

  const beforeErrorCount = beforeDiagnostics.filter(item => item.severity === 'error').length
  const afterErrorCount = afterDiagnostics.filter(item => item.severity === 'error').length
  const beforeWarningCount = beforeDiagnostics.filter(item => item.severity === 'warning').length
  const afterWarningCount = afterDiagnostics.filter(item => item.severity === 'warning').length

  if (afterErrorCount > 0) {
    blockedReasons.push(
      `ADV_STORY_PROPOSAL_COMPILE_ERRORS: Zero-error gate failed (${afterErrorCount} compilation error${afterErrorCount === 1 ? '' : 's'}).`,
    )
  }

  const diff = diffStoryPrograms(
    beforeCompilation.project.program,
    afterCompilation.project.program,
    beforeCompilation.sourceMap,
    afterCompilation.sourceMap,
  )

  const canApply = blockedReasons.length === 0
  const writes: StoryProposalWriteOperation[] = canApply
    ? fileDiffs.map(item => ({ path: item.path, expected: item.before, content: item.after }))
    : []

  return deepFreeze({
    schemaVersion: 1 as const,
    projectRevision: proposal.projectRevision,
    currentRevision,
    afterRevision,
    ...(proposal.summary !== undefined ? { summary: proposal.summary } : {}),
    canApply,
    blockedReasons,
    beforeDiagnostics,
    afterDiagnostics,
    beforeErrorCount,
    afterErrorCount,
    warningDelta: afterWarningCount - beforeWarningCount,
    chapters: diff.chapters,
    nodeChanges: diff.nodeChanges,
    counts: diff.counts,
    fileDiffs,
    writes,
  })
}
