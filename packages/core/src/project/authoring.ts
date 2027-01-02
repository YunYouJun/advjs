import type { RuntimeAddress, RuntimeProgram } from '@advjs/types'
import type { CompileDiagnostic, CompileSourceLocation, MarkdownCompiler, MarkdownResourceCatalog } from '../compiler'
import type { AdvRuntimePlugin } from '../runtime/registry'
import { compileMarkdownProgram } from '../compiler'
import { validateRuntimeProgramPlugins } from '../runtime/registry'

const CHAPTER_EXTENSION_RE = /\.adv\.md$/u

/** One Markdown chapter as an authoring host has it open. */
export interface AuthoringChapterSource {
  /** Project-relative path, e.g. `adv/chapters/one.adv.md`. */
  file: string
  /** Display title; defaults to the file name. */
  name?: string
  content?: string
}

/** Unsaved editor buffer compiled in place of (or in addition to) a chapter file. */
export interface AuthoringOverride {
  file: string
  content: string
}

export interface AuthoringProgramRow {
  chapterId: string
  chapterTitle?: string
  nodeId: string
  kind: string
  next?: RuntimeAddress
  source?: CompileSourceLocation
}

export interface AuthoringProgramResult {
  program?: RuntimeProgram
  rows: AuthoringProgramRow[]
  diagnostics: CompileDiagnostic[]
}

export interface CompileAuthoringProgramOptions {
  markdownCompiler?: MarkdownCompiler
  glossary?: string
  glossarySourcePath?: string
  chapters: readonly AuthoringChapterSource[]
  requiredPlugins?: Record<string, string>
  /** Runtime plugins the host can run; used to validate actions and nodes. */
  plugins?: readonly AdvRuntimePlugin[]
  override?: AuthoringOverride
  resources?: MarkdownResourceCatalog
  syntaxVersion?: 1 | 2
}

interface ResolvedChapter {
  file: string
  name: string
  content: string
  id: string
}

function chapterBasename(file: string): string {
  return file.split('/').pop()?.replace(CHAPTER_EXTENSION_RE, '') ?? ''
}

/**
 * Stable runtime chapter IDs for chapter files: the file name, made a valid
 * identifier and de-duplicated in file order.
 */
export function createAuthoringChapterIdMap(files: readonly string[]): Map<string, string> {
  const used = new Set<string>()
  const result = new Map<string, string>()

  files.forEach((file, index) => {
    const baseId = chapterBasename(file)
      .normalize('NFKD')
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `chapter-${index + 1}`
    let id = /^\w/.test(baseId) && !baseId.startsWith('_')
      ? baseId
      : `chapter-${baseId}`
    const uniqueBaseId = id
    let suffix = 2
    while (used.has(id))
      id = `${uniqueBaseId}-${suffix++}`
    used.add(id)
    result.set(file, id)
  })

  return result
}

function resolveChapters(
  chapters: readonly AuthoringChapterSource[],
  override?: AuthoringOverride,
): ResolvedChapter[] {
  const values = chapters.map(chapter => ({
    file: chapter.file,
    name: chapter.name ?? chapterBasename(chapter.file),
    content: override?.file === chapter.file
      ? override.content
      : chapter.content ?? '',
  }))
  if (override && !values.some(chapter => chapter.file === override.file)) {
    values.push({
      file: override.file,
      name: override.file.split('/').pop()?.replace(CHAPTER_EXTENSION_RE, '') ?? override.file,
      content: override.content,
    })
  }

  const ids = createAuthoringChapterIdMap(values.map(chapter => chapter.file))
  return values.map(chapter => ({
    ...chapter,
    id: ids.get(chapter.file)!,
  }))
}

function diagnosticFromError(error: unknown, file: string): CompileDiagnostic {
  return {
    code: 'ADV_STUDIO_RUNTIME_PARSE_FAILED',
    severity: 'error',
    message: error instanceof Error ? error.message : String(error),
    source: { file },
  }
}

/**
 * Compile the chapters an author has open into one runtime program, with
 * source-aware rows for structure views and diagnostics that point at files,
 * lines and columns.
 */
export async function compileAuthoringProgram(
  options: CompileAuthoringProgramOptions,
): Promise<AuthoringProgramResult> {
  const sources = resolveChapters(options.chapters, options.override)
  let compiled
  try {
    compiled = await compileMarkdownProgram({
      id: 'adv-studio:authoring',
      chapters: sources.map(chapter => ({
        id: chapter.id,
        title: chapter.name,
        content: chapter.content,
        sourcePath: chapter.file,
      })),
      glossary: options.glossary,
      glossarySourcePath: options.glossarySourcePath,
      requiredPlugins: options.requiredPlugins,
      resources: options.resources,
      ...(options.syntaxVersion === undefined ? {} : { syntaxVersion: options.syntaxVersion }),
    }, options.markdownCompiler)
  }
  catch (error) {
    return {
      rows: [],
      diagnostics: [diagnosticFromError(error, options.override?.file ?? sources[0]?.file ?? '')],
    }
  }

  if (!compiled.program) {
    const diagnostics = compiled.diagnostics.map(item =>
      item.code === 'ADV_RUNTIME_PARSE_ERROR' || item.code === 'ADV_RUNTIME_INVALID_LINE_ID'
        ? { ...item, code: 'ADV_STUDIO_RUNTIME_PARSE_FAILED' }
        : item,
    )
    return { rows: [], diagnostics }
  }

  // Rows use the same parse as the executable program, without exposing ranges
  // or attributing the compiler-generated end node to an authored statement.
  const sourceAt = (address: string) => {
    const location = compiled.sourceMap?.[address]
    return location && { file: location.file, line: location.line, column: location.column }
  }

  const pluginDiagnostics: CompileDiagnostic[] = validateRuntimeProgramPlugins(
    compiled.program,
    options.plugins ?? [],
  ).map(diagnostic => ({
    code: diagnostic.code,
    severity: diagnostic.severity,
    message: diagnostic.message,
    source: diagnostic.address
      ? sourceAt(`${diagnostic.address.chapterId}#${diagnostic.address.nodeId}`)
      : undefined,
  }))

  const rows = Object.values(compiled.program.chapters).flatMap(chapter => (
    chapter.order.map(nodeId => ({
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      nodeId,
      kind: chapter.nodes[nodeId].kind,
      next: chapter.nodes[nodeId].next,
      source: (nodeId === 'end' ? undefined : sourceAt(`${chapter.id}#${nodeId}`))
        ?? { file: sources.find(source => source.id === chapter.id)?.file },
    }))
  ))

  return {
    program: compiled.program,
    rows,
    diagnostics: [...compiled.diagnostics, ...pluginDiagnostics],
  }
}
