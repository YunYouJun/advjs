import type { AdvProjectCompileResult, JsonObject, JsonValue, RuntimeChoice } from '@advjs/types'
import type { ChatMessage } from '../chat'
import type { PreparedSegment } from './source'
import type { AcceptedSegment, CompiledStory, ExportedStoryRun, GenerateHooks, PlayerAction, SegmentRecord, SegmentResult, StoryProblem, StorySessionOptions, StoryUsage } from './types'
import { streamChat } from '../chat'
import { buildRepairMessage, buildSegmentMessages } from './prompt'
import { appendContinueChoice, appendFreeChoice, linkChoices, prepareSegment, sanitizeFreeInput, textLength } from './source'
import { validateSegment } from './validate'

/** Every generated run links branches it never wrote to this chapter of the seed. */
export const UNWRITTEN_TARGET = 'unwritten#unwritten'

export interface StorySession {
  /** The run's deterministic seed. */
  readonly seed: number
  /** The run's files: the seed plus every accepted segment, with chosen branches linked. */
  readonly files: Readonly<Record<string, string>>
  readonly segments: readonly SegmentRecord[]
  readonly usage: Readonly<StoryUsage>
  /** Compiles the seed. Call once before playing; throws if the seed is broken. */
  start: () => Promise<CompiledStory>
  /** Writes the next segment for the player's action. Network and auth errors are thrown. */
  generate: (action: PlayerAction, variables: JsonObject, hooks?: GenerateHooks) => Promise<SegmentResult>
  /** Adds a segment to the run and links the answered choice to it. */
  accept: (segment: SegmentResult, action: PlayerAction) => Promise<AcceptedSegment>
  /** Exports a credential-free snapshot of the run for persistence or sharing. */
  exportRun: () => ExportedStoryRun
  /** Restores a previously exported run and recompiles it. */
  restoreRun: (saved: ExportedStoryRun) => Promise<CompiledStory>
  /** Parallel life: truncates the run back to `segmentIndex` accepted segments and recompiles. */
  forkAt: (segmentIndex: number) => Promise<CompiledStory>
  /** Regenerates the most recent accepted segment without mutating the run until `replaceLast`. */
  rewriteLast: (hooks?: GenerateHooks) => Promise<SegmentResult>
  /** Replaces the most recent accepted segment atomically and recompiles. */
  replaceLast: (segment: SegmentResult) => Promise<AcceptedSegment>
}

function errorsOf(result: AdvProjectCompileResult) {
  return result.diagnostics.filter(diagnostic => diagnostic.severity === 'error')
}

function describe(result: AdvProjectCompileResult): string {
  return errorsOf(result).map(error => `${error.path ?? '?'}:${error.line ?? '?'} ${error.code} ${error.message}`).join('\n')
}

