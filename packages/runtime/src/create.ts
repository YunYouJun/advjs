import type { AdvRuntimePlugin } from './registry'
import type { RuntimeCommand } from './transition'
import type {
  JsonObject,
  JsonValue,
  RuntimeAddress,
  RuntimeEffect,
  RuntimeNode,
  RuntimeProgram,
  RuntimeSnapshot,
  RuntimeState,
  RuntimeTimelineEntry,
  RuntimeTraceEntry,
  RuntimeTraceInput,
  RuntimeUpdate,
} from './types'
import { isRuntimeIdentifier, parseRuntimeTarget } from './address'
import { cloneJsonData } from './json'
import { createRuntimeRegistry } from './registry'
import { validateRuntimeSnapshot } from './snapshot'
import { cloneRuntimeState, createInitialRuntimeState, getRuntimeNode } from './state'
import { createTimeline } from './timeline'
import { diffRuntimeVariables } from './trace'
import { projectRuntimeNode, transitionRuntime } from './transition'
import { RUNTIME_SCHEMA_VERSION, RUNTIME_SCHEMA_VERSION_READING } from './types'

export interface AdvRuntimeOptions {
  program: RuntimeProgram
  initialVariables?: JsonObject
  /** Keep the whole active route by default. Set 0 to disable history. */
  maxCheckpoints?: number
  /** Defaults to 200 entries. Set 0 to disable trace, a positive integer to bound stored entries, or null / Infinity for unbounded tracing. */
  maxTraceEntries?: number | null
  now?: () => number
  plugins?: readonly AdvRuntimePlugin[]
}

export type RuntimeSubscriber = (
  state: Readonly<RuntimeState>,
  effects: readonly RuntimeEffect[],
) => void

export type RuntimeTraceSubscriber = (entry: Readonly<RuntimeTraceEntry>) => void

export interface AdvRuntime {
  readonly state: Readonly<RuntimeState>
  readonly current: RuntimeNode | undefined
  start: () => Promise<RuntimeUpdate>
  next: () => Promise<RuntimeUpdate>
  choose: (choiceId: string) => Promise<RuntimeUpdate>
  go: (target: RuntimeAddress | string) => Promise<RuntimeUpdate>
  /** Past stops in chronological order. Does not expose saved states or redo. */
  timeline: () => RuntimeTimelineEntry[]
  /** Restore a past occurrence atomically without executing intervening nodes. */
  rewind: (checkpointId: string) => RuntimeUpdate
  back: () => RuntimeUpdate
  forward: () => RuntimeUpdate
  snapshot: () => RuntimeSnapshot
  restore: (snapshot: RuntimeSnapshot) => RuntimeUpdate
  completeActivity: (result: JsonValue) => Promise<RuntimeUpdate>
  subscribe: (subscriber: RuntimeSubscriber) => () => void
  trace: () => RuntimeTraceEntry[]
  subscribeTrace: (subscriber: RuntimeTraceSubscriber) => () => void
}

function runtimeApiError(code: string, message: string): Error {
  return new Error(`${code}: ${message}`)
}

