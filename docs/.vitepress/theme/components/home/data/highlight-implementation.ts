import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

function create() {
  return createHighlighterCore({
    themes: [import('shiki/themes/github-dark.mjs')],
    langs: [import('shiki/langs/vue.mjs'), import('shiki/langs/typescript.mjs')],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
}

let pending: ReturnType<typeof create> | undefined

/** Only called for the repository files in demoSources, never for generated stories. */
export async function highlightImplementation(source: string, path: string) {
  const highlighter = await (pending ??= create().catch((error) => {
    pending = undefined
    throw error
  }))
  return highlighter.codeToHtml(source, {
    lang: path.endsWith('.vue') ? 'vue' : 'typescript',
    theme: 'github-dark',
  })
}