export function createStorySession(options: StorySessionOptions): StorySession {
  const { mode, locale, projectId, compile } = options
  const limits = mode.limits[locale]
  const stream = options.stream ?? streamChat
  let seed = options.seed ?? Date.now()
  let files: Record<string, string> = { ...options.seedFiles }
  let segments: SegmentRecord[] = []
  let usage: StoryUsage = { promptTokens: 0, completionTokens: 0, estimated: false }
  let compiled: CompiledStory | undefined

  async function build(map: Record<string, string>): Promise<CompiledStory> {
    const result = await compile({ id: projectId, files: map })
    const program = result.project.program
    if (!program || errorsOf(result).length)
      throw new Error(`Story "${projectId}" does not compile:\n${describe(result)}`)
    return { result, program }
  }

  /** Clamps numbers, trims lists, then applies host-owned values and ending determination. */
  function advanceVariables(variables: JsonObject, index: number): { variables: JsonObject, last: boolean } {
    const next: JsonObject = structuredClone(variables)
    for (const [key, rule] of Object.entries(mode.variables)) {
      const value = next[key]
      if (rule.range && typeof value === 'number')
        next[key] = Math.min(rule.range[1], Math.max(rule.range[0], value))
      if (rule.keep !== undefined && Array.isArray(value))
        next[key] = value.slice(-rule.keep) as JsonValue
    }
    if (mode.advance) {
      const decision = mode.advance({ index, variables: next, seed })
      return { variables: { ...next, ...decision.overrides }, last: Boolean(decision.last) }
    }
    return { variables: { ...next, ...mode.engine?.(index, next) }, last: false }
  }

  /** The chapter the player answered and the one before it, in full, for the prompt. */
  function recentFiles(action: PlayerAction, stateCompiled: CompiledStory, stateFiles: Record<string, string>, stateSegments: SegmentRecord[]) {
    const chapters = stateCompiled.result.project.chapters
    const at = chapters.findIndex(chapter => chapter.id === action.chapterId)
    const previous = stateSegments.at(-2)
    const paths = [
      ...(previous && previous.chapterId !== action.chapterId ? [previous.path] : []),
      ...(chapters[at]?.sources ?? []),
    ]
    return paths.filter(path => path in stateFiles).map(path => ({ path, source: stateFiles[path] }))
  }

  async function ask(messages: ChatMessage[], attempt: number, hooks?: GenerateHooks): Promise<string> {
    let text = ''
    let reported = false
    for await (const delta of stream({
      ...options.chat,
      messages,
      temperature: mode.temperature ?? 0.9,
      maxTokens: mode.maxTokens ?? 600,
      signal: hooks?.signal,
      retries: 1,
      onUsage: ({ promptTokens, completionTokens }) => {
        reported = true
        usage.promptTokens += promptTokens
        usage.completionTokens += completionTokens
      },
    })) {
      text += delta
      hooks?.onText?.(text, attempt)
    }
    if (!reported) {
      // Rough: about 1.5 CJK characters or 4 Latin characters per token.
      const perToken = locale === 'zh' ? 1.5 : 4
      usage.promptTokens += Math.ceil(messages.reduce((sum, message) => sum + textLength(message.content), 0) / perToken)
      usage.completionTokens += Math.ceil(textLength(text) / perToken)
      usage.estimated = true
    }
    return text
  }

  async function check(
    stateFiles: Record<string, string>,
    prepared: PreparedSegment,
    path: string,
    chapterId: string,
    variables: JsonObject,
    last: boolean,
  ): Promise<StoryProblem[]> {
    const result = await compile({ id: projectId, files: { ...stateFiles, [path]: prepared.source } })
    const errors = errorsOf(result)
    const elsewhere = errors.filter(error => error.path !== path)
    if (elsewhere.length)
      throw new Error(`Story "${projectId}" broke outside the new segment:\n${describe(result)}`)
    return validateSegment({
      prepared,
      chapter: result.project.program?.chapters[chapterId],
      errors,
      mode,
      limits,
      variables,
      last,
    })
  }

  function rewindFiles(targetCount: number): Record<string, string> {
    const next = { ...files }
    for (let i = segments.length - 1; i >= targetCount; i--) {
      const removed = segments[i]
      delete next[removed.path]
      if (removed.previousChapterPath && removed.previousChapterSourceBeforeLink !== undefined)
        next[removed.previousChapterPath] = removed.previousChapterSourceBeforeLink
    }
    return next
  }

  function applyLink(
    baseFiles: Record<string, string>,
    baseCompiled: CompiledStory,
    segment: SegmentResult,
    action: PlayerAction,
  ): { nextFiles: Record<string, string>, previousChapterPath: string, previousChapterSourceBeforeLink: string } {
    const project = baseCompiled.result.project
    const chapter = baseCompiled.program.chapters[action.chapterId]
    const choiceNodes = chapter
      ? chapter.order.map(id => chapter.nodes[id]).filter(node => node?.kind === 'choices')
      : []
    const requestedNodeId = (action.kind === 'choice' || action.kind === 'free') ? action.nodeId : undefined
    const block = (requestedNodeId && chapter?.nodes[requestedNodeId]?.kind === 'choices'
      ? chapter.nodes[requestedNodeId]
      : undefined)
    ?? (action.kind === 'choice'
      ? choiceNodes.find(node => ((node?.data?.options ?? []) as unknown as RuntimeChoice[]).some(option => option.id === action.choiceId))
      : undefined)
    ?? choiceNodes.at(-1)
    const optionList = (block?.data?.options ?? []) as unknown as RuntimeChoice[]
    const sourceMapLocation = block
      ? baseCompiled.result.sourceMap.nodes?.[`${action.chapterId}#${block.id}`]
      : undefined
    const file = sourceMapLocation?.path
      ?? project.chapters.find(item => item.id === action.chapterId)?.sources.at(-1)
    if (!file)
      throw new Error(`No source file found for chapter "${action.chapterId}"`)

    const previousSource = baseFiles[file]
    const target = `${segment.chapterId}#${segment.chapterId}`
    const next = { ...baseFiles }
    const preferredLine = sourceMapLocation?.line

    if (action.kind === 'choice') {
      if (!optionList.some(option => option.id === action.choiceId))
        throw new Error(`No choice "${action.choiceId}" in chapter "${action.chapterId}"`)
      next[file] = linkChoices(
        previousSource,
        optionList.map(option => option.label),
        optionList.map(option => option.target ? undefined : option.id === action.choiceId ? target : UNWRITTEN_TARGET),
        preferredLine,
      )
    }
    else if (action.kind === 'free') {
      const freeLabel = sanitizeFreeInput(action.text, limits.freeInput) || (locale === 'zh' ? '继续' : 'Continue')
      next[file] = appendFreeChoice(
        previousSource,
        optionList.map(option => option.label),
        optionList.map(option => option.target ? undefined : UNWRITTEN_TARGET),
        freeLabel,
        target,
        preferredLine,
      )
    }
    else {
      const label = mode.continueLabel?.[locale] ?? (locale === 'zh' ? '继续' : 'Continue')
      next[file] = appendContinueChoice(previousSource, label, target)
    }

    next[segment.path] = segment.source
    return { nextFiles: next, previousChapterPath: file, previousChapterSourceBeforeLink: previousSource }
  }

  async function generateAgainst(
    stateFiles: Record<string, string>,
    stateCompiled: CompiledStory,
    stateSegments: SegmentRecord[],
    action: PlayerAction,
    variables: JsonObject,
    index: number,
    hooks?: GenerateHooks,
  ): Promise<SegmentResult> {
    const chapterId = mode.chapterId(index, variables)
    const path = `adv/chapters/${chapterId}/01.adv.md`
    const { variables: starting, last } = advanceVariables(variables, index)
    const messages = buildSegmentMessages({
      mode,
      locale,
      files: stateFiles,
      characters: stateCompiled.result.project.characters,
      segments: stateSegments,
      recent: recentFiles(action, stateCompiled, stateFiles, stateSegments),
      variables: starting,
      action,
      index,
      last,
    })

    let conversation = messages
    let problems: StoryProblem[] = []
    let attempts = 0
    for (let attempt = 1; attempt <= 2; attempt++) {
      attempts = attempt
      const prepared = prepareSegment(await ask(conversation, attempt, hooks), chapterId)
      problems = await check(stateFiles, prepared, path, chapterId, starting, last)
      if (!problems.length) {
        return {
          index,
          chapterId,
          path,
          source: prepared.source,
          title: prepared.title!,
          plotSummary: prepared.plotSummary!,
          attempts,
          fallback: false,
          problems: [],
          variables: starting,
          last,
        }
      }
      if (attempt === 1) {
        hooks?.onRepair?.(problems)
        conversation = [...messages, { role: 'assistant', content: prepared.source }, { role: 'user', content: buildRepairMessage(problems) }]
      }
    }

    const fallbackSource = last && options.fallbackLast ? options.fallbackLast : options.fallback
    const fallback = prepareSegment(fallbackSource, chapterId)
    const fallbackProblems = await check(stateFiles, fallback, path, chapterId, starting, last)
    if (fallbackProblems.length)
      throw new Error(`Fallback segment of "${mode.id}" is invalid: ${fallbackProblems.map(problem => problem.message).join('; ')}`)
    return {
      index,
      chapterId,
      path,
      source: fallback.source,
      title: fallback.title!,
      plotSummary: fallback.plotSummary!,
      attempts,
      fallback: true,
      problems,
      variables: starting,
      last,
    }
  }

  return {
    get seed() {
      return seed
    },
    get files() {
      return files
    },
    get segments() {
      return segments
    },
    get usage() {
      return usage
    },

    async start() {
      compiled = await build(files)
      const unwritten = compiled.program.chapters.unwritten
      if (!unwritten?.nodes.unwritten)
        throw new Error(`Seed of "${mode.id}" needs a chapter "unwritten" with the anchor {#unwritten}`)
      return compiled
    },

    async generate(action, variables, hooks) {
      if (!compiled)
        throw new Error('Call start() before generate()')
      return generateAgainst(files, compiled, segments, action, variables, segments.length + 1, hooks)
    },

    async accept(segment, action) {
      if (!compiled)
        throw new Error('Call start() before accept()')
      const { nextFiles, previousChapterPath, previousChapterSourceBeforeLink } = applyLink(files, compiled, segment, action)
      compiled = await build(nextFiles)
      files = nextFiles
      const record: SegmentRecord = {
        ...segment,
        action,
        previousChapterPath,
        previousChapterSourceBeforeLink,
        variablesAfter: structuredClone(segment.variables),
      }
      segments.push(record)
      return {
        ...compiled,
        segment: record,
        entry: { chapterId: segment.chapterId, nodeId: segment.chapterId },
        variables: segment.variables,
      }
    },

    exportRun() {
      return {
        version: 1,
        projectId,
        modeId: mode.id,
        locale,
        seed,
        files: structuredClone(files),
        segments: structuredClone(segments),
        usage: { ...usage },
      }
    },

    async restoreRun(saved) {
      if (saved.modeId !== mode.id)
        throw new Error(`Saved run mode "${saved.modeId}" does not match "${mode.id}"`)
      const nextFiles = structuredClone(saved.files)
      compiled = await build(nextFiles)
      files = nextFiles
      segments = structuredClone(saved.segments)
      usage = { ...saved.usage }
      seed = saved.seed
      return compiled
    },

    async forkAt(segmentIndex) {
      if (!compiled)
        throw new Error('Call start() before forkAt()')
      if (segmentIndex < 0 || segmentIndex > segments.length)
        throw new RangeError(`forkAt(${segmentIndex}) is out of range (0..${segments.length})`)
      if (segmentIndex === segments.length)
        return compiled
      const nextFiles = rewindFiles(segmentIndex)
      compiled = await build(nextFiles)
      files = nextFiles
      segments = segments.slice(0, segmentIndex)
      return compiled
    },

    async rewriteLast(hooks) {
      if (!compiled)
        throw new Error('Call start() before rewriteLast()')
      const lastSegment = segments.at(-1)
      if (!lastSegment)
        throw new Error('No segment to rewrite')
      const prevCount = segments.length - 1
      const prevFiles = rewindFiles(prevCount)
      const prevCompiled = await build(prevFiles)
      const prevSegments = segments.slice(0, prevCount)
      const baseVars = structuredClone(lastSegment.variables)
      return generateAgainst(prevFiles, prevCompiled, prevSegments, lastSegment.action, baseVars, lastSegment.index, hooks)
    },

    async replaceLast(segment) {
      if (!compiled)
        throw new Error('Call start() before replaceLast()')
      const lastSegment = segments.at(-1)
      if (!lastSegment)
        throw new Error('No segment to replace')
      const prevCount = segments.length - 1
      const prevFiles = rewindFiles(prevCount)
      const prevCompiled = await build(prevFiles)
      const { nextFiles, previousChapterPath, previousChapterSourceBeforeLink } = applyLink(prevFiles, prevCompiled, segment, lastSegment.action)
      compiled = await build(nextFiles)
      files = nextFiles
      const record: SegmentRecord = {
        ...segment,
        action: lastSegment.action,
        previousChapterPath,
        previousChapterSourceBeforeLink,
        variablesAfter: structuredClone(segment.variables),
      }
      segments = [...segments.slice(0, prevCount), record]
      return {
        ...compiled,
        segment: record,
        entry: { chapterId: segment.chapterId, nodeId: segment.chapterId },
        variables: segment.variables,
      }
    },
  }
}
