import type { FlowEditDocument } from '@advjs/core'
import type { AdvProjectFileMap, JsonObject, RuntimeAddress, RuntimeProgram, RuntimeSnapshot } from '@advjs/types'
import { createProjectGameConfig, derivePresentationState, planFlowChapterCreation, serializeFlowDocument, validateFlowEdit } from '@advjs/core'
import { createPreviewSnapshotAtAddress, resolvePlayableCursor } from './story-preview-address'

export interface NativeFlowPreviewSelection {
  document: FlowEditDocument
  nodeId: string
  lineId?: string
}

/** Resolve authored identity, never a node's current array index or guessed compiler suffix. */
export function nativeFlowPreviewAddress(program: RuntimeProgram, selection: NativeFlowPreviewSelection): RuntimeAddress {
  const source = selection.document.nodes.find(node => node.id === selection.nodeId)
  const chapter = program.chapters[selection.document.id]
  if (!source || !chapter?.nodes[source.id])
    throw new Error('ADV_FLOW_PREVIEW_NODE_MISSING: Select a node in the current draft')
  const lineId = selection.lineId
    ?? (typeof source.lineId === 'string' ? source.lineId : undefined)
    ?? (Array.isArray(source.dialogues) && typeof source.dialogues[0]?.lineId === 'string' ? source.dialogues[0].lineId : undefined)
  if (!lineId)
    return { chapterId: chapter.id, nodeId: source.id }
  const authoredLines = [source.lineId, ...(Array.isArray(source.dialogues) ? source.dialogues.map(dialogue => dialogue.lineId) : [])]
  const matches = Object.values(chapter.nodes).filter(node => node.data?.lineId === lineId)
  if (!authoredLines.includes(lineId) || matches.length !== 1)
    throw new Error('ADV_FLOW_PREVIEW_LINE_MISSING: The selected dialogue line is no longer in this node')
  return { chapterId: chapter.id, nodeId: matches[0]!.id }
}

/** Compile only in memory, including a new chapter's source declaration. No write port exists here. */
export async function compileNativeFlowPreview(input: NativeFlowPreviewSelection & { files: AdvProjectFileMap, path: string }) {
  const files = Object.hasOwn(input.files, input.path)
    ? { ...input.files, [input.path]: serializeFlowDocument(input.document) }
    : (await planFlowChapterCreation(input)).files
  const result = await validateFlowEdit({ files, path: input.path, document: input.document })
  if (!result.valid || !result.compilation.project.program)
    return { ...result, files, config: undefined }
  const config = createProjectGameConfig(result.compilation, files)
  const selected = nativeFlowPreviewAddress(result.compilation.project.program, input)
  const { cursor } = resolvePlayableCursor(result.compilation.project.program, selected, config.variables)
  derivePresentationState(result.compilation.project.program, cursor, config.variables)
  return { ...result, files, config }
}

/** Same durable-stage primitive as Studio authoring; no entry traversal, actions or one-shot cues. */
export function nativeFlowPreviewSnapshot(
  program: RuntimeProgram,
  origin: RuntimeSnapshot,
  selection: NativeFlowPreviewSelection,
  variables: JsonObject = {},
) {
  const selected = nativeFlowPreviewAddress(program, selection)
  const { snapshot, diagnostics } = createPreviewSnapshotAtAddress(program, origin, selected, variables)
  return { snapshot, selected, diagnostics }
}
