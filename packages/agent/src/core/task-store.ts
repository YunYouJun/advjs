import type {
  AgentError,
  AgentEventEnvelope,
  AgentProposal,
  AgentRequest,
  AgentRun,
  AgentRuntime,
  AgentTaskSnapshot,
  AgentUsageSummary,
} from './contracts'
import { normalizeAgentRuntimeError } from './errors'

export interface AgentTaskState {
  taskId: string
  snapshot?: AgentTaskSnapshot
  streamText: string
  proposal?: AgentProposal
  usage?: AgentUsageSummary
  error?: AgentError
  cursor?: string
  connecting: boolean
  recovering: boolean
}

export type AgentTaskStateListener = (state: Readonly<AgentTaskState>) => void

export type AgentTextDeltaApplyResult
  = | { ok: true, text: string }
    | { ok: false, expectedOffset: number }

/**
 * Applies a `text.delta` chunk using strict UTF-16 code unit offset equality
 * (`String.prototype.length`). Any gap or overlap requires authoritative snapshot recovery.
 */
export function applyAgentTextDelta(
  current: string,
  delta: string,
  offset: number,
): AgentTextDeltaApplyResult {
  if (!Number.isSafeInteger(offset) || offset !== current.length)
    return { ok: false, expectedOffset: current.length }
  return { ok: true, text: current + delta }
}

const ACTIVE_STATUSES = new Set<AgentTaskSnapshot['status']>([
  'authorizing',
  'queued',
  'running',
  'settling',
])

function initialState(taskId: string): AgentTaskState {
  return {
    taskId,
    streamText: '',
    connecting: false,
    recovering: false,
  }
}

export class AgentTaskStore {
  readonly #listeners = new Map<string, Set<AgentTaskStateListener>>()
  readonly #runtime: AgentRuntime
  readonly #states = new Map<string, AgentTaskState>()
  readonly #subscriptions = new Map<string, number>()

  constructor(runtime: AgentRuntime) {
    this.#runtime = runtime
  }

  async start<TInput>(request: AgentRequest<TInput>): Promise<string> {
    const run = await this.#runtime.start(request)
    this.#states.set(run.taskId, initialState(run.taskId))
    this.#attach(run)
    return run.taskId
  }

