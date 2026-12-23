import type { JsonObject, RuntimeAddress, RuntimeProgram, RuntimeSnapshot, RuntimeState } from '@advjs/types'
import { createInitialRuntimeState, derivePresentationState, runtimeConditionMatches, visibleRuntimeChoices } from '@advjs/core'

export interface PlayableCursorResult {
  cursor: RuntimeAddress
  terminal: boolean
  state: RuntimeState
}

const SILENT_NODE_KINDS = new Set(['anchor', 'scene', 'effects', 'actions'])

function toPlainAddress(address: RuntimeAddress): RuntimeAddress {
  return { chapterId: address.chapterId, nodeId: address.nodeId }
}

/** Walk explicit compiled routes past silent or unmatched nodes until a playable stop or end. */
export function resolvePlayableCursor(
  program: RuntimeProgram,
  selected: RuntimeAddress,
  variables: JsonObject = {},
): PlayableCursorResult {
  const plainSelected = toPlainAddress(selected)
  const state = createInitialRuntimeState(program, variables)
  const seen = new Set<string>()
  let cursor: RuntimeAddress = plainSelected
  let terminal = false
  while (true) {
    const key = `${cursor.chapterId}#${cursor.nodeId}`
    if (seen.has(key) || seen.size >= 1000)
      throw new Error('ADV_FLOW_PREVIEW_SILENT_LOOP: No playable node follows this selection')
    seen.add(key)
    const node = program.chapters[cursor.chapterId]?.nodes[cursor.nodeId]
    if (!node)
      throw new Error('ADV_FLOW_PREVIEW_NODE_MISSING: The selected route is no longer available')
    if (runtimeConditionMatches(node.when, variables) && !SILENT_NODE_KINDS.has(node.kind)
      && (node.kind !== 'choices' || visibleRuntimeChoices(node.data, state).length > 0)) {
      break
    }
    // The compiler has already resolved implicit order. Never fall through an
    // explicitly disconnected or redirected edge using array positions.
    if (!node.next) {
      terminal = true
      break
    }
    cursor = toPlainAddress(node.next)
  }
  return { cursor: toPlainAddress(cursor), terminal, state }
}

/** Build a clean preview snapshot positioned at a compiled address without replaying prior actions. */
export function createPreviewSnapshotAtAddress(
  program: RuntimeProgram,
  origin: RuntimeSnapshot,
  selected: RuntimeAddress,
  variables: JsonObject = {},
) {
  const plainSelected = toPlainAddress(selected)
  const { cursor, terminal, state } = resolvePlayableCursor(program, plainSelected, variables)
  const plainCursor = toPlainAddress(cursor)
  const node = program.chapters[plainCursor.chapterId]!.nodes[plainCursor.nodeId]!
  if (node.kind.includes('/'))
    throw new Error(`ADV_FLOW_PREVIEW_UNSUPPORTED_NODE: Jumping directly into plugin activity node "${node.kind}" is not supported; choose a preceding story node.`)
  const derived = derivePresentationState(program, plainCursor, variables)
  const snapshot: RuntimeSnapshot = {
    ...structuredClone(origin),
    state: {
      ...state,
      status: terminal || node.kind === 'end' ? 'ended' : node.kind === 'choices' ? 'waiting-choice' : 'playing',
      cursor: plainCursor,
      stage: derived.stage,
      visited: [`${plainCursor.chapterId}#${plainCursor.nodeId}`],
    },
    checkpoints: [],
    createdAt: Date.now(),
  }
  return { snapshot, selected: plainSelected, cursor: plainCursor, diagnostics: derived.diagnostics }
}
