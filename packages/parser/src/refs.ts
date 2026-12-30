/**
 * Script reference extraction utilities.
 *
 * Extract character and scene references from .adv.md script content.
 * Shared by CLI `adv check` (Node) and Studio `projectValidation` (Browser).
 *
 * @module @advjs/parser
 */
import { inlineText, readInline, readSpeaker } from './inline'
import { mdParseSync, normalizeMarkdownSource } from './markdown'

// Match 【place，time，inOrOut】 scene blocks
const SCENE_BLOCK_RE = /^【(.+)】$/gm

/**
 * Extract character names referenced via `@Name` syntax from `.adv.md` content.
 *
 * Handles `@Name`, `@Name(status)`, and `@Name（状态）` patterns.
 */
export function extractCharacterRefs(content: string): string[] {
  if (!content.includes('@'))
    return []
  const names = new Set<string>()
  for (const line of normalizeMarkdownSource(content).split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('@'))
      continue
    // Most headers are plain. Resolve escapes and character references using
    // the same inline grammar as the compiler only where needed.
    let header = trimmed
    if (/[\\&*_~<[]/u.test(trimmed)) {
      const paragraph = mdParseSync(line.replace(/\\$/u, '')).children[0]
      if (paragraph?.type !== 'paragraph')
        continue
      header = inlineText(readInline(paragraph.children))
    }
    const name = readSpeaker(header)?.name
    if (name)
      names.add(name)
  }
  return [...names]
}

/**
 * Extract scene place names from `【place，time，inOrOut】` syntax in `.adv.md` content.
 */
export function extractSceneRefs(content: string): string[] {
  if (!content.includes('【'))
    return []
  const source = normalizeMarkdownSource(content)
  const places = new Set<string>()
  let match: RegExpExecArray | null
  SCENE_BLOCK_RE.lastIndex = 0
  // eslint-disable-next-line no-cond-assign
  while ((match = SCENE_BLOCK_RE.exec(source)) !== null) {
    const separator = '，'
    const parts = match[1].split(separator)
    if (parts[0])
      places.add(parts[0].trim())
  }
  return [...places]
}
