import type { JsonObject, JsonValue, RuntimeNode, RuntimeProgram, RuntimeSnapshot } from '@advjs/runtime'
import { RuntimeSnapshotError, validateRuntimeSnapshot } from '@advjs/runtime'
import { hashRuntimeProgram } from './hash'

function records(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value)
    ? value.filter((item): item is JsonObject => item !== null && typeof item === 'object' && !Array.isArray(item))
    : []
}

function lf(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

function normalizeDefinition(children: JsonValue | undefined) {
  for (const item of records(children)) {
    if ((item.type === 'text' || item.type === 'inlineCode') && typeof item.value === 'string')
      item.value = lf(item.value)
    else if (item.children)
      normalizeDefinition(item.children)
  }
}

function normalizeDisplay(node: RuntimeNode) {
  if (node.kind === 'choices') {
    for (const option of records(node.data?.options)) {
      if (typeof option.label === 'string')
        option.label = lf(option.label)
    }
    return
  }
  if (!['text', 'narration', 'dialog'].includes(node.kind) || typeof node.data?.text !== 'string')
    return

  const text = node.data.text
  node.data.text = lf(text)
  for (const ref of records(node.data.glossary)) {
    // These are display offsets, unrelated to Markdown source coordinates.
    if (typeof ref.start === 'number' && typeof ref.end === 'number' && text.slice(ref.start, ref.end) === ref.label) {
      const removed = ref.start - lf(text.slice(0, ref.start)).length
      ref.start -= removed
      ref.end -= removed
    }
    if (typeof ref.definition === 'string')
      ref.definition = lf(ref.definition)
    normalizeDefinition(ref.definitionContent)
  }
}

/**
 * Explicit, offline migration using the two released programs. Never infer
 * compatibility from IDs alone or normalize arbitrary JSON (actions, variables,
 * plugin inputs, etc.). Runtime.restore still requires an exact program hash.
 */
export async function migrateMarkdownSnapshotLineEndings(
  snapshot: unknown,
  previousProgram: RuntimeProgram,
  currentProgram: RuntimeProgram,
): Promise<RuntimeSnapshot> {
  const saved = validateRuntimeSnapshot(snapshot, previousProgram)
  const { hash: previousHash, ...previous } = structuredClone(previousProgram)
  const current = structuredClone(currentProgram)
  const { hash: currentHash, ...target } = current
  if (await hashRuntimeProgram(previous) !== previousHash || await hashRuntimeProgram(target) !== currentHash)
    throw new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', 'Program content does not match its recorded hash')

  for (const chapter of Object.values(previous.chapters)) {
    for (const node of Object.values(chapter.nodes))
      normalizeDisplay(node)
  }
  if (await hashRuntimeProgram(previous) !== currentHash)
    throw new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', 'Programs differ beyond Markdown text line endings')

  saved.program.hash = currentHash
  return validateRuntimeSnapshot(saved, current)
}