  async resume(taskId: string, cursor?: string): Promise<void> {
    const run = await this.#runtime.resume(taskId, cursor)
    if (!this.#states.has(taskId))
      this.#states.set(taskId, initialState(taskId))
    this.#attach(run)
  }

  /** Read-only authoritative snapshot fetch without mutating local task state. */
  inspect(taskId: string): Promise<AgentTaskSnapshot> {
    return this.#runtime.getTask(taskId)
  }

  async recover(taskId: string): Promise<AgentTaskSnapshot> {
    const state = this.#state(taskId)
    state.recovering = true
    this.#notify(state)
    try {
      const snapshot = await this.#runtime.getTask(taskId)
      this.#replaceSnapshot(state, snapshot)
      return snapshot
    }
    catch (error) {
      state.error = normalizeAgentRuntimeError(error).detail
      throw error
    }
    finally {
      state.recovering = false
      this.#notify(state)
    }
  }

  async cancel(taskId: string): Promise<void> {
    try {
      await this.#runtime.cancel(taskId)
      await this.recover(taskId)
    }
    catch (error) {
      const state = this.#state(taskId)
      state.error = normalizeAgentRuntimeError(error).detail
      this.#notify(state)
      throw error
    }
  }

  read(taskId: string): Readonly<AgentTaskState> | undefined {
    return this.#states.get(taskId)
  }

  subscribe(taskId: string, listener: AgentTaskStateListener): () => void {
    const listeners = this.#listeners.get(taskId) ?? new Set<AgentTaskStateListener>()
    listeners.add(listener)
    this.#listeners.set(taskId, listeners)
    const state = this.#states.get(taskId)
    if (state)
      listener(state)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0)
        this.#listeners.delete(taskId)
    }
  }

  #attach(run: AgentRun): void {
    const state = this.#state(run.taskId)
    const subscription = (this.#subscriptions.get(run.taskId) ?? 0) + 1
    this.#subscriptions.set(run.taskId, subscription)
    state.connecting = true
    state.error = undefined
    this.#notify(state)
    void this.#consume(run, subscription)
  }

  async #consume(run: AgentRun, subscription: number): Promise<void> {
    const state = this.#state(run.taskId)
    try {
      for await (const envelope of run.events) {
        if (this.#subscriptions.get(run.taskId) !== subscription)
          return
        await this.#apply(state, envelope, subscription)
      }
      await run.result
      if (this.#subscriptions.get(run.taskId) === subscription)
        await this.recover(run.taskId)
    }
    catch (error) {
      if (this.#subscriptions.get(run.taskId) === subscription) {
        state.error = normalizeAgentRuntimeError(error).detail
        this.#notify(state)
      }
    }
    finally {
      if (this.#subscriptions.get(run.taskId) === subscription) {
        state.connecting = false
        this.#notify(state)
      }
    }
  }

  async #apply(state: AgentTaskState, envelope: AgentEventEnvelope, subscription: number): Promise<void> {
    const event = envelope.event
    if (event.type === 'state.snapshot') {
      if (event.task.taskId !== state.taskId)
        return
      if (this.#replaceSnapshot(state, event.task))
        state.cursor = envelope.cursor
      return
    }
    if (event.type !== 'heartbeat' && event.taskId !== state.taskId)
      return
    if (event.type === 'text.delta') {
      const applied = applyAgentTextDelta(state.streamText, event.delta, event.offset)
      if (!applied.ok) {
        await this.recover(state.taskId)
        if (this.#subscriptions.get(state.taskId) === subscription) {
          state.cursor = envelope.cursor
          this.#notify(state)
        }
        return
      }
      state.streamText = applied.text
    }
    else if (event.type === 'result.text') {
      state.streamText = event.streamText
    }
    else if (event.type === 'proposal.ready') {
      state.proposal = event.proposal
    }
    else if (event.type === 'usage.settled') {
      state.usage = event.usage
    }
    else if (event.type === 'run.failed') {
      state.error = event.error
    }
    state.cursor = envelope.cursor
    this.#notify(state)
  }

  #replaceSnapshot(state: AgentTaskState, snapshot: AgentTaskSnapshot): boolean {
    const previous = state.snapshot
    const isTerminalTransition = Boolean(
      previous
      && ACTIVE_STATUSES.has(previous.status)
      && !ACTIVE_STATUSES.has(snapshot.status),
    )
    if (previous) {
      if (snapshot.streamRevision < previous.streamRevision && !isTerminalTransition)
        return false
      if (
        snapshot.streamRevision === previous.streamRevision
        && !ACTIVE_STATUSES.has(previous.status)
        && ACTIVE_STATUSES.has(snapshot.status)
      ) {
        return false
      }
    }
    const preserveStreamText = Boolean(
      previous
      && snapshot.streamRevision <= previous.streamRevision
      && (ACTIVE_STATUSES.has(snapshot.status) || snapshot.streamRevision < previous.streamRevision)
      && snapshot.streamText.length < state.streamText.length,
    )
    state.snapshot = snapshot
    if (!preserveStreamText)
      state.streamText = snapshot.streamText
    if (isTerminalTransition && snapshot.streamRevision < (previous?.streamRevision ?? 0))
      state.snapshot = { ...snapshot, streamRevision: previous!.streamRevision }
    state.proposal = snapshot.proposal
    state.usage = snapshot.usage
    state.error = snapshot.error
    this.#notify(state)
    return true
  }

  #state(taskId: string): AgentTaskState {
    const state = this.#states.get(taskId) ?? initialState(taskId)
    this.#states.set(taskId, state)
    return state
  }

  #notify(state: AgentTaskState): void {
    for (const listener of this.#listeners.get(state.taskId) ?? [])
      listener(state)
  }
}
