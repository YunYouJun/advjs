import type { AdvAst } from '@advjs/types'
import { parseAst } from '@advjs/parser'

/** Same number of physical lines, so later nodes only move in UTF-16 offsets. */
function move<T extends AdvAst.Node>(node: T, delta: number): T {
  if (!node.position)
    return node
  const { start, end } = node.position
  return {
    ...node,
    position: {
      start: { ...start, offset: start.offset! + delta },
      end: { ...end, offset: end.offset! + delta },
    },
  }
}

function moveInline(node: AdvAst.PhrasingContent, delta: number): AdvAst.PhrasingContent {
  const moved = move(node, delta)
  if ('children' in moved)
    moved.children = moved.children.map(child => moveInline(child, delta))
  return moved
}

function movePassage(node: AdvAst.Item, delta: number): AdvAst.Item {
  const moved = move(node, delta)
  if (moved.type === 'choices')
    moved.choices = moved.choices.map(choice => move(choice, delta))
  if (moved.type === 'dialog' || moved.type === 'paragraph')
    moved.children = moved.children.map(child => child.type === 'dialog' ? movePassage(child, delta) as AdvAst.Dialog : moveInline(child, delta))
  if (moved.type === 'narration' && moved.inline)
    moved.inline = moved.inline.map(child => moveInline(child, delta))
  return moved
}

/**
 * Reparse a self-contained dialogue with the same Markdown grammar. Only the
 * spoken line can change. Blank lines isolate the paragraph, and brackets can
 * introduce references whose interpretation depends on the whole document.
 */
export async function reparseDialogue(
  previous: { content: string, ast: AdvAst.Root },
  content: string,
): Promise<AdvAst.Root | undefined> {
  const { content: before, ast } = previous
  if (ast.glossaryDiagnostics || ast.inlineDiagnostics)
    return

  let offset = 0
  while (offset < before.length && before.charCodeAt(offset) === content.charCodeAt(offset))
    offset++
  const index = ast.children.findIndex(node => (node.position?.end.offset ?? -1) >= offset)
  const current = ast.children[index]
  if (current?.type !== 'dialog' || !current.position)
    return
  const { start, end } = current.position
  if (start.offset === undefined || end.offset === undefined || start.column !== 1 || end.line !== start.line + 1)
    return
  const delta = content.length - before.length
  const nextEnd = end.offset + delta
  const body = before.indexOf('\n', start.offset) + 1
  if (offset < body || nextEnd <= body
    || (start.offset && before.slice(start.offset - 2, start.offset) !== '\n\n')
    || (end.offset < before.length && !before.startsWith('\n\n', end.offset) && before.slice(end.offset) !== '\n')
    || content.slice(nextEnd) !== before.slice(end.offset)) {
    return
  }

  const block = content.slice(start.offset, nextEnd)
  if (block.includes('[') || block.includes('\n', body - start.offset))
    return
  // In syntax: 2, directives or inline formatting require full chapter parsing to guarantee equivalence.
  if (ast.syntaxVersion === 2 && /[\\{}`*_~&]/u.test(block))
    return

  // A malformed ID must be reported at its original chapter location.
  const parsed = await parseAst(block, '', undefined, { syntaxVersion: ast.syntaxVersion }).catch(() => undefined)
  const next = parsed?.children[0]
  if (next?.type !== 'dialog' || next.position?.end.offset !== block.length || parsed?.inlineDiagnostics)
    return
  next.position = {
    start,
    end: { ...end, column: next.position.end.column, offset: nextEnd },
  }

  const children = ast.children.slice()
  children[index] = next
  if (delta) {
    for (let i = index + 1; i < children.length; i++)
      children[i] = movePassage(children[i], delta)
  }
  return { ...ast, children }
}
