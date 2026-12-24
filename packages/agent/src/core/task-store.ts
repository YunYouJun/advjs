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

const BILLING_STATUS_RANK: Readonly<Record<AgentTaskSnapshot['billingStatus'], number>> = {
  none: 0,
  reserved: 1,
  reconcile_required: 2,
  released: 3,
  settled: 3,
}

interface TaskExpectation {
  projectId?: string
  capability?: AgentTaskSnapshot['capability']
}

function initialState(taskId: string): AgentTaskState {
  return {
    taskId,
    streamText: '',
    connecting: false,
    recovering: false,
  }
}

export class AgentTaskStore {
  readonly #expectations = new Map<string, TaskExpectation>()
  readonly #listeners = new Map<string, Set<AgentTaskStateListener>>()
  readonly #runtime: AgentRuntime
  readonly #states = new Map<string, AgentTaskState>()
  readonly #subscriptions = new Map<string, number>()

  constructor(runtime: AgentRuntime) {
    this.#runtime = runtime
  }

  async start<TInput>(request: AgentRequest<TInput>): Promise<string> {
    const run = await this.#runtime.start(request)
    this.#expectations.set(run.taskId, {
      projectId: request.project.id !== 'project_unavailable' ? request.project.id : undefined,
      capability: request.capability,
    })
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
  async inspect(taskId: string): Promise<AgentTaskSnapshot> {
    const snapshot = await this.#runtime.getTask(taskId)
    this.#assertSnapshotIdentity(taskId, snapshot)
    return snapshot
  }

  async recover(taskId: string): Promise<AgentTaskSnapshot> {
    return (await this.#recoverWithStatus(taskId)).snapshot
  }

  async #recoverWithStatus(taskId: string): Promise<{ snapshot: AgentTaskSnapshot, applied: boolean }> {
    const state = this.#state(taskId)
    state.recovering = true
    this.#notify(state)
    try {
      const snapshot = await this.#runtime.getTask(taskId)
      this.#assertSnapshotIdentity(taskId, snapshot)
      const applied = this.#replaceSnapshot(state, snapshot)
      return { snapshot, applied }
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
      if (!this.#isSnapshotAllowed(state.taskId, event.task))
        return
      this.#replaceSnapshot(state, event.task, envelope.cursor)
      return
    }
    if (event.type !== 'heartbeat' && event.taskId !== state.taskId)
      return
    if (event.type === 'text.delta') {
      const applied = applyAgentTextDelta(state.streamText, event.delta, event.offset)
      if (!applied.ok) {
        const priorRevision = state.snapshot?.streamRevision
        const priorLength = state.streamText.length
        const { snapshot, applied: recovered } = await this.#recoverWithStatus(state.taskId)
        if (this.#subscriptions.get(state.taskId) !== subscription)
          return
        const isTerminal = !ACTIVE_STATUSES.has(snapshot.status)
        const coversGap = recovered && (
          isTerminal
          || (
            snapshot.streamText.length >= event.offset
            && (
              priorRevision === undefined
              || snapshot.streamRevision > priorRevision
              || snapshot.streamText.length > priorLength
            )
          )
        )
        if (coversGap) {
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

  #isSnapshotAllowed(taskId: string, snapshot: AgentTaskSnapshot): boolean {
    if (snapshot.taskId !== taskId)
      return false
    const expected = this.#expectations.get(taskId)
    if (!expected)
      return true
    if (expected.capability && snapshot.capability !== expected.capability)
      return false
    if (expected.projectId && snapshot.projectId !== 'project_unavailable' && snapshot.projectId !== expected.projectId)
      return false
    return true
  }

  #assertSnapshotIdentity(taskId: string, snapshot: AgentTaskSnapshot): void {
    if (snapshot.taskId !== taskId)
      throw new TypeError(`Task snapshot id mismatch: expected "${taskId}", received "${snapshot.taskId}".`)
    const expected = this.#expectations.get(taskId)
    if (expected?.capability && snapshot.capability !== expected.capability)
      throw new TypeError(`Task snapshot capability mismatch: expected "${expected.capability}", received "${snapshot.capability}".`)
    if (expected?.projectId && snapshot.projectId !== 'project_unavailable' && snapshot.projectId !== expected.projectId)
      throw new TypeError(`Task snapshot project mismatch: expected "${expected.projectId}", received "${snapshot.projectId}".`)
  }

  #recordExpectation(taskId: string, snapshot: AgentTaskSnapshot): void {
    const existing = this.#expectations.get(taskId)
    const nextProjectId = existing?.projectId
      ?? (snapshot.projectId !== 'project_unavailable' ? snapshot.projectId : undefined)
    this.#expectations.set(taskId, {
      capability: existing?.capability ?? snapshot.capability,
      ...(nextProjectId ? { projectId: nextProjectId } : {}),
    })
  }

  #replaceSnapshot(state: AgentTaskState, snapshot: AgentTaskSnapshot, nextCursor?: string): boolean {
    if (!this.#isSnapshotAllowed(state.taskId, snapshot))
      return false
    const previous = state.snapshot
    const isTerminalTransition = Boolean(
      previous
      && ACTIVE_STATUSES.has(previous.status)
      && !ACTIVE_STATUSES.has(snapshot.status),
    )
    if (previous) {
      if (snapshot.streamRevision < previous.streamRevision && !isTerminalTransition)
        return false
      if (snapshot.streamRevision === previous.streamRevision) {
        if (!ACTIVE_STATUSES.has(previous.status) && ACTIVE_STATUSES.has(snapshot.status))
          return false
        if (
          !ACTIVE_STATUSES.has(previous.status)
          && !ACTIVE_STATUSES.has(snapshot.status)
          && BILLING_STATUS_RANK[snapshot.billingStatus] < BILLING_STATUS_RANK[previous.billingStatus]
        ) {
          return false
        }
      }
    }
    this.#recordExpectation(state.taskId, snapshot)
    const preserveStreamText = Boolean(
      previous
      && snapshot.streamRevision <= previous.streamRevision
      && (ACTIVE_STATUSES.has(snapshot.status) || snapshot.streamRevision < previous.streamRevision)
      && snapshot.streamText.length < state.streamText.length,
    )
    state.snapshot = isTerminalTransition && snapshot.streamRevision < (previous?.streamRevision ?? 0)
      ? { ...snapshot, streamRevision: previous!.streamRevision }
      : snapshot
    if (!preserveStreamText)
      state.streamText = snapshot.streamText
    state.proposal = snapshot.proposal
    state.usage = snapshot.usage
    state.error = snapshot.error
    if (nextCursor !== undefined)
      state.cursor = nextCursor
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
