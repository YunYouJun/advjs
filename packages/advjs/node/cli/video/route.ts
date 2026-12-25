import type { JsonValue, RuntimeAddress, RuntimeProgram, RuntimeState, RuntimeTraceEntry } from '@advjs/types'
import type { Page } from '@playwright/test'
import { setTimeout as sleep } from 'node:timers/promises'
import { consola } from 'consola'

export interface RouteAction {
  selector: string
  fill?: string
}

export type RouteStep = { chapter?: string } & (
  | { choice: string }
  | { activity: string, actions: RouteAction[] }
  | { activity: string, result: JsonValue }
)

export interface PlaybackTimelineStop {
  elapsedMs: number
  chapter: string
  node: string
  status: string
  kind?: string
  speaker?: string
  text?: string
}

export interface ExecutionRecord {
  schemaVersion: 1
  recordedAt: string
  durationMs?: number
  program?: Pick<RuntimeProgram, 'id' | 'hash'>
  chapters: string[]
  steps: number
  status: string
  endCursor: RuntimeAddress
  replayRoute: RouteStep[]
  timeline: PlaybackTimelineStop[]
  trace: RuntimeTraceEntry[]
  variables?: RuntimeState['variables']
  visited?: string[]
  choices?: RuntimeState['choices']
}

export interface PlayRouteOptions {
  collectRecord?: boolean
  startedAt?: number
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return true
  if (typeof value === 'number')
    return Number.isFinite(value)
  if (Array.isArray(value))
    return value.every(isJsonValue)
  if (typeof value === 'object')
    return Object.values(value as Record<string, unknown>).every(isJsonValue)
  return false
}

function validAction(action: RouteAction) {
  return nonempty(action?.selector) && (action.fill === undefined || typeof action.fill === 'string')
    && Object.keys(action).every(key => ['selector', 'fill'].includes(key))
}

function validStep(step: RouteStep) {
  if (!step || typeof step !== 'object' || (step.chapter !== undefined && !nonempty(step.chapter)))
    return false
  if ('choice' in step)
    return nonempty(step.choice) && Object.keys(step).every(key => ['chapter', 'choice'].includes(key))
  if (!('activity' in step) || !nonempty(step.activity))
    return false
  const hasActions = 'actions' in step
  const hasResult = 'result' in step
  if (hasActions === hasResult)
    return false
  if (hasResult)
    return Object.keys(step).every(key => ['chapter', 'activity', 'result'].includes(key)) && isJsonValue(step.result)
  return Object.keys(step).every(key => ['chapter', 'activity', 'actions'].includes(key))
    && Array.isArray(step.actions) && step.actions.length > 0 && step.actions.every(validAction)
}

export function parseRoute(input: unknown): RouteStep[] {
  if (!Array.isArray(input))
    throw new TypeError('Expected a JSON array of route steps')
  const invalid = input.findIndex(step => !validStep(step))
  if (invalid !== -1)
    throw new TypeError(`Invalid route step ${invalid + 1}`)
  return input
}

export function matchStep(step: RouteStep | undefined, chapter: string, choices: string[], activity?: string) {
  if (!step || (step.chapter && step.chapter !== chapter)
    || ('choice' in step ? !choices.includes(step.choice) : step.activity !== activity)) {
    throw new Error(`Route mismatch at ${chapter}, expected ${activity || choices.join(' | ')}`)
  }
  return step
}

function cursorKey(address: RuntimeAddress | undefined): string {
  return address ? `${address.chapterId}/${address.nodeId}` : ''
}

interface TraceHistorySlot {
  checkpointId?: string
  fromKey: string
  step?: RouteStep
}

/**
 * Reconstruct the active, deterministic, selector-free replay route from a
 * contiguous runtime trace starting at sequence 1.
 * Rewound branches are discarded by checkpoint instance identity (or single-step
 * history fallback when entries lack checkpointId). Traces with gaps, `restore`,
 * or mid-route `go` jumps are rejected explicitly because linear `choose` /
 * `complete-activity` playback cannot reproduce them.
 */
