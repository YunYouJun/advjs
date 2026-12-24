import type { AgentBillingStatus, AgentError, AgentRequest, AgentRuntime, AgentTaskSnapshot, AgentTaskState, AgentTaskStatus, AuthoringMode, ManagedAgentPointsAccount, ManagedAgentPointsReader } from '@advjs/agent'
import { AgentTaskStore, getAuthoringModeForCapability, normalizeAgentRuntimeError } from '@advjs/agent'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

const ACTIVE_STATUSES = new Set<AgentTaskStatus>([
  'authorizing',
  'queued',
  'running',
  'settling',
])

export interface ManagedAgentConnection {
  points: ManagedAgentPointsReader
  runtime: AgentRuntime
  /** Disabling generation blocks new task starts only; history lookup, recovery, and cancellation remain available. */
  generationEnabled?: boolean
  /** Authoritative server capability allowlist shared across listing and dispatch. */
  serverCapabilities?: readonly string[]
}

function cloneTaskState(state: Readonly<AgentTaskState>): AgentTaskState {
  return {
    ...state,
    snapshot: state.snapshot ? { ...state.snapshot } : undefined,
  }
}

/**
 * Single-task managed authoring backbone (S2): owns points admission, reconcile
 * blocking, live stream recovery, cancellation, and read-only task inspection.
 * Proposal review, verification, media, and legacy creative-team DAG state live
 * in their own domain stores.
 */
