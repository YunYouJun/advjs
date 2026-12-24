// Node only. Both VitePress data loaders use the same grammar and palette.
import type { LanguageRegistration } from 'shiki'
import type { SourceLines } from './source-roles'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import advGrammar from '../../../../../../packages/parser/syntaxes/adv.tmLanguage.json'
import { toSourceLines } from './source-roles'

export async function loadStorySources(projects: Record<string, string>, scriptsOnly = false) {
  const highlighter = await createHighlighterCore({
    langs: [
      import('shiki/langs/markdown.mjs'),
      import('shiki/langs/yaml.mjs'),
      import('shiki/langs/json.mjs'),
      advGrammar as unknown as LanguageRegistration,
    ],
    themes: [import('shiki/themes/github-dark.mjs')],
    engine: createOnigurumaEngine(import('shiki/wasm')),
  })
  const tokenize = (source: string, lang: string): SourceLines => toSourceLines(highlighter.codeToTokens(source, {
    lang,
    theme: 'github-dark',
    includeExplanation: 'scopeName',
  }).tokens)
  try {
    return Object.fromEntries(await Promise.all(Object.entries(projects).map(async ([project, root]) => {
      const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile() && (!scriptsOnly || entry.name.endsWith('.adv.md')))
      return [project, Object.fromEntries(await Promise.all(files.map(async (entry) => {
        const path = join(entry.parentPath, entry.name)
        const source = (await readFile(path, 'utf8')).trimEnd()
        return [relative(root, path), tokenize(source, path.endsWith('.json') ? 'json' : 'adv')]
      })))]
    })))
  }
  finally {
    highlighter.dispose()
  }
}