export function extractReplayRoute(trace: readonly RuntimeTraceEntry[]): RouteStep[] {
  if (trace.length === 0)
    return []
  if (trace[0].sequence !== 1)
    throw new Error('Incomplete runtime trace: missing initial entries (expected sequence 1)')

  const active: TraceHistorySlot[] = []
  const redo: TraceHistorySlot[] = []
  let expectedSequence = 1
  let sawStart = false

  for (const entry of trace) {
    if (entry.sequence !== expectedSequence)
      throw new Error(`Incomplete runtime trace: expected sequence ${expectedSequence}, got ${entry.sequence}`)
    expectedSequence++

    if (entry.command === 'restore')
      throw new Error('Cannot extract linear replay route from a trace containing restore')
    if (entry.command === 'go' && sawStart)
      throw new Error('Cannot extract linear replay route from a trace containing mid-route go')
    if (entry.command === 'start' || (entry.command === 'go' && !sawStart))
      sawStart = true

    if (entry.command === 'back') {
      const checkpointId = entry.input?.checkpointId
      if (checkpointId) {
        const index = active.findLastIndex(slot => slot.checkpointId === checkpointId)
        if (index === -1)
          throw new Error(`Cannot rewind replay route to unknown checkpoint: ${checkpointId}`)
        const moved = active.splice(index)
        redo.push(...moved.reverse())
      }
      else {
        const targetKey = cursorKey(entry.to)
        if (active.length === 0)
          continue
        // Single-step back: pop at least one frame, then continue if needed to reach target cursor.
        let popped = active.pop()
        if (popped)
          redo.push(popped)
        while (popped && popped.fromKey !== targetKey && active.length > 0) {
          popped = active.pop()
          if (popped)
            redo.push(popped)
        }
      }
      continue
    }

    if (entry.command === 'forward') {
      const targetKey = cursorKey(entry.to)
      const checkpointId = entry.input?.checkpointId
      if (checkpointId) {
        const index = redo.findLastIndex(slot => slot.checkpointId === checkpointId)
        if (index === -1)
          throw new Error(`Cannot advance replay route to unknown checkpoint: ${checkpointId}`)
        while (redo.length > index)
          active.push(redo.pop()!)
      }
      else if (redo.length > 0) {
        // Restore exactly one step forward (or until next slot starts at entry.to).
        const nextSlot = redo.pop()!
        active.push(nextSlot)
        while (redo.length > 0 && cursorKey(entry.to) !== targetKey)
          active.push(redo.pop()!)
      }
      continue
    }

    // Any new non-navigation command discards the abandoned future branch.
    redo.length = 0

    let step: RouteStep | undefined
    if (entry.command === 'choose' && nonempty(entry.input?.choiceId)) {
      step = { chapter: entry.from.chapterId, choice: entry.input.choiceId }
    }
    else if (
      entry.command === 'complete-activity'
      && nonempty(entry.input?.activityType)
      && 'activityResult' in entry.input
      && entry.input.activityResult !== undefined
    ) {
      step = {
        chapter: entry.from.chapterId,
        activity: entry.input.activityType,
        result: structuredClone(entry.input.activityResult),
      }
    }

    active.push({
      ...(entry.input?.checkpointId ? { checkpointId: entry.input.checkpointId } : {}),
      fromKey: cursorKey(entry.from),
      ...(step ? { step } : {}),
    })
  }

  return active.flatMap(slot => (slot.step ? [slot.step] : []))
}

