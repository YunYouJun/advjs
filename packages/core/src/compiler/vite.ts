import type { JsonObject } from '@advjs/runtime'
import type { Plugin } from 'vite'
import type { CompileDiagnostic, MarkdownProgramSource } from './types'
import { createHash } from 'node:crypto'
import { isRuntimeIdentifier } from './address'
import { compileMarkdownProgram } from './markdown'

export interface AdvScriptResolveContext {
  id: string
  path: string
  code: string
  addWatchFile: (file: string) => void
}

export interface AdvScriptPluginOptions {
  /** Optional custom resolver to supply program ID, multi-chapter sources, or plugin/variable metadata. */
  resolveSource?: (
    context: AdvScriptResolveContext,
  ) => MarkdownProgramSource | null | undefined | Promise<MarkdownProgramSource | null | undefined>
  /** Optional lightweight program ID resolver when `resolveSource` is not provided. */
  programId?: (context: { id: string, path: string, code: string }) => string | undefined
  /** Default plugin requirements when `resolveSource` is not provided or omitted. */
  requiredPlugins?: Record<string, string>
  /** Default static-analysis variables when `resolveSource` is not provided or omitted. */
  variables?: JsonObject
  /** Default resource catalog when `resolveSource` is not provided or omitted. */
  resources?: MarkdownProgramSource['resources']
  /** Default AdvScript syntax version when `resolveSource` is not provided or omitted. */
  syntaxVersion?: 1 | 2
  /** Optional hook to inspect compiler diagnostics (including non-fatal warnings). */
  onDiagnostics?: (diagnostics: CompileDiagnostic[], context: { id: string, path: string }) => void
}

function normalizeScriptPath(id: string): string {
  return id.replaceAll('\\', '/')
}

function defaultProgramId(path: string): string {
  const filename = path.split('/').pop() ?? 'story.adv.md'
  const stem = filename.replace(/\.adv\.md$/iu, '')
  if (isRuntimeIdentifier(stem))
    return stem
  const suffix = createHash('sha256').update(stem).digest('hex').slice(0, 8)
  const normalized = stem.replace(/[^\w.-]+/gu, '-').replace(/^[._-]+|-+$/gu, '')
  return isRuntimeIdentifier(normalized) ? `${normalized}-${suffix}` : `story-${suffix}`
}

function formatLocation(diagnostic: CompileDiagnostic, fallbackPath: string): string | undefined {
  const src = diagnostic.source
  if (!src?.file && src?.line === undefined)
    return undefined
  const file = src.file ?? fallbackPath
  if (src.line === undefined)
    return file
  return src.column === undefined ? `${file}:${src.line}` : `${file}:${src.line}:${src.column}`
}

function formatDiagnostics(diagnostics: readonly CompileDiagnostic[], path: string): string {
  if (!diagnostics.length)
    return `Failed to compile ${path}: compiler returned no RuntimeProgram`
  return diagnostics
    .map((item) => {
      const loc = formatLocation(item, path)
      const prefix = loc ? `[${loc}] ` : ''
      const hint = item.suggestion ? ` (${item.suggestion})` : ''
      return `${prefix}${item.code}: ${item.message}${hint}`
    })
    .join('\n')
}

/**
 * Lightweight build-time Vite plugin that compiles `*.adv.md` into `RuntimeProgram` JSON.
 *
 * Intended for embedded Vite hosts paired with `@advjs/runtime`. Do not combine this
 * plugin with the full `advjs` framework's Markdown-to-Vue loader
 * (`packages/advjs/node/vite/loaders.ts`).
 *
 * Query imports are passed through untouched: `?raw`, `?url`, and `?url&inline` are
 * handled natively by Vite, while bare `?inline` requires another applicable loader.
 */
export function advScriptPlugin(options: AdvScriptPluginOptions = {}): Plugin {
  const seenProgramIds = new Map<string, string>()

  return {
    name: 'advjs:script',
    enforce: 'pre',
    buildStart() {
      seenProgramIds.clear()
    },
    async transform(code, id) {
      if (id.includes('?'))
        return null
      const path = normalizeScriptPath(id)
      if (!path.endsWith('.adv.md'))
        return null

      const context: AdvScriptResolveContext = {
        id,
        path,
        code,
        addWatchFile: file => this.addWatchFile(file),
      }
      const resolved = options.resolveSource
        ? await options.resolveSource(context)
        : undefined
      if (options.resolveSource && resolved === null)
        return null

      const selectedId = resolved?.id ?? options.programId?.({ id, path, code }) ?? defaultProgramId(path)
      const existingPath = seenProgramIds.get(selectedId)
      if (existingPath && existingPath !== path) {
        throw new Error(
          `Duplicate ADV.JS program ID "${selectedId}" produced by "${existingPath}" and "${path}". `
          + 'Configure options.programId or options.resolveSource to assign unique IDs.',
        )
      }
      seenProgramIds.set(selectedId, path)

      const source: MarkdownProgramSource = resolved ?? {
        id: selectedId,
        chapters: [{
          id: selectedId,
          content: code,
          sourcePath: path.split('/').pop() ?? path,
        }],
        ...(options.requiredPlugins ? { requiredPlugins: options.requiredPlugins } : {}),
        ...(options.resources ? { resources: options.resources } : {}),
        ...(options.syntaxVersion === undefined ? {} : { syntaxVersion: options.syntaxVersion }),
        ...(options.variables ? { staticAnalysis: { variables: options.variables } } : {}),
      }

      try {
        const { program, diagnostics } = await compileMarkdownProgram(source)
        options.onDiagnostics?.(diagnostics, { id, path })
        if (!program || diagnostics.some(item => item.severity === 'error'))
          throw new Error(formatDiagnostics(diagnostics, path))

        return {
          code: `export default ${JSON.stringify(program)}\n`,
          map: null,
        }
      }
      catch (error) {
        if (seenProgramIds.get(selectedId) === path)
          seenProgramIds.delete(selectedId)
        throw error
      }
    },
  }
}

export const vitePluginAdvScript = advScriptPlugin