export function createAdvRuntime(options: AdvRuntimeOptions): AdvRuntime {
  const program = cloneJsonData(options.program)
  if (program.schemaVersion !== RUNTIME_SCHEMA_VERSION && program.schemaVersion !== RUNTIME_SCHEMA_VERSION_READING)
    throw runtimeApiError('ADV_RUNTIME_UNSUPPORTED_PROGRAM', `RuntimeProgram schema ${String(program.schemaVersion)} requires explicit migration to ${RUNTIME_SCHEMA_VERSION} or ${RUNTIME_SCHEMA_VERSION_READING}`)
  const maxCheckpoints = options.maxCheckpoints
  const maxTraceEntries = options.maxTraceEntries === undefined ? 200 : options.maxTraceEntries
  const now = options.now ?? Date.now
  const hasPlugins = !!options.plugins?.length
  const registry = createRuntimeRegistry(options.plugins, program.requiredPlugins)
  if (maxCheckpoints !== undefined && (!Number.isInteger(maxCheckpoints) || maxCheckpoints < 0))
    throw new TypeError('maxCheckpoints must be a non-negative integer')
  const isUnboundedTrace = maxTraceEntries === null || maxTraceEntries === Number.POSITIVE_INFINITY
  if (!isUnboundedTrace && (!Number.isInteger(maxTraceEntries) || maxTraceEntries < 0))
    throw new TypeError('maxTraceEntries must be a non-negative integer, null, or Infinity')

  let state = createInitialRuntimeState(program, options.initialVariables)
  const timeline = createTimeline(state, maxCheckpoints, now, registry.activitySupportsRollback)
  let traceSequence = 0
  const traceEntries: RuntimeTraceEntry[] = []
  const subscribers = new Set<RuntimeSubscriber>()
  const traceSubscribers = new Set<RuntimeTraceSubscriber>()

  const commandMetadata = (
    command: RuntimeCommand,
    previous: Readonly<RuntimeState>,
  ): { command: RuntimeTraceEntry['command'], input?: RuntimeTraceInput } => {
    if (command.type === 'choose')
      return { command: 'choose', input: { choiceId: command.choiceId } }
    if (command.type === 'go')
      return { command: 'go', input: { target: structuredClone(command.target) } }
    if (command.type === 'complete-activity') {
      return {
        command: 'complete-activity',
        ...(previous.pendingActivity
          ? {
              input: {
                activityId: previous.pendingActivity.id,
                activityType: previous.pendingActivity.type,
                activityResult: structuredClone(command.result),
              },
            }
          : {}),
      }
    }
    return { command: command.type }
  }

  const recordTrace = (
    metadata: { command: RuntimeTraceEntry['command'], input?: RuntimeTraceInput },
    previous: Readonly<RuntimeState>,
    update: RuntimeUpdate,
  ): void => {
    if (maxTraceEntries === 0)
      return
    const entry: RuntimeTraceEntry = {
      sequence: ++traceSequence,
      ...metadata,
      from: structuredClone(previous.cursor),
      to: structuredClone(update.state.cursor),
      status: update.state.status,
      effects: structuredClone(update.effects),
      variableChanges: diffRuntimeVariables(previous.variables, update.state.variables),
    }
    traceEntries.push(entry)
    if (!isUnboundedTrace && maxTraceEntries !== null && traceEntries.length > maxTraceEntries)
      traceEntries.splice(0, traceEntries.length - maxTraceEntries)
    for (const subscriber of traceSubscribers)
      subscriber(structuredClone(entry))
  }

  const publish = (update: RuntimeUpdate): RuntimeUpdate => {
    const published = { state: cloneRuntimeState(update.state), effects: structuredClone(update.effects) }
    for (const subscriber of subscribers) {
      subscriber(
        cloneRuntimeState(published.state),
        structuredClone(published.effects),
      )
    }
    return published
  }

  const shouldCheckpoint = (command: RuntimeCommand): boolean => {
    if (state.status === 'idle' || state.status === 'ended' || state.status === 'error')
      return false
    if (command.type === 'choose' || command.type === 'go' || command.type === 'complete-activity')
      return true
    if (command.type !== 'next')
      return false
    const current = getRuntimeNode(program, state.cursor)
    return Boolean(current && current.kind !== 'anchor' && current.kind !== 'effects' && current.kind !== 'end')
  }

  const dispatch = async (command: RuntimeCommand): Promise<RuntimeUpdate> => {
    // The built-in transition always works on a new state. Plugins may retain
    // a reference to a past state, so continue taking a defensive copy there.
    const previous = hasPlugins ? cloneRuntimeState(state) : state
    const routes: string[] = []
    const update = transitionRuntime(program, state, command, registry, routes)
    timeline.record(previous, update.state, routes, shouldCheckpoint(command))
    state = update.state
    recordTrace(commandMetadata(command, previous), previous, update)
    return publish(update)
  }

  const assertActivityRollbackSupported = (activityState: Readonly<RuntimeState>): void => {
    const pending = activityState.pendingActivity
    if (pending && !registry.activitySupportsRollback(pending.type)) {
      throw runtimeApiError(
        'ADV_RUNTIME_ACTIVITY_ROLLBACK_UNSUPPORTED',
        `Activity cannot be restored across history navigation: ${pending.type}`,
      )
    }
  }

  const historyEffects = (
    type: 'runtime.back' | 'runtime.forward' | 'runtime.restore',
    restoredState: Readonly<RuntimeState>,
  ): RuntimeEffect[] => {
    const effects: RuntimeEffect[] = [{ type }, { type: 'audio.state', payload: { state: structuredClone(restoredState.stage.audio) as unknown as JsonValue } }]
    if (restoredState.pendingActivity) {
      effects.push({
        type: 'activity.request',
        payload: {
          ...structuredClone(restoredState.pendingActivity),
          resume: true,
        } as unknown as JsonValue,
      })
    }
    return effects
  }

  const navigate = (command: 'back' | 'forward', checkpointId?: string): RuntimeUpdate => {
    const previous = state
    state = timeline.move(command, checkpointId)
    const update = {
      state,
      effects: historyEffects(command === 'back' ? 'runtime.back' : 'runtime.forward', state),
    }
    recordTrace({ command, ...(checkpointId ? { input: { checkpointId } } : {}) }, previous, update)
    return publish(update)
  }

  const resolveTarget = (target: RuntimeAddress | string): RuntimeAddress => {
    let chapterId: string
    let nodeId: string | undefined
    if (typeof target === 'string') {
      const parsed = parseRuntimeTarget(target, state.cursor.chapterId)
      if (!parsed.ok)
        throw runtimeApiError('ADV_RUNTIME_INVALID_TARGET', parsed.message)
      chapterId = parsed.target.chapterId
      nodeId = parsed.target.nodeId
    }
    else {
      chapterId = target.chapterId
      nodeId = target.nodeId
      if (!isRuntimeIdentifier(chapterId) || !isRuntimeIdentifier(nodeId)) {
        throw runtimeApiError(
          'ADV_RUNTIME_INVALID_TARGET',
          `Invalid runtime address: ${chapterId}#${nodeId}`,
        )
      }
    }

    const chapter = program.chapters[chapterId]
    nodeId ??= chapter?.entry
    if (!chapter || !nodeId || !chapter.nodes[nodeId]) {
      throw runtimeApiError(
        'ADV_RUNTIME_UNKNOWN_TARGET',
        `Unknown runtime target: ${chapterId}${nodeId ? `#${nodeId}` : ''}`,
      )
    }
    return { chapterId, nodeId }
  }

  return {
    get state() {
      return cloneRuntimeState(state)
    },
    get current() {
      const node = getRuntimeNode(program, state.cursor)
      return projectRuntimeNode(node, state)
    },
    start: () => dispatch({ type: 'start' }),
    next: async () => timeline.hasFuture()
      ? navigate('forward')
      : dispatch({ type: 'next' }),
    choose: choiceId => dispatch({ type: 'choose', choiceId }),
    completeActivity: result => dispatch({ type: 'complete-activity', result: structuredClone(result) }),
    go: async target => dispatch({ type: 'go', target: resolveTarget(target) }),
    timeline: timeline.entries,
    rewind: id => navigate('back', id),
    back: () => navigate('back'),
    forward: () => navigate('forward'),
    snapshot: () => timeline.snapshot(program, state),
    restore(snapshot) {
      const previous = cloneRuntimeState(state)
      const restored = validateRuntimeSnapshot(snapshot, program)
      assertActivityRollbackSupported(restored.state)
      timeline.restore(restored)
      state = restored.state
      const effects = historyEffects('runtime.restore', state)
      const update = {
        state,
        effects,
      }
      recordTrace({ command: 'restore' }, previous, update)
      return publish(update)
    },
    subscribe(subscriber) {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
    trace: () => structuredClone(traceEntries),
    subscribeTrace(subscriber) {
      traceSubscribers.add(subscriber)
      return () => traceSubscribers.delete(subscriber)
    },
  }
}