// Keep the player adapter here. Auto owns paging, printing and voice completion.
export async function playRoute(
  page: Page,
  steps: RouteStep[],
  delay: number,
  signal: AbortSignal,
  until?: string,
  options: PlayRouteOptions = {},
) {
  const collectRecord = options.collectRecord === true
  const wait = (ms: number) => sleep(ms, undefined, { signal })
  const chapters: string[] = []
  const timeline: PlaybackTimelineStop[] = []
  const startedAt = options.startedAt ?? Date.now()
  let index = 0
  let previous = ''
  let changed = startedAt
  let visitedCount = 0
  await page.waitForFunction(() => {
    const state = (window as any).$adv?.store?.state
    return state?.cursor?.nodeId && state.status !== 'idle'
  })

  // Track a lightweight live sequence counter without deep-cloning trace arrays during polling.
  await page.evaluate((shouldCollect: boolean) => {
    const host = window as any
    const runtime = host.$adv?.runtime
    host.__advExportSeq = 0
    host.__advExportTraceCleanup?.()
    delete host.__advExportTraceCleanup
    delete host.__advExportTrace
    if (!runtime)
      return

    const entries: RuntimeTraceEntry[] = []
    const seen = new Set<number>()
    const recordEntry = (entry: RuntimeTraceEntry) => {
      if (!entry || typeof entry.sequence !== 'number')
        return
      if (entry.sequence > host.__advExportSeq)
        host.__advExportSeq = entry.sequence
      if (!shouldCollect || seen.has(entry.sequence))
        return
      seen.add(entry.sequence)
      entries.push(structuredClone(entry))
    }

    if (shouldCollect) {
      if (typeof runtime.trace === 'function') {
        for (const existing of runtime.trace())
          recordEntry(existing)
      }
      host.__advExportTrace = entries
    }

    if (typeof runtime.subscribeTrace === 'function') {
      host.__advExportTraceCleanup = runtime.subscribeTrace((entry: RuntimeTraceEntry) => {
        if (!entry || typeof entry.sequence !== 'number')
          return
        if (entry.sequence > host.__advExportSeq)
          host.__advExportSeq = entry.sequence
        if (shouldCollect)
          recordEntry(entry)
      })
    }
  }, collectRecord)

  try {
    while (true) {
      const state = await page.evaluate(({ delay, until, fromVisited }) => {
        const host = window as any
        const adv = host.$adv
        const { store, $auto, $audio } = adv
        const { status, cursor, pendingActivity } = store.state
        const error = $audio.inspect().errors[0]
        if (error)
          throw new Error(`Audio failed for ${error.assetId}: ${error.message}`)
        if (status === 'error')
          throw new Error(`Runtime error at ${cursor.chapterId}/${cursor.nodeId}`)
        if (until === cursor.chapterId && until) {
          $auto.stop()
        }
        else if (status === 'playing' && !$auto.enabled.value) {
          $auto.delay.value = delay
          $auto.toggle()
        }
        const program = adv?.runtime?.program?.value ?? store.program
        const visited = Array.isArray(store.state.visited) ? store.state.visited as string[] : []
        const traversed: Array<{ chapter: string, node: string, kind: string, text?: string }> = []
        for (let i = fromVisited; i < visited.length; i++) {
          const addr = visited[i]
          if (typeof addr !== 'string')
            continue
          const hashIdx = addr.indexOf('#')
          if (hashIdx <= 0)
            continue
          const chId = addr.slice(0, hashIdx)
          const nId = addr.slice(hashIdx + 1)
          const visitedNode = program?.chapters?.[chId]?.nodes?.[nId]
          if (!visitedNode || (visitedNode.kind !== 'anchor' && visitedNode.kind !== 'scene'))
            continue
          const vData = (visitedNode.data ?? {}) as Record<string, unknown>
          const vText = visitedNode.kind === 'anchor'
            ? (typeof vData.text === 'string' && vData.text.trim() ? vData.text.trim() : typeof vData.title === 'string' ? vData.title.trim() : undefined)
            : [vData.place, vData.time, vData.inOrOut].filter(v => typeof v === 'string' && v.trim()).join(' · ') || undefined
          traversed.push({ chapter: chId, node: nId, kind: visitedNode.kind, ...(vText ? { text: vText } : {}) })
        }
        const currentNode = store.current
        const nodeKind = typeof currentNode?.kind === 'string' ? currentNode.kind : undefined
        const nodeData = (currentNode?.data ?? {}) as Record<string, unknown>
        const nodeSpeaker = nodeKind === 'dialog' && typeof nodeData.character === 'string' ? nodeData.character : undefined
        const nodeText = (nodeKind === 'dialog' || nodeKind === 'narration' || nodeKind === 'text' || nodeKind === 'anchor')
          ? (typeof nodeData.text === 'string' ? nodeData.text : undefined)
          : nodeKind === 'scene'
            ? [nodeData.place, nodeData.time, nodeData.inOrOut].filter(v => typeof v === 'string' && v.trim()).join(' · ') || undefined
            : undefined
        return {
          chapter: cursor.chapterId as string,
          node: cursor.nodeId as string,
          status: status as string,
          speaking: $audio.voicePlaying.value as boolean,
          choices: status === 'waiting-choice' ? store.current.data.options.map((o: { id: string }) => o.id) : [],
          activity: pendingActivity?.type as string | undefined,
          activityId: pendingActivity?.id as string | undefined,
          traceSeq: Number(host.__advExportSeq ?? 0),
          visitedLength: visited.length,
          traversed,
          kind: nodeKind,
          speaker: nodeSpeaker,
          text: nodeText,
        }
      }, { delay, until, fromVisited: visitedCount })
      visitedCount = state.visitedLength
      const { chapter, node, status } = state
      const key = [chapter, node, status].join('/')
      if (key !== previous) {
        previous = key
        changed = Date.now()
        if (collectRecord) {
          const elapsedMs = Math.max(0, changed - startedAt)
          for (const item of state.traversed) {
            if (item.chapter === chapter && item.node === node)
              continue
            timeline.push({
              elapsedMs,
              chapter: item.chapter,
              node: item.node,
              status: 'entered',
              kind: item.kind,
              ...(item.text ? { text: item.text } : {}),
            })
          }
          timeline.push({
            elapsedMs,
            chapter,
            node,
            status,
            ...(state.kind ? { kind: state.kind } : {}),
            ...(state.speaker ? { speaker: state.speaker } : {}),
            ...(state.text ? { text: state.text } : {}),
          })
        }
      }
      if (Date.now() - changed > Math.max(120000, delay * 2))
        throw new Error(`Playback stalled at ${key}`)
      if (chapters.at(-1) !== chapter) {
        chapters.push(chapter)
        consola.info(chapter)
      }
      if (!state.speaking && (status === 'ended' || (until && chapter === until))) {
        if (until && chapter !== until)
          throw new Error(`Did not reach ${until}`)
        if (index !== steps.length)
          throw new Error(`Unused route steps: ${steps.length - index}`)
        await wait(1200)
        if (!collectRecord)
          return { chapters, steps: index, status, node }

        const runtimeData = await page.evaluate(() => {
          const host = window as any
          const adv = host.$adv
          const currentState = adv?.store?.state
          const program = adv?.runtime?.program?.value ?? adv?.store?.program
          const liveTrace = Array.isArray(host.__advExportTrace) ? host.__advExportTrace as RuntimeTraceEntry[] : []
          const trace = liveTrace.length > 0
            ? liveTrace
            : (typeof adv?.runtime?.trace === 'function' ? adv.runtime.trace() : [])
          return {
            program: program && typeof program.id === 'string' && typeof program.hash === 'string'
              ? { id: program.id, hash: program.hash }
              : undefined,
            trace: Array.isArray(trace) ? trace as RuntimeTraceEntry[] : [],
            variables: currentState?.variables as RuntimeState['variables'] | undefined,
            visited: Array.isArray(currentState?.visited) ? currentState.visited as string[] : undefined,
            choices: Array.isArray(currentState?.choices) ? currentState.choices as RuntimeState['choices'] : undefined,
          }
        })
        if (runtimeData.trace.length === 0)
          throw new Error('Cannot export execution record: runtime trace is empty or disabled')
        const replayRoute = extractReplayRoute(runtimeData.trace)
        const record: ExecutionRecord = {
          schemaVersion: 1,
          recordedAt: new Date().toISOString(),
          durationMs: Math.max(1, Date.now() - startedAt),
          ...(runtimeData.program ? { program: runtimeData.program } : {}),
          chapters,
          steps: index,
          status,
          endCursor: { chapterId: chapter, nodeId: node },
          replayRoute,
          timeline,
          trace: runtimeData.trace,
          ...(runtimeData.variables !== undefined ? { variables: runtimeData.variables } : {}),
          ...(runtimeData.visited !== undefined ? { visited: runtimeData.visited } : {}),
          ...(runtimeData.choices !== undefined ? { choices: runtimeData.choices } : {}),
        }
        return { chapters, steps: index, status, node, record }
      }
      if (!state.speaking && (status === 'waiting-choice' || status === 'waiting-activity')) {
        const step = matchStep(steps[index++], chapter, state.choices, state.activity)
        await wait(Math.max(800, delay))
        if ('choice' in step) {
          consola.info(step.choice)
          await page.evaluate((payload: { id: string, expectedKey: string, expectedSeq: number }) => {
            const host = window as any
            const adv = host.$adv
            const { cursor, status } = adv.store.state
            const currentKey = [cursor.chapterId, cursor.nodeId, status].join('/')
            const currentSeq = Number(host.__advExportSeq ?? 0)
            if (currentKey !== payload.expectedKey || currentSeq !== payload.expectedSeq)
              throw new Error(`Route state changed before submission: expected ${payload.expectedKey}@${payload.expectedSeq}, got ${currentKey}@${currentSeq}`)
            return adv.runtime.choose(payload.id)
          }, { id: step.choice, expectedKey: key, expectedSeq: state.traceSeq })
        }
        else if ('result' in step) {
          consola.info(step.activity)
          await page.evaluate((payload: { result: unknown, expectedKey: string, expectedActivityId?: string, expectedSeq: number }) => {
            const host = window as any
            const adv = host.$adv
            const { cursor, status, pendingActivity } = adv.store.state
            const currentKey = [cursor.chapterId, cursor.nodeId, status].join('/')
            const currentSeq = Number(host.__advExportSeq ?? 0)
            if (currentKey !== payload.expectedKey || pendingActivity?.id !== payload.expectedActivityId || currentSeq !== payload.expectedSeq)
              throw new Error(`Route state changed before submission: expected ${payload.expectedKey}/${payload.expectedActivityId ?? ''}@${payload.expectedSeq}, got ${currentKey}/${pendingActivity?.id ?? ''}@${currentSeq}`)
            return adv.runtime.completeActivity(payload.result)
          }, { result: step.result as unknown, expectedKey: key, expectedActivityId: state.activityId, expectedSeq: state.traceSeq })
        }
        else {
          consola.info(step.activity)
          const current = await page.evaluate(() => {
            const host = window as any
            const { cursor, status, pendingActivity } = host.$adv.store.state
            return {
              key: [cursor.chapterId, cursor.nodeId, status].join('/'),
              activityId: pendingActivity?.id as string | undefined,
              traceSeq: Number(host.__advExportSeq ?? 0),
            }
          })
          if (current.key !== key || current.activityId !== state.activityId || current.traceSeq !== state.traceSeq)
            throw new Error(`Route state changed before submission: expected ${key}/${state.activityId ?? ''}@${state.traceSeq}, got ${current.key}/${current.activityId ?? ''}@${current.traceSeq}`)
          for (const action of step.actions) {
            const target = page.locator(action.selector)
            if (action.fill === undefined)
              await target.click()
            else
              await target.fill(action.fill)
            await wait(350)
          }
        }
        await page.waitForFunction((expected: { key: string, traceSeq: number }) => {
          const host = window as any
          const { cursor, status } = host.$adv.store.state
          const nextKey = [cursor.chapterId, cursor.nodeId, status].join('/')
          if (nextKey !== expected.key)
            return true
          return Number(host.__advExportSeq ?? 0) !== expected.traceSeq
        }, { key, traceSeq: state.traceSeq })
      }
      await wait(80)
    }
  }
  finally {
    try {
      await page.evaluate(() => {
        const host = window as any
        host.__advExportTraceCleanup?.()
        delete host.__advExportTraceCleanup
        delete host.__advExportTrace
        delete host.__advExportSeq
      })
    }
    catch {
      // Ignore teardown errors if the page has already closed.
    }
  }
}
