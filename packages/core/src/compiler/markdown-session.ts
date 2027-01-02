import type { MarkdownParser } from '@advjs/parser'
import type { RuntimeProgram } from '@advjs/runtime'
import type { AdvAst } from '@advjs/types'
import type { CompileResult, MarkdownProgramSource } from './types'
import { normalizeMarkdownSource, parseAst, remarkMarkdownParser } from '@advjs/parser'
import { compileMarkdownChapters, createMarkdownCache } from './markdown'
import { reparseDialogue } from './markdown-edit'

export interface MarkdownCompiler {
  /** Use the same syntax when projecting author sources for the player. */
  readonly parser: MarkdownParser
  compile: (source: MarkdownProgramSource) => Promise<CompileResult<RuntimeProgram>>
  /** A detached preview of the latest chapter. Offsets index its returned LF text. */
  readChapter: (id: string) => { content: string, ast: AdvAst.Root } | undefined
  clear: () => void
  /** Counts from the latest compilation. */
  stats: () => { parsed: number, reused: number, cached: number }
}

interface ChapterEntry {
  content: string
  ast: AdvAst.Root
}

/** Own one per workspace and syntax configuration. Only the last revision is retained. */
export function createMarkdownCompiler({ parser = remarkMarkdownParser }: { parser?: MarkdownParser } = {}): MarkdownCompiler {
  let previous: { id: string, glossary: string, syntaxVersion: 1 | 2, entries: Map<string, ChapterEntry> } | undefined
  let revision = 0
  let cache = createMarkdownCache()
  let stats = { parsed: 0, reused: 0, cached: 0 }

  return {
    get parser() { return parser },
    async compile(source) {
      const request = ++revision
      const glossary = normalizeMarkdownSource(source.glossary ?? '')
      const syntaxVersion: 1 | 2 = source.syntaxVersion ?? 1
      const prior = previous?.id === source.id && previous.glossary === glossary && previous.syntaxVersion === syntaxVersion ? previous.entries : undefined
      const entries = new Map<string, ChapterEntry>()
      let parsed = 0
      let reused = 0
      const result = await compileMarkdownChapters(source, async (id, content) => {
        const entry = prior?.get(id)
        if (entry?.content === content) {
          reused++
          entries.set(id, entry)
          return entry.ast
        }
        parsed++
        const updated = entry && parser === remarkMarkdownParser
          ? await reparseDialogue(entry, content)
          : undefined
        const ast = updated ?? await parseAst(content, glossary, parser, { syntaxVersion })
        entries.set(id, { content, ast })
        return ast
      }, cache)
      // A superseded request or a closed project cannot repopulate the cache.
      if (request === revision) {
        previous = { id: source.id, glossary, syntaxVersion, entries }
        stats = { parsed, reused, cached: entries.size }
      }
      return result
    },
    readChapter(id) {
      const entry = previous?.entries.get(id)
      return entry && structuredClone(entry)
    },
    clear() {
      revision++
      cache = createMarkdownCache()
      previous = undefined
      stats = { parsed: 0, reused: 0, cached: 0 }
    },
    stats: () => ({ ...stats }),
  }
}
