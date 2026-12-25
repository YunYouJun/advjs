/**
 * Text-level handling of one segment file: unwrapping the model's reply, normalising the
 * frontmatter and title, and finding the closing choice block. Structure is checked on the
 * compiled program (`validate.ts`), not here.
 */

const FENCE = /^\s*(`{3,}|~{3,})/
const TITLE = /^##\s+(\S.*)$/
const ANCHOR = /\s*\{#[^}]*\}\s*$/

export interface PreparedSegment {
  /** The file as the host writes it: normalised frontmatter, title with the host's anchor. */
  source: string
  title?: string
  plotSummary?: string
  /** Something other than a blank line sits between the frontmatter and the title. */
  titleNotFirst: boolean
}

/** Code points, so a CJK character and a Latin letter both count as one. */
export function textLength(text: string): number {
  return [...text].length
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && /^["'].*["']$/.test(trimmed) && trimmed[0] === trimmed.at(-1)) {
    if (trimmed[0] === '"') {
      try {
        return JSON.parse(trimmed)
      }
      catch {}
    }
    return trimmed.slice(1, -1).replaceAll('\'\'', '\'')
  }
  return trimmed
}

/** Drops a wrapping code fence and any chatter before the file starts. */
export function extractSource(reply: string): string {
  let lines = reply.replace(/\r\n?/g, '\n').trim().split('\n')
  const opening = lines[0]?.trim().match(/^(`{3,}|~{3,})[ \t]*([\w-]*)$/)
  if (opening && opening[2] !== 'yaml' && lines.length > 1 && lines.at(-1)!.trim() === opening[1])
    lines = lines.slice(1, -1)
  const start = lines.findIndex(line => line.trim() === '---' || TITLE.test(line))
  if (start > 0)
    lines = lines.slice(start)
  return lines.join('\n').trim()
}

/**
 * Normalises a reply into the file the host writes: frontmatter reduced to a JSON-quoted
 * `plotSummary`, the first `## ` heading given the host's anchor `{#chapterId}` (an anchor the
 * model wrote is dropped).
 */
export function prepareSegment(reply: string, chapterId: string): PreparedSegment {
  const lines = extractSource(reply).split('\n')
  let plotSummary: string | undefined
  let body = 0
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---')
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const match = line.match(/^plotSummary:(.*)$/)
        if (match)
          plotSummary = unquote(match[1]) || undefined
      }
      body = end + 1
    }
  }

  const rest = lines.slice(body)
  const titleIndex = rest.findIndex(line => TITLE.test(line))
  let title: string | undefined
  if (titleIndex !== -1) {
    title = rest[titleIndex].match(TITLE)![1].replace(ANCHOR, '').trim() || undefined
    rest[titleIndex] = `## ${title ?? ''} {#${chapterId}}`
  }
  const titleNotFirst = titleIndex === -1 || rest.slice(0, titleIndex).some(line => line.trim())

  const frontmatter = plotSummary === undefined ? [] : ['---', `plotSummary: ${JSON.stringify(plotSummary)}`, '---', '']
  return {
    source: `${[...frontmatter, ...rest].join('\n').trim()}\n`,
    title,
    plotSummary,
    titleNotFirst,
  }
}

/**
 * Returns all contiguous top-level list blocks outside fenced code as arrays of 0-based line indices.
 */
function choiceGroups(source: string): number[][] {
  let fence: string | undefined
  const groups: number[][] = []
  let current: number[] = []
  source.split('\n').forEach((line, index) => {
    const marker = line.match(FENCE)?.[1]
    if (marker) {
      if (!fence) {
        if (!/^\s/.test(line) && current.length) {
          groups.push(current)
          current = []
        }
        fence = marker
      }
      else if (line.trim().startsWith(fence)) {
        fence = undefined
      }
      return
    }
    if (fence)
      return
    if (/^[-*+]\s+\S/.test(line)) {
      current.push(index)
    }
    else if (line.trim() && !/^\s/.test(line) && current.length) {
      groups.push(current)
      current = []
    }
  })
  if (current.length)
    groups.push(current)
  return groups
}

/**
 * 0-based line indexes of the top-level items of the file's last list (or the list starting near
 * `preferredLine`, 1-based), outside fenced code.
 */
