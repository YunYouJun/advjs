import type {
  AgentEventEnvelope,
  AgentProposal,
  AgentRequest,
  AgentRuntime,
  AgentTaskSnapshot,
  AgentUsageSummary,
} from '../src'
import { describe, expect, it } from 'vitest'
import * as productionAgent from '../src'
import { AGENT_PROTOCOL_VERSION, AGENT_TEXT_DELTA_OFFSET_UNIT, AgentTaskStore, applyAgentTextDelta, ManagedAgentRuntime } from '../src'
import { ByokDevAgentRuntime } from '../src/byok-dev'

const usage: AgentUsageSummary = {
  inputTokens: 1,
  outputTokens: 1,
  cachedInputTokens: 0,
  reasoningTokens: 0,
  totalTokens: 2,
  providerCostMicroCny: 3,
  chargedMicroPoints: 4,
}

const byokUsage: AgentUsageSummary = { ...usage, chargedMicroPoints: 0 }

const proposal: AgentProposal = {
  summary: 'Fixture outline',
  projectRevision: 'revision_fixture',
  patches: [{ kind: 'raw-text', path: 'adv/outline.md', content: '# Outline\n' }],
  diagnostics: [],
}

const request: AgentRequest<{ hint: string }> = {
  capability: 'generate-outline',
  clientRequestId: 'runtime_fixture_001',
  input: { hint: 'fixture' },
  locale: 'zh-CN',
  project: {
    id: 'project_fixture',
    revision: 'revision_fixture',
    files: { 'adv/world.md': '# World\n' },
  },
}

function completedSnapshot(taskId: string): AgentTaskSnapshot {
  return {
    protocolVersion: AGENT_PROTOCOL_VERSION,
    taskId,
    capability: 'generate-outline',
    status: 'completed',
    billingStatus: 'settled',
    projectId: request.project.id,
    projectRevision: request.project.revision,
    streamText: '# Outline\n',
    streamRevision: 1,
    reservedMicroPoints: 4,
    proposal,
    usage,
    points: { reservedMicroPoints: 0, chargedMicroPoints: 4 },
    createdAt: 1,
    updatedAt: 2,
  }
}

function envelope(taskId: string, sequence: number, event: AgentEventEnvelope['event']): AgentEventEnvelope {
  return {
    protocolVersion: AGENT_PROTOCOL_VERSION,
    id: `${taskId}:fixture:${sequence}`,
    cursor: `fixture:${sequence}`,
    event,
  }
}

function apiResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({
    protocolVersion: AGENT_PROTOCOL_VERSION,
    data,
    requestId: 'request_fixture',
  }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function apiErrorResponse(status: number, code: string, retryable: boolean): Response {
  return new Response(JSON.stringify({
    protocolVersion: AGENT_PROTOCOL_VERSION,
    error: {
      code,
      message: 'Fixture managed error',
      retryable,
      requestId: 'request_error_fixture',
    },
  }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function sseResponse(events: readonly AgentEventEnvelope[]): Response {
  const body = events.map(item => `id: ${item.id}\nevent: message\ndata: ${JSON.stringify(item)}\n\n`).join('')
  const encoded = new TextEncoder().encode(body)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < encoded.length; offset += 7)
        controller.enqueue(encoded.slice(offset, offset + 7))
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

function createManagedRuntime(): AgentRuntime {
  const taskId = 'task_managed_fixture'
  const snapshot = completedSnapshot(taskId)
  const events = [
    envelope(taskId, 1, { type: 'state.snapshot', task: snapshot }),
    envelope(taskId, 2, { type: 'proposal.ready', taskId, proposal }),
    envelope(taskId, 3, { type: 'usage.settled', taskId, usage }),
    envelope(taskId, 4, { type: 'run.finished', taskId }),
  ]
  return new ManagedAgentRuntime({
    baseUrl: 'https://ai-runtime.example.test',
    getAccessToken: () => 'access-token-fixture',
    fetch: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/v1/tasks') && init?.method === 'POST') {
        expect(new Headers(init.headers).get('idempotency-key')).toBe(request.clientRequestId)
        return apiResponse({
          taskId,
          status: 'queued',
          reservedMicroPoints: 4,
          eventsUrl: `/v1/tasks/${taskId}/events`,
        }, 201)
      }
      if (url.pathname.endsWith(`/v1/tasks/${taskId}/events`))
        return sseResponse(url.searchParams.has('cursor') ? [] : events)
      if (url.pathname.endsWith(`/v1/tasks/${taskId}/cancel`))
        return apiResponse({ ...snapshot, status: 'cancelled' })
      if (url.pathname.endsWith(`/v1/tasks/${taskId}`))
        return apiResponse(snapshot)
      throw new Error(`Unexpected managed runtime URL: ${url}`)
    },
  })
}

function createByokDevRuntime(): AgentRuntime {
  return new ByokDevAgentRuntime({
    enabled: true,
    mode: 'test',
    createTaskId: () => 'task_byok_fixture',
    now: () => 1,
    executor: {
      execute: async (_request, context) => {
        context.onTextDelta('# Outline\n')
        return { proposal, usage }
      },
    },
  })
}

async function collectEvents(runtime: AgentRuntime, expectedUsage: AgentUsageSummary): Promise<{
  cursors: string[]
  taskId: string
}> {
  const run = await runtime.start(request)
  const cursors: string[] = []
  for await (const item of run.events)
    cursors.push(item.cursor)
  const result = await run.result
  expect(result.proposal).toEqual(proposal)
  expect(result.usage).toEqual(expectedUsage)
  expect((await runtime.getTask(run.taskId)).status).toBe('completed')
  return { cursors, taskId: run.taskId }
}

describe('agent runtime adapters', () => {
  it('runs the same semantic capability through managed and explicit byok-dev adapters', async () => {
    for (const [runtime, expectedUsage] of [
      [createManagedRuntime(), usage],
      [createByokDevRuntime(), byokUsage],
    ] as const) {
      const completed = await collectEvents(runtime, expectedUsage)
      expect(completed.cursors.length).toBeGreaterThan(0)
      const resumed = await runtime.resume(completed.taskId, completed.cursors.at(-1))
      await expect(resumed.result).resolves.toMatchObject({ taskId: completed.taskId })
    }
  })

  it('keeps byok-dev out of the production agent surface', () => {
    expect('ByokDevAgentRuntime' in productionAgent).toBe(false)
  })

  it('requires an explicit development/test switch for byok-dev', () => {
    expect(() => new ByokDevAgentRuntime({
      enabled: true,
      mode: 'production',
      executor: { execute: async () => ({ usage }) },
    } as unknown as ConstructorParameters<typeof ByokDevAgentRuntime>[0])).toThrow(/local development switch/i)
  })

  it('cancels an in-memory byok-dev run with the stable cancelled error', async () => {
    const runtime = new ByokDevAgentRuntime({
      enabled: true,
      mode: 'test',
      createTaskId: () => 'task_cancel_fixture',
      executor: {
        execute: (_request, context) => new Promise((_resolve, reject) => {
          context.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
      },
    })
    const run = await runtime.start(request)
    await runtime.cancel(run.taskId)

    await expect(run.result).rejects.toMatchObject({
      detail: { code: 'cancelled', retryable: false },
    })
    await expect(runtime.getTask(run.taskId)).resolves.toMatchObject({ status: 'cancelled' })
  })

  it('maps managed API failures to stable client error codes', async () => {
    const runtime = new ManagedAgentRuntime({
      baseUrl: 'https://ai-runtime.example.test',
      getAccessToken: () => 'expired-token-fixture',
      fetch: async () => apiErrorResponse(401, 'AUTH_REQUIRED', false),
    })

    await expect(runtime.start(request)).rejects.toMatchObject({
      detail: {
        code: 'unauthenticated',
        requestId: 'request_error_fixture',
        retryable: false,
      },
      status: 401,
    })
  })

  it('recovers a snapshot immediately when an SSE delta offset is discontinuous before stream completion', async () => {
    const taskId = 'task_store_fixture'
    const snapshot = { ...completedSnapshot(taskId), status: 'running' as const, billingStatus: 'reserved' as const }
    let getTaskCalls = 0
    let releaseStream!: () => void
    const streamGate = new Promise<void>((resolve) => {
      releaseStream = resolve
    })
    let recovered!: () => void
    const recoveryDone = new Promise<void>((resolve) => {
      recovered = resolve
    })
    const runtime: AgentRuntime = {
      start: async () => ({
        taskId,
        events: (async function* () {
          yield envelope(taskId, 1, { type: 'text.delta', taskId, delta: 'bad', offset: 9 })
          await streamGate
        })(),
        result: new Promise(() => {}),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => {
        getTaskCalls += 1
        recovered()
        return snapshot
      },
      cancel: async () => {},
    }
    const store = new AgentTaskStore(runtime)

    await store.start(request)
    await recoveryDone
    await new Promise(resolve => setTimeout(resolve, 0))

    // Must recover BEFORE the stream closes or completes normally.
    expect(getTaskCalls).toBe(1)
    expect(store.read(taskId)).toMatchObject({
      streamText: snapshot.streamText,
      cursor: 'fixture:1',
      snapshot: { status: 'running' },
    })
    releaseStream()
  })

  it('does not commit cursor on failed mismatch recovery, rejects stale streamRevision snapshots, and keeps inspect read-only', async () => {
    const taskId = 'task_cursor_guard'
    const runtime: AgentRuntime = {
      start: async () => ({
        taskId,
        events: (async function* () {
          yield envelope(taskId, 1, { type: 'text.delta', taskId, delta: 'ok', offset: 0 })
          yield envelope(taskId, 2, { type: 'text.delta', taskId, delta: 'gap', offset: 9 })
        })(),
        result: new Promise(() => {}),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => { throw new Error('recovery failed') },
      cancel: async () => {},
    }
    const store = new AgentTaskStore(runtime)
    await store.start(request)
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(store.read(taskId)?.cursor).toBe('fixture:1')
    expect(store.read(taskId)?.streamText).toBe('ok')
    expect(store.read(taskId)?.error).toBeDefined()

    // Stale streamRevision snapshot must not regress newer text/revision.
    const revTaskId = 'task_stale_snapshot'
    const revStore = new AgentTaskStore({
      start: async () => ({
        taskId: revTaskId,
        events: (async function* () {
          yield envelope(revTaskId, 1, {
            type: 'state.snapshot',
            task: { ...completedSnapshot(revTaskId), status: 'running', billingStatus: 'reserved', streamText: 'newer text', streamRevision: 3 },
          })
          yield envelope(revTaskId, 2, {
            type: 'state.snapshot',
            task: { ...completedSnapshot(revTaskId), status: 'running', billingStatus: 'reserved', streamText: 'older', streamRevision: 2 },
          })
        })(),
        result: new Promise(() => {}),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => ({ ...completedSnapshot(revTaskId), streamText: 'newer text', streamRevision: 3 }),
      cancel: async () => {},
    })
    await revStore.start(request)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(revStore.read(revTaskId)?.streamText).toBe('newer text')
    expect(revStore.read(revTaskId)?.cursor).toBe('fixture:1')

    // Read-only inspect() must not populate store state.
    const inspectStore = new AgentTaskStore({
      start: async () => { throw new Error('not used') },
      resume: async () => { throw new Error('not used') },
      getTask: async () => completedSnapshot('task_readonly'),
      cancel: async () => {},
    })
    await expect(inspectStore.inspect('task_readonly')).resolves.toMatchObject({ taskId: 'task_readonly' })
    expect(inspectStore.read('task_readonly')).toBeUndefined()
  })

  it('aligns text.delta offsets in UTF-16 code units across emoji, CJK, and combining characters', async () => {
    expect(AGENT_TEXT_DELTA_OFFSET_UNIT).toBe('utf16-code-unit')
    const chunk1 = '雨夜车站🚂'
    const chunk2 = 'e\u{0301}🌧️'
    const chunk3 = '👨‍👩‍👧‍👦继续'
    const expectedText = `${chunk1}${chunk2}${chunk3}`

    expect(chunk1.length).toBe(6)
    expect(chunk2.length).toBe(5)
    expect(applyAgentTextDelta('', chunk1, 0)).toEqual({ ok: true, text: chunk1 })
    expect(applyAgentTextDelta(chunk1, chunk2, chunk1.length)).toEqual({ ok: true, text: `${chunk1}${chunk2}` })
    expect(applyAgentTextDelta(chunk1, chunk2, [...chunk1].length)).toEqual({ ok: false, expectedOffset: chunk1.length })
    expect(applyAgentTextDelta(`${chunk1}${chunk2}`, chunk3, chunk1.length + chunk2.length)).toEqual({ ok: true, text: expectedText })
    expect(applyAgentTextDelta(`${chunk1}${chunk2}`, 'dup', chunk1.length + [...chunk2].length)).toEqual({ ok: false, expectedOffset: chunk1.length + chunk2.length })

    const taskId = 'task_utf16_resume'
    const authoritative = { ...completedSnapshot(taskId), streamText: expectedText }
    let getTaskCalls = 0
    const runtime: AgentRuntime = {
      start: async () => ({
        taskId,
        events: (async function* () {
          yield envelope(taskId, 1, { type: 'text.delta', taskId, delta: chunk1, offset: 0 })
          yield envelope(taskId, 2, { type: 'text.delta', taskId, delta: chunk2, offset: chunk1.length })
          // Simulate a reconnect delivering a grapheme-count offset instead of UTF-16 length.
          yield envelope(taskId, 3, { type: 'text.delta', taskId, delta: chunk3, offset: [...`${chunk1}${chunk2}`].length })
        })(),
        result: Promise.resolve({ taskId, proposal, usage }),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => {
        getTaskCalls += 1
        return authoritative
      },
      cancel: async () => {},
    }
    const store = new AgentTaskStore(runtime)

    await store.start(request)
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(getTaskCalls).toBeGreaterThan(0)
    expect(store.read(taskId)?.streamText).toBe(expectedText)
  })

  it('rejects foreign taskId snapshots on recover/inspect, preserves cursor on stale/short recovery, enforces billing ordering, and syncs cursor before notifying (#10/#11/#15)', async () => {
    // #10 recover() and inspect() reject foreign taskId without corrupting state/proposal.
    const foreignSnapshot: AgentTaskSnapshot = {
      ...completedSnapshot('OTHER'),
      proposal: { ...proposal, summary: 'Foreign proposal' },
    }
    const store10 = new AgentTaskStore({
      start: async () => ({
        taskId: 'T',
        events: (async function* () {
          yield envelope('T', 1, { type: 'text.delta', taskId: 'T', delta: 'abc', offset: 0 })
          yield envelope('T', 2, { type: 'text.delta', taskId: 'T', delta: 'z', offset: 9 })
        })(),
        result: new Promise(() => {}),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => foreignSnapshot,
      cancel: async () => {},
    })
    await store10.start(request)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(store10.read('T')?.snapshot).toBeUndefined()
    expect(store10.read('T')?.proposal).toBeUndefined()
    expect(store10.read('T')?.cursor).toBe('fixture:1')
    await expect(store10.inspect('T')).rejects.toThrow(/mismatch/i)

    // #11 stale revision recovery (rev 2 < 3) AND short same-revision recovery (len 3 < offset 9) preserve prior cursor.
    for (const recoverySnap of [
      { ...completedSnapshot('T_gap'), status: 'running' as const, billingStatus: 'reserved' as const, streamText: 'abc', streamRevision: 2 },
      { ...completedSnapshot('T_gap'), status: 'running' as const, billingStatus: 'reserved' as const, streamText: 'abc', streamRevision: 3 },
    ]) {
      const gapStore = new AgentTaskStore({
        start: async () => ({
          taskId: 'T_gap',
          events: (async function* () {
            yield envelope('T_gap', 1, {
              type: 'state.snapshot',
              task: { ...completedSnapshot('T_gap'), status: 'running', billingStatus: 'reserved', streamText: 'abc', streamRevision: 3 },
            })
            yield envelope('T_gap', 2, { type: 'text.delta', taskId: 'T_gap', delta: 'z', offset: 9 })
          })(),
          result: new Promise(() => {}),
        }),
        resume: async () => { throw new Error('not used') },
        getTask: async () => recoverySnap,
        cancel: async () => {},
      })
      await gapStore.start(request)
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(gapStore.read('T_gap')?.streamText).toBe('abc')
      expect(gapStore.read('T_gap')?.cursor).toBe('fixture:1')
    }

    // #15 settled snapshot cannot regress to reconcile_required at same streamRevision; subscriber sees synced cursor.
    let getCall = 0
    const observedCursors: Array<{ status?: string, cursor?: string }> = []
    const orderStore = new AgentTaskStore({
      start: async () => ({
        taskId: 'T_ord',
        events: (async function* () {
          yield envelope('T_ord', 1, {
            type: 'state.snapshot',
            task: { ...completedSnapshot('T_ord'), status: 'completed', billingStatus: 'settled', streamText: 'done', streamRevision: 3 },
          })
        })(),
        result: new Promise(() => {}),
      }),
      resume: async () => { throw new Error('not used') },
      getTask: async () => {
        getCall += 1
        return {
          ...completedSnapshot('T_ord'),
          status: getCall === 1 ? 'reconcile_required' : 'completed',
          billingStatus: getCall === 1 ? 'reconcile_required' : 'settled',
          streamText: 'done',
          streamRevision: 3,
        }
      },
      cancel: async () => {},
    })
    await orderStore.start(request)
    orderStore.subscribe('T_ord', (state) => {
      if (state.snapshot)
        observedCursors.push({ status: state.snapshot.status, cursor: state.cursor })
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(observedCursors.some(item => item.status === 'completed' && item.cursor === 'fixture:1')).toBe(true)
    await orderStore.recover('T_ord')
    expect(orderStore.read('T_ord')?.snapshot?.billingStatus).toBe('settled')
    expect(orderStore.read('T_ord')?.snapshot?.status).toBe('completed')
  })
})
