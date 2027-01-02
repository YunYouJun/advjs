import type {
  JsonObject,
  JsonValue,
  RuntimeAddress,
  RuntimeChapter,
  RuntimeChoice,
  RuntimeExpression,
  RuntimeProgram,
} from '@advjs/runtime'
import type {
  CompileDiagnostic,
  CompileResult,
  CompileSourceLocation,
  RuntimeChoiceInput,
  RuntimeNodeInput,
  RuntimeProgramInput,
  RuntimeTargetInput,
} from './types'
import { isDialogueLineId } from '@advjs/parser'
import { RUNTIME_SCHEMA_VERSION, RUNTIME_SCHEMA_VERSION_READING } from '@advjs/runtime'
import { validateAudioOperation } from '../runtime/audio-validation'
import { parseRuntimeExpression, RuntimeExpressionError } from '../runtime/expression'
import { resolveReadingAction, validateChapterReadingConfig, validateStageOperation } from '../runtime/stage-validation'
import { cloneJsonData } from '../utils/json'
import { isRuntimeIdentifier, parseRuntimeTarget } from './address'
import { analyzeRuntimeProgram, isDynamicRuntimeTarget } from './analyze'
import { hashRuntimeProgram } from './hash'

function error(code: string, message: string, source?: CompileSourceLocation): CompileDiagnostic {
  return { code, severity: 'error', message, source }
}

function isAddress(value: unknown): value is RuntimeAddress {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof (value as RuntimeAddress).chapterId === 'string'
    && typeof (value as RuntimeAddress).nodeId === 'string',
  )
}

// Dialogue, narration, text and anchor payloads are usually shallow. Copy
// string-only records directly. Nested plugin data still needs a deep copy.
function copyNodeData(data: JsonObject): JsonObject {
  for (const key of Object.keys(data)) {
    if (typeof data[key] !== 'string')
      return cloneJsonData(data)
  }
  return { ...data }
}

function choicesFromData(data: JsonObject | undefined): RuntimeChoiceInput[] | undefined {
  if (!Array.isArray(data?.options))
    return undefined

  return data.options.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return { id: '', label: '' }
    return {
      id: typeof value.id === 'string' ? value.id : '',
      label: typeof value.label === 'string' ? value.label : '',
      target: typeof value.target === 'string' || isAddress(value.target)
        ? value.target
        : undefined,
      when: typeof value.when === 'string' || (value.when && typeof value.when === 'object' && !Array.isArray(value.when))
        ? value.when as unknown as RuntimeExpression
        : undefined,
      actions: Array.isArray(value.actions)
        ? value.actions as unknown as RuntimeChoiceInput['actions']
        : undefined,
    }
  })
}

export function linkRuntimeProgram(input: RuntimeProgramInput): Promise<CompileResult<RuntimeProgram>> {
  return linkChapters(input)
}

