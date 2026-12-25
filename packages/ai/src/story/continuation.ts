import type { JsonObject } from '@advjs/types'
import type { StoryLocale, StoryModeSpec, StoryVariableRule } from './types'

function parseGameJson(files: Record<string, string>): { title?: string, variables: JsonObject } {
  const raw = files['adv/settings/game.json']
  if (!raw)
    return { variables: {} }
  try {
    const parsed = JSON.parse(raw)
    const variables = parsed?.variables && typeof parsed.variables === 'object' && !Array.isArray(parsed.variables)
      ? parsed.variables as JsonObject
      : {}
    return { title: typeof parsed?.title === 'string' ? parsed.title : undefined, variables }
  }
  catch {
    return { variables: {} }
  }
}

function inferVariableRules(variables: JsonObject): Record<string, StoryVariableRule> {
  const rules: Record<string, StoryVariableRule> = {}
  for (const [key, value] of Object.entries(variables)) {
    if (typeof value === 'number')
      rules[key] = { actions: ['variables/increment', 'variables/decrement', 'variables/set'], maxStep: 2 }
    else if (typeof value === 'boolean')
      rules[key] = { actions: ['variables/set'] }
    else if (Array.isArray(value))
      rules[key] = { actions: ['variables/push-unique', 'variables/remove'], keep: 8 }
    else if (typeof value === 'string')
      rules[key] = { actions: ['variables/set'] }
  }
  return rules
}

function unwrittenChapter(locale: StoryLocale): string {
  return locale === 'en'
    ? `## Unwritten scene {#unwritten}\n\n> This branch has not been written yet.\n\n- [Return to the start](start#start)\n`
    : `## 未写的支线 {#unwritten}\n\n> 这条路线还没有写。\n\n- [回到开头](start#start)\n`
}

function fallbackContinuation(locale: StoryLocale): string {
  return locale === 'en'
    ? `---\nplotSummary: A quiet pause before the next turn.\n---\n\n## A Quiet Pause\n\n> For a moment, nothing moves. You catch your breath and look ahead.\n\n- Keep going\n- Look around\n`
    : `---\nplotSummary: 在下一步到来前短暂地停了下来。\n---\n\n## 短暂的停顿\n\n> 一时间，四周安静下来。你深吸一口气，看向前面。\n\n- 继续往前走\n- 再仔细看看四周\n`
}

/**
 * Ensures any hand-written ADV.JS project can act as a seed for AI continuation by adding
 * an `unwritten` anchor chapter when missing and returning a matching fallback segment.
 */
export function prepareContinuationSeed(
  sourceFiles: Record<string, string>,
  locale: StoryLocale,
): { files: Record<string, string>, fallback: string } {
  const files: Record<string, string> = { ...sourceFiles }
  const entryChapter = (() => {
    try {
      const parsed = JSON.parse(files['adv/settings/game.json'] ?? '{}')
      return typeof parsed.entryChapterId === 'string' ? parsed.entryChapterId : undefined
    }
    catch {
      return undefined
    }
  })()

  if (!Object.keys(files).some(path => /^adv\/chapters\/unwritten\//.test(path))) {
    const entryAnchor = (() => {
      if (!entryChapter)
        return undefined
      const chapterFiles = Object.keys(files)
        .filter(path => path.startsWith(`adv/chapters/${entryChapter}/`) && path.endsWith('.adv.md'))
        .sort()
      for (const path of chapterFiles) {
        const match = files[path]?.match(/\{#([\w-]+)\}/)
        if (match)
          return `${entryChapter}#${match[1]}`
      }
      return `${entryChapter}#${entryChapter}`
    })()
    files['adv/chapters/unwritten/01.adv.md'] = entryAnchor
      ? unwrittenChapter(locale).replace('start#start', entryAnchor)
      : unwrittenChapter(locale)
  }

  return { files, fallback: fallbackContinuation(locale) }
}

/**
 * Creates a generic `StoryModeSpec` for continuing a hand-written project with AI while
 * keeping the project's existing variables and narrative voice.
 */
export function createContinuationMode(options: {
  id: string
  files: Record<string, string>
  examples?: string[]
}): StoryModeSpec {
  const { title, variables } = parseGameJson(options.files)
  const chapterExamples = options.examples?.length
    ? options.examples
    : Object.keys(options.files)
        .filter(path => /^adv\/chapters\/(?!unwritten\/).+\.adv\.md$/.test(path))
        .sort()
        .slice(0, 2)

  return {
    id: `continuation:${options.id}`,
    chapterId: index => `ai${index}`,
    choices: { min: 2, max: 3 },
    maxNodes: 12,
    limits: {
      zh: {
        title: 16,
        plotSummary: 50,
        text: 320,
        freeInput: 60,
        values: Object.fromEntries(Object.keys(variables).map(key => [key, 24])),
      },
      en: {
        title: 40,
        plotSummary: 140,
        text: 960,
        freeInput: 120,
        values: Object.fromEntries(Object.keys(variables).map(key => [key, 48])),
      },
    },
    variables: inferVariableRules(variables),
    continueLabel: { zh: '继续', en: 'Continue' },
    rules: `You are continuing an existing interactive story${title ? ` titled "${title}"` : ''}.
- Stay completely faithful to the tone, point of view, setting, and characters in the provided files.
- Write one focused scene beat that responds directly to the player's action, then offer 2–3 natural next choices.
- Do not repeat headings or passages that already appeared.`,
    examples: chapterExamples,
    temperature: 0.85,
    maxTokens: 600,
  }
}