export const useManagedAgentStore = defineStore('managed-agent', () => {
  const points = ref<ManagedAgentPointsAccount>()
  const task = ref<AgentTaskState>()
  const isRefreshing = ref(false)
  const isSubmitting = ref(false)
  const isCancelling = ref(false)
  const isConfigured = ref(false)
  const isGenerationEnabled = ref(true)
  const serverCapabilities = ref<readonly string[] | undefined>(undefined)
  const pendingAcceptedTaskId = ref<string | undefined>(undefined)
  const error = ref<AgentError>()

  let runtimeStore: AgentTaskStore | undefined
  let pointsReader: ManagedAgentPointsReader | undefined
  let unsubscribeTask: (() => void) | undefined
  let lastTerminalStatus: AgentTaskStatus | undefined
  let refreshPromise: Promise<void> | undefined
  let generation = 0

  const activeTaskId = computed(() => points.value?.activeTask ?? task.value?.taskId)
  const status = computed<AgentTaskStatus | undefined>(() => task.value?.snapshot?.status)
  const billingStatus = computed<AgentBillingStatus | undefined>(() => task.value?.snapshot?.billingStatus)
  const activeMode = computed<AuthoringMode | undefined>(() => task.value?.snapshot
    ? getAuthoringModeForCapability(task.value.snapshot.capability)
    : undefined)
  const hasServerReservation = computed(() => {
    if (!points.value)
      return false
    if (points.value.activeReservationCount !== undefined)
      return points.value.activeReservationCount > 0
    return points.value.reservedMicroPoints > 0
  })
  const hasServerActiveTask = computed(() => Boolean(points.value?.activeTask) || hasServerReservation.value)
  const hasPendingAcceptance = computed(() => Boolean(pendingAcceptedTaskId.value))
  const requiresReconcile = computed(() => status.value === 'reconcile_required' || billingStatus.value === 'reconcile_required')
  const hasActiveTask = computed(() => hasServerActiveTask.value || hasPendingAcceptance.value || Boolean(status.value && ACTIVE_STATUSES.has(status.value)))
  const canStartTask = computed(() => (
    isConfigured.value
    && isGenerationEnabled.value
    && !hasActiveTask.value
    && !requiresReconcile.value
    && !isRefreshing.value
    && !isSubmitting.value
  ))

  function getConnectionGeneration(): number {
    return generation
  }

  function configure(connection: ManagedAgentConnection): void {
    disconnect()
    runtimeStore = new AgentTaskStore(connection.runtime)
    pointsReader = connection.points
    isGenerationEnabled.value = connection.generationEnabled ?? true
    serverCapabilities.value = connection.serverCapabilities ? [...connection.serverCapabilities] : undefined
    isConfigured.value = true
    error.value = undefined
  }

  function setGenerationEnabled(enabled: boolean): void {
    isGenerationEnabled.value = enabled
  }

  function setServerCapabilities(capabilities?: readonly string[]): void {
    serverCapabilities.value = capabilities ? [...capabilities] : undefined
  }

  function disconnect(): void {
    generation += 1
    unsubscribeTask?.()
    unsubscribeTask = undefined
    runtimeStore = undefined
    pointsReader = undefined
    points.value = undefined
    task.value = undefined
    error.value = undefined
    lastTerminalStatus = undefined
    isConfigured.value = false
    isGenerationEnabled.value = true
    serverCapabilities.value = undefined
    pendingAcceptedTaskId.value = undefined
    isRefreshing.value = false
    isSubmitting.value = false
    isCancelling.value = false
    refreshPromise = undefined
  }

  function bindTask(taskId: string): void {
    if (!runtimeStore)
      return
    if (task.value?.taskId === taskId && unsubscribeTask)
      return
    unsubscribeTask?.()
    task.value = {
      taskId,
      streamText: '',
      connecting: false,
      recovering: false,
    }
    lastTerminalStatus = undefined
    const epoch = generation
    unsubscribeTask = runtimeStore.subscribe(taskId, (next) => {
      if (epoch !== generation)
        return
      task.value = cloneTaskState(next)
      error.value = next.error
      if (pendingAcceptedTaskId.value === taskId && next.snapshot !== undefined)
        pendingAcceptedTaskId.value = undefined
      const nextStatus = next.snapshot?.status
      if (nextStatus && !ACTIVE_STATUSES.has(nextStatus) && nextStatus !== lastTerminalStatus) {
        lastTerminalStatus = nextStatus
        void refreshPoints({ resume: false })
      }
    })
  }

  async function refreshPoints(options: { resume?: boolean } = {}): Promise<void> {
    if (!pointsReader || !runtimeStore)
      return
    if (refreshPromise)
      return refreshPromise
    const epoch = generation
    const currentPoints = pointsReader
    const currentRuntime = runtimeStore

    refreshPromise = (async () => {
      isRefreshing.value = true
      try {
        const account = await currentPoints.getPoints()
        if (epoch !== generation)
          return
        points.value = account
        error.value = undefined
        const localReconcileTaskId = requiresReconcile.value && task.value?.taskId
          ? task.value.taskId
          : undefined
        const targetTaskId = account.activeTask ?? (!hasServerReservation.value ? localReconcileTaskId : undefined)
        if (!targetTaskId)
          return

        bindTask(targetTaskId)
        const snapshot = await currentRuntime.recover(targetTaskId)
        if (epoch !== generation)
          return
        if (
          options.resume !== false
          && ACTIVE_STATUSES.has(snapshot.status)
          && !currentRuntime.read(targetTaskId)?.connecting
        ) {
          await currentRuntime.resume(targetTaskId, task.value?.cursor)
        }
      }
      catch (cause) {
        if (epoch === generation)
          error.value = normalizeAgentRuntimeError(cause).detail
      }
      finally {
        if (epoch === generation) {
          isRefreshing.value = false
          refreshPromise = undefined
        }
      }
    })()
    return refreshPromise
  }

  async function startTask<TInput>(request: AgentRequest<TInput>): Promise<string> {
    if (!runtimeStore || !pointsReader)
      throw new Error('Managed AI is not configured.')
    if (!isGenerationEnabled.value)
      throw new Error('Managed AI generation is disabled.')
    if (serverCapabilities.value !== undefined && !serverCapabilities.value.includes(request.capability))
      throw new Error(`Managed AI capability "${request.capability}" is not enabled on the server.`)
    if (requiresReconcile.value)
      throw new Error('Managed AI task requires billing reconciliation before starting a new task.')
    if (isSubmitting.value)
      throw new Error('A managed AI task submission is already in progress.')
    if (hasActiveTask.value)
      throw new Error('A managed AI task is already active.')
    const epoch = generation
    const currentRuntime = runtimeStore
    isSubmitting.value = true
    try {
      const taskId = await currentRuntime.start(request)
      if (epoch !== generation)
        throw new Error('Managed AI session changed.')
      // Keep admission blocked across the accepted-but-unconfirmed interval until an authoritative snapshot arrives (#8).
      pendingAcceptedTaskId.value = taskId
      bindTask(taskId)
      if (task.value?.snapshot !== undefined && pendingAcceptedTaskId.value === taskId)
        pendingAcceptedTaskId.value = undefined
      void refreshPoints({ resume: false })
      return taskId
    }
    catch (cause) {
      if (epoch === generation)
        error.value = normalizeAgentRuntimeError(cause).detail
      throw cause
    }
    finally {
      if (epoch === generation)
        isSubmitting.value = false
    }
  }

  /** Read-only snapshot lookup that neither mutates store state nor requires generation enabled. */
  async function inspectTask(taskId: string): Promise<AgentTaskSnapshot | undefined> {
    if (!runtimeStore)
      return undefined
    const epoch = generation
    const currentRuntime = runtimeStore
    const snapshot = await currentRuntime.inspect(taskId)
    if (epoch !== generation)
      return undefined
    return snapshot
  }

  /** Authoritative reconciliation entry independent of retryable error eligibility. */
  async function reconcile(): Promise<void> {
    if (!runtimeStore || !pointsReader)
      return
    const epoch = generation
    const currentRuntime = runtimeStore
    const knownTaskId = activeTaskId.value
    if (knownTaskId) {
      error.value = undefined
      bindTask(knownTaskId)
      try {
        const snapshot = await currentRuntime.recover(knownTaskId)
        if (epoch !== generation)
          return
        await refreshPoints({ resume: ACTIVE_STATUSES.has(snapshot.status) })
      }
      catch (cause) {
        if (epoch === generation)
          error.value = normalizeAgentRuntimeError(cause).detail
      }
      return
    }
    await refreshPoints({ resume: true })
  }

  async function reconnect(): Promise<void> {
    const taskId = activeTaskId.value
    if (!runtimeStore || !taskId)
      return
    const epoch = generation
    const currentRuntime = runtimeStore
    error.value = undefined
    bindTask(taskId)
    try {
      const snapshot = await currentRuntime.recover(taskId)
      if (epoch === generation && ACTIVE_STATUSES.has(snapshot.status))
        await currentRuntime.resume(taskId, task.value?.cursor)
    }
    catch (cause) {
      if (epoch === generation)
        error.value = normalizeAgentRuntimeError(cause).detail
    }
  }

  async function cancelActiveTask(): Promise<void> {
    const taskId = activeTaskId.value
    if (!runtimeStore || !taskId || isCancelling.value)
      return
    const epoch = generation
    const currentRuntime = runtimeStore
    isCancelling.value = true
    try {
      await currentRuntime.cancel(taskId)
      if (epoch === generation)
        await refreshPoints({ resume: false })
    }
    catch (cause) {
      if (epoch === generation)
        error.value = normalizeAgentRuntimeError(cause).detail
    }
    finally {
      if (epoch === generation)
        isCancelling.value = false
    }
  }

  return {
    points,
    task,
    error,
    isRefreshing,
    isSubmitting,
    isCancelling,
    isConfigured,
    isGenerationEnabled,
    serverCapabilities,
    pendingAcceptedTaskId,
    hasPendingAcceptance,
    activeTaskId,
    activeMode,
    status,
    billingStatus,
    requiresReconcile,
    hasActiveTask,
    canStartTask,
    getConnectionGeneration,
    configure,
    setGenerationEnabled,
    setServerCapabilities,
    disconnect,
    refreshPoints,
    startTask,
    inspectTask,
    reconcile,
    reconnect,
    cancelActiveTask,
  }
})