export async function linkChapters(input: RuntimeProgramInput, hashProgram = hashRuntimeProgram): Promise<CompileResult<RuntimeProgram>> {
  const diagnostics: CompileDiagnostic[] = input.staticAnalysis ? analyzeRuntimeProgram(input) : []
  let dynamicTarget = false
  let usesReading = false
  const chapters = Object.create(null) as Record<string, RuntimeChapter>
  const chapterInputs = new Map<string, RuntimeProgramInput['chapters'][number]>()
  const nodeInputs = new Map<string, Map<string, RuntimeNodeInput>>()
  const lineIds = new Set<string>()
  const sourceMap: Record<string, CompileSourceLocation> = {}

  const compileCondition = (
    condition: string | RuntimeExpression | undefined,
    context: string,
    source?: CompileSourceLocation,
  ): RuntimeExpression | undefined => {
    if (!condition)
      return undefined
    if (typeof condition !== 'string')
      return cloneJsonData(condition)
    try {
      return parseRuntimeExpression(condition)
    }
    catch (cause) {
      diagnostics.push(error(
        'ADV_RUNTIME_INVALID_CONDITION',
        `Invalid condition in ${context}: ${cause instanceof RuntimeExpressionError ? cause.message : String(cause)}`,
        source,
      ))
      return undefined
    }
  }

  for (const chapterInput of input.chapters) {
    if (Object.hasOwn(chapters, chapterInput.id)) {
      diagnostics.push(error(
        'ADV_RUNTIME_DUPLICATE_CHAPTER',
        `Duplicate chapter id: ${chapterInput.id}`,
      ))
      continue
    }

    const nodes = Object.create(null) as RuntimeChapter['nodes']
    const order: string[] = []
    const inputs = new Map<string, RuntimeNodeInput>()
    for (const node of chapterInput.nodes) {
      const lineId = node.data?.lineId
      if (lineId !== undefined) {
        if (node.kind === 'dialog' && (typeof node.data?.speakerId !== 'string' || !node.data.speakerId.trim()))
          diagnostics.push(error('ADV_RUNTIME_INVALID_SPEAKER_ID', 'An identified dialogue requires a stable speaker ID', node.source))
        if (!['dialog', 'narration'].includes(node.kind) || !isDialogueLineId(lineId)) {
          diagnostics.push(error('ADV_RUNTIME_INVALID_LINE_ID', 'Dialogue line IDs require line_<uuidv7> and belong only to dialogue or narration nodes', node.source))
        }
        else if (lineIds.has(lineId)) {
          diagnostics.push(error('ADV_RUNTIME_DUPLICATE_LINE_ID', `Duplicate dialogue line ID: ${lineId}`, node.source))
        }
        else {
          lineIds.add(lineId)
        }
      }
      if (node.kind === 'effects' && Array.isArray(node.data?.operations)) {
        node.data.operations.forEach((operation) => {
          validateAudioOperation(operation, diagnostics, node.source)
          validateStageOperation(operation, diagnostics, node.source)
          if (operation && typeof operation === 'object' && !Array.isArray(operation) && operation.type === 'reading')
            usesReading = true
        })
      }
      if (Object.hasOwn(nodes, node.id)) {
        diagnostics.push(error(
          'ADV_RUNTIME_DUPLICATE_NODE',
          `Duplicate node id in ${chapterInput.id}: ${node.id}`,
          node.source,
        ))
        continue
      }

      nodes[node.id] = {
        id: node.id,
        kind: node.kind,
        data: node.data ? copyNodeData(node.data) : undefined,
        when: compileCondition(
          node.when,
          `${chapterInput.id}#${node.id}`,
          node.whenSource ?? node.source,
        ),
        actions: node.actions ? cloneJsonData(node.actions) : undefined,
      }
      inputs.set(node.id, node)
      order.push(node.id)
    }

    if (chapterInput.reading !== undefined) {
      usesReading = true
      validateChapterReadingConfig(chapterInput.reading, diagnostics, chapterInput.source)
    }

    chapters[chapterInput.id] = {
      id: chapterInput.id,
      title: chapterInput.title,
      entry: chapterInput.entry,
      nodes,
      order,
      ...(chapterInput.reading ? { reading: cloneJsonData(chapterInput.reading) } : {}),
    }
    chapterInputs.set(chapterInput.id, chapterInput)
    nodeInputs.set(chapterInput.id, inputs)
  }

  const hasAddress = (chapterId: string, nodeId: string) => (
    Object.hasOwn(chapters, chapterId) && Object.hasOwn(chapters[chapterId].nodes, nodeId)
  )

  const resolveTarget = (
    target: RuntimeTargetInput,
    currentChapterId: string,
    context: string,
    source?: CompileSourceLocation,
  ): RuntimeAddress | undefined => {
    let reference: { chapterId: string, nodeId?: string }
    if (typeof target === 'string') {
      if (input.staticAnalysis && isDynamicRuntimeTarget(target)) {
        dynamicTarget = true
        diagnostics.push({
          code: 'ADV_STATIC_DYNAMIC_TARGET',
          severity: 'warning',
          certainty: 'uncertain',
          message: `Target "${target}" depends on runtime interpolation and cannot be resolved statically.`,
          suggestion: 'Use a literal chapter-id#node-id for RuntimeProgram, or verify the host that resolves this dynamic target.',
          source,
        })
        return undefined
      }
      const parsed = parseRuntimeTarget(target, currentChapterId)
      if (!parsed.ok) {
        diagnostics.push(error('ADV_RUNTIME_INVALID_TARGET', parsed.message, source))
        return undefined
      }
      reference = parsed.target
    }
    else {
      if (!isRuntimeIdentifier(target.chapterId) || !isRuntimeIdentifier(target.nodeId)) {
        diagnostics.push(error(
          'ADV_RUNTIME_INVALID_TARGET',
          `Invalid runtime address from ${context}: ${target.chapterId}#${target.nodeId}`,
          source,
        ))
        return undefined
      }
      reference = target
    }

    const chapter = chapters[reference.chapterId]
    const nodeId = reference.nodeId ?? chapter?.entry
    if (!chapter || !nodeId || !hasAddress(reference.chapterId, nodeId)) {
      const display = reference.nodeId
        ? `${reference.chapterId}#${reference.nodeId}`
        : reference.chapterId
      diagnostics.push(error(
        'ADV_RUNTIME_UNKNOWN_TARGET',
        `Unknown target from ${context}: ${display}`,
        source,
      ))
      return undefined
    }

    return { chapterId: reference.chapterId, nodeId }
  }

  if (!hasAddress(input.entry.chapterId, input.entry.nodeId)) {
    diagnostics.push(error(
      'ADV_RUNTIME_UNKNOWN_ENTRY',
      `Unknown program entry: ${input.entry.chapterId}#${input.entry.nodeId}`,
      input.source,
    ))
  }

  for (const chapterId of chapterInputs.keys()) {
    const chapter = chapters[chapterId]
    if (!Object.hasOwn(chapter.nodes, chapter.entry)) {
      diagnostics.push(error(
        'ADV_RUNTIME_UNKNOWN_CHAPTER_ENTRY',
        `Unknown entry for ${chapter.id}: ${chapter.entry}`,
        chapterInputs.get(chapterId)?.source,
      ))
    }

    for (const [nodeId, nodeInput] of nodeInputs.get(chapterId) ?? []) {
      const node = chapter.nodes[nodeId]
      // Locations contain only scalar fields. Snapshot them now, while
      // visiting each node, before control returns to the editor.
      if (nodeInput.source)
        sourceMap[`${chapterId}#${nodeId}`] = { ...nodeInput.source }
      if (nodeInput.next) {
        node.next = resolveTarget(
          nodeInput.next,
          chapterId,
          `${chapterId}#${nodeId}`,
          nodeInput.source,
        )
      }

      const choiceInputs = nodeInput.choices ?? choicesFromData(nodeInput.data)
      if (choiceInputs) {
        const choiceIds = new Set<string>()
        const options: RuntimeChoice[] = choiceInputs.map((choice) => {
          if (!choice.id || !choice.label) {
            diagnostics.push(error(
              'ADV_RUNTIME_INVALID_CHOICE',
              `Choice in ${chapterId}#${nodeId} requires non-empty id and label`,
              choice.source ?? nodeInput.source,
            ))
          }
          if (choice.id && !isRuntimeIdentifier(choice.id)) {
            diagnostics.push(error(
              'ADV_RUNTIME_INVALID_CHOICE_ID',
              `Invalid choice id in ${chapterId}#${nodeId}: ${choice.id}`,
              choice.source ?? nodeInput.source,
            ))
          }
          if (choiceIds.has(choice.id)) {
            diagnostics.push(error(
              'ADV_RUNTIME_DUPLICATE_CHOICE_ID',
              `Duplicate choice id in ${chapterId}#${nodeId}: ${choice.id}`,
              choice.source ?? nodeInput.source,
            ))
          }
          else {
            choiceIds.add(choice.id)
          }
          const resolved = choice.target
            ? resolveTarget(
                choice.target,
                chapterId,
                `${chapterId}#${nodeId} choice ${choice.id}`,
                choice.source ?? nodeInput.source,
              )
            : undefined
          return {
            id: choice.id,
            label: choice.label,
            ...(resolved ? { target: resolved } : {}),
            ...(choice.when
              ? { when: compileCondition(
                  choice.when,
                  `${chapterId}#${nodeId} choice ${choice.id}`,
                  choice.source ?? nodeInput.source,
                ) }
              : {}),
            ...(choice.actions ? { actions: cloneJsonData(choice.actions) } : {}),
          }
        })
        const data = node.data ?? {}
        data.options = options as unknown as JsonValue
        node.data = data
      }
    }
  }

  if (input.staticAnalysis) {
    const readable = new Set(['dialog', 'text', 'narration'])
    for (const chapter of Object.values(chapters)) {
      let inNvl = chapter.reading?.mode === 'nvl'
      let count = 0
      for (const nodeId of chapter.order) {
        const node = chapter.nodes[nodeId]
        if (!node)
          continue
        if (node.kind === 'effects' && Array.isArray(node.data?.operations)) {
          for (const op of node.data.operations) {
            if (op && typeof op === 'object' && !Array.isArray(op) && op.type === 'reading') {
              const resolved = resolveReadingAction(op)
              if (resolved.ok) {
                if (resolved.action === 'exit') {
                  inNvl = false
                  count = 0
                }
                else if (resolved.action === 'enter') {
                  inNvl = true
                  if (op.keep !== true)
                    count = 0
                }
                else if (resolved.action === 'clear' || resolved.action === 'page-break') {
                  count = 0
                }
              }
            }
          }
        }
        if (inNvl && node.kind === 'choices') {
          count = 0
        }
        else if (inNvl && readable.has(node.kind)) {
          count++
          if (count === 33) {
            diagnostics.push({
              code: 'ADV_RUNTIME_READING_PAGE_OVERFLOW',
              severity: 'warning',
              message: `NVL page in chapter "${chapter.id}" exceeds 32 consecutive readable nodes without a clear or page-break.`,
              source: nodeInputs.get(chapter.id)?.get(nodeId)?.source,
            })
          }
        }
      }
    }
  }

  if (dynamicTarget || diagnostics.some(item => item.severity === 'error'))
    return { diagnostics }

  const withoutHash: Omit<RuntimeProgram, 'hash'> = {
    schemaVersion: usesReading ? RUNTIME_SCHEMA_VERSION_READING : RUNTIME_SCHEMA_VERSION,
    id: input.id,
    entry: cloneJsonData(input.entry),
    chapters,
    requiredPlugins: cloneJsonData(input.requiredPlugins ?? {}),
  }
  const hash = await hashProgram(withoutHash)

  return {
    program: { ...withoutHash, hash },
    diagnostics,
    sourceMap,
  }
}