export function choiceLines(source: string, preferredLine?: number): number[] {
  const groups = choiceGroups(source)
  if (!groups.length)
    return []
  if (preferredLine !== undefined) {
    const target = preferredLine - 1
    const exact = groups.find(group => group[0] === target)
      ?? groups.find(group => target >= group[0] && target <= group.at(-1)!)
    if (exact)
      return exact
    let best = groups.at(-1)!
    let bestDist = Math.abs(best[0] - target)
    for (const group of groups) {
      const dist = Math.abs(group[0] - target)
      if (dist < bestDist) {
        best = group
        bestDist = dist
      }
    }
    return best
  }
  return groups.at(-1)!
}

/**
 * Finds the 0-based line index immediately after a top-level list item, skipping any indented
 * continuation lines and indented fenced code blocks (such as YAML `actions:`) belonging to it.
 */
function findListItemEnd(lines: readonly string[], itemStart: number): number {
  let fence: string | undefined
  let i = itemStart + 1
  while (i < lines.length) {
    const line = lines[i]
    const marker = line.match(FENCE)?.[1]
    if (fence) {
      if (marker && line.trim().startsWith(fence))
        fence = undefined
      i++
      continue
    }
    if (marker && /^\s/.test(line)) {
      fence = marker
      i++
      continue
    }
    if (/^\s+\S/.test(line)) {
      i++
      continue
    }
    if (line.trim() === '') {
      let lookahead = i + 1
      while (lookahead < lines.length && lines[lookahead].trim() === '')
        lookahead++
      if (lookahead < lines.length && /^\s+\S/.test(lines[lookahead])) {
        i = lookahead
        continue
      }
      break
    }
    break
  }
  return i
}

/** Escapes text for use inside `[…]` so it reads back as the same label. */
export function escapeLinkText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]()<>!]/g, '\\$&')
}

/**
 * Normalises a player's single-line free input: removes line breaks, collapses whitespace,
 * trims edges, and clamps to `maxLength` Unicode code points.
 */
export function sanitizeFreeInput(text: string, maxLength?: number): string {
  const cleaned = text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (maxLength !== undefined && maxLength >= 0)
    return [...cleaned].slice(0, maxLength).join('').trim()
  return cleaned
}

/**
 * Turns choice items into links. `targets[i]` is `chapter#anchor`; `undefined` leaves item `i`
 * as written. Labels come from the compiled program, so markup in the original is not carried over.
 */
export function linkChoices(
  source: string,
  labels: readonly string[],
  targets: readonly (string | undefined)[],
  preferredLine?: number,
): string {
  const lines = source.split('\n')
  const items = choiceLines(source, preferredLine)
  if (items.length !== labels.length)
    throw new Error(`Expected ${labels.length} choice lines, found ${items.length}`)
  items.forEach((line, i) => {
    const target = targets[i]
    if (target)
      lines[line] = `- [${escapeLinkText(labels[i])}](${target})`
  })
  return lines.join('\n')
}

/**
 * Links existing choices (if any) and appends the player's free input as a real choice pointing
 * to `freeTarget`. When the chapter had no choices (e.g. a birth scene), appends a new list item.
 */
export function appendFreeChoice(
  source: string,
  labels: readonly string[],
  targets: readonly (string | undefined)[],
  freeLabel: string,
  freeTarget: string,
  preferredLine?: number,
): string {
  const newChoiceLine = `- [${escapeLinkText(freeLabel)}](${freeTarget})`
  if (labels.length === 0) {
    const trimmed = source.trimEnd()
    return `${trimmed}\n\n${newChoiceLine}\n`
  }
  const linked = linkChoices(source, labels, targets, preferredLine)
  const lines = linked.split('\n')
  const items = choiceLines(linked, preferredLine)
  const insertAt = findListItemEnd(lines, items.at(-1)!)
  lines.splice(insertAt, 0, newChoiceLine)
  return lines.join('\n')
}

/**
 * Appends a single continuation choice to a branchless chapter so exported runs stay playable.
 */
export function appendContinueChoice(source: string, label: string, target: string): string {
  const trimmed = source.trimEnd()
  return `${trimmed}\n\n- [${escapeLinkText(label)}](${target})\n`
}
