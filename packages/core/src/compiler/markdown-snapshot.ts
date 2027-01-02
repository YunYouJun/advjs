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

function shiftOffsetForLf(text: string, offset: number): number {
  return offset - (offset - lf(text.slice(0, offset)).length)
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
  for (const mark of records(node.data.marks)) {
    if (typeof mark.start === 'number' && typeof mark.end === 'number' && mark.start >= 0 && mark.end <= text.length) {
      mark.start = shiftOffsetForLf(text, mark.start)
      mark.end = shiftOffsetForLf(text, mark.end)
    }
  }
  for (const cue of records(node.data.cues)) {
    if (typeof cue.at === 'number' && cue.at >= 0 && cue.at <= text.length)
      cue.at = shiftOffsetForLf(text, cue.at)
  }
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
  return migrateDisplay(snapshot, previousProgram, currentProgram, normalizeDisplay, 'Markdown text line endings')
}

async function migrateDisplay(
  snapshot: unknown,
  previousProgram: RuntimeProgram,
  currentProgram: RuntimeProgram,
  apply: (node: RuntimeNode, target?: RuntimeNode) => void,
  allowed: string,
) {
  const saved = validateRuntimeSnapshot(snapshot, previousProgram)
  const { hash: previousHash, ...previous } = structuredClone(previousProgram)
  const current = structuredClone(currentProgram)
  const { hash: currentHash, ...target } = current
  if (await hashRuntimeProgram(previous) !== previousHash || await hashRuntimeProgram(target) !== currentHash)
    throw new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', 'Program content does not match its recorded hash')

  for (const chapter of Object.values(previous.chapters)) {
    for (const node of Object.values(chapter.nodes))
      apply(node, target.chapters[chapter.id]?.nodes[node.id])
  }
  if (await hashRuntimeProgram(previous) !== currentHash)
    throw new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', `Programs differ beyond ${allowed}`)

  saved.program.hash = currentHash
  return validateRuntimeSnapshot(saved, current)
}

/**
 * Opt-in migration for editorial corrections only. Keep the backup until the
 * new slot has been read back successfully. Glossary offsets and plugin data
 * are intentionally outside this policy.
 */
export async function migrateStoryText(
  snapshot: unknown,
  previous: RuntimeProgram,
  current: RuntimeProgram,
) {
  const backup = structuredClone(snapshot)
  const migrated = await migrateDisplay(backup, previous, current, (node, target) => {
    const data = node.data
    if (!data || !target?.data)
      return
    if (node.kind === 'choices') {
      const labels = records(target.data.options)
      for (const [i, option] of records(data.options).entries()) {
        const next = labels[i]
        if (typeof option.label === 'string' && typeof next?.label === 'string')
          option.label = next.label
      }
    }
    if (['dialog', 'text', 'narration'].includes(node.kind) && !data.glossary && !target.data.glossary
      && typeof data.text === 'string' && typeof target.data.text === 'string') {
      data.text = target.data.text
      if (target.data.marks !== undefined)
        data.marks = structuredClone(target.data.marks)
      else
        delete data.marks
      if (target.data.cues !== undefined)
        data.cues = structuredClone(target.data.cues)
      else
        delete data.cues
    }
  }, 'dialogue and choice labels')
  return { backup: backup as RuntimeSnapshot, migrated }
}
