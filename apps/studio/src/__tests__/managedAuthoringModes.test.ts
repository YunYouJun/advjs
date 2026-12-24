import type { AgentResult, AgentRun, AgentRuntime, AgentTaskSnapshot, ManagedAgentPointsAccount } from '@advjs/agent'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AGENT_PROTOCOL_VERSION } from '@advjs/agent'
import { mount } from '@vue/test-utils'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import ManagedAgentConsole from '../components/agent/ManagedAgentConsole.vue'
import { useManagedAuthoring } from '../composables/useManagedAuthoring'
import en from '../i18n/locales/en.json'
import { useAuthStore } from '../stores/useAuthStore'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({ locale: { value: 'zh-CN' }, t: (key: string) => key }),
  }
})

let currentProjectMock: { projectId: string, source: string } = { projectId: 'station-project', source: 'local' }
let whenReadyImpl = async () => {}
const mockFs = {
  collectAllFiles: vi.fn(async () => [
    { path: 'adv/world.md', content: '# World' },
    { path: 'adv/outline.md', content: '# Outline' },
    { path: 'adv/chapters/01.adv.md', content: '# Ch 1\n@lin: hello' },
  ]),
}
let currentFsMock = mockFs

vi.mock('../stores/useStudioStore', () => ({
  useStudioStore: () => ({
    get currentProject() { return currentProjectMock },
  }),
}))

vi.mock('../composables/useProjectContent', () => ({
  useProjectContent: () => ({
    whenReady: () => whenReadyImpl(),
    getFs: () => currentFsMock,
  }),
}))

function makeSnapshot(overrides: Partial<AgentTaskSnapshot> = {}): AgentTaskSnapshot {
  return {
    protocolVersion: AGENT_PROTOCOL_VERSION,
    taskId: 'task_mode_01',
    capability: 'generate-outline',
    status: 'completed',
    billingStatus: 'settled',
    projectId: 'station-project',
    projectRevision: 'rev_1',
    streamText: '',
    streamRevision: 0,
    reservedMicroPoints: 0,
    points: { reservedMicroPoints: 0, chargedMicroPoints: 0 },
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

function makeRuntime(snapshot: AgentTaskSnapshot): AgentRuntime {
  return {
    start: vi.fn(async request => ({
      taskId: 'task_started_01',
      events: (async function* () {
        yield {
          protocolVersion: AGENT_PROTOCOL_VERSION,
          id: 'evt_1',
          cursor: '1:0',
          event: { type: 'state.snapshot', task: { ...snapshot, taskId: 'task_started_01', capability: request.capability, status: 'queued', billingStatus: 'reserved' } } as const,
        }
      })(),
      result: new Promise<AgentResult>(() => {}),
    })),
    resume: vi.fn(async () => {
      return { taskId: snapshot.taskId, events: (async function* () {})(), result: new Promise<AgentResult>(() => {}) }
    }),
    getTask: vi.fn(async () => snapshot),
    cancel: vi.fn(async () => {}),
  }
}

describe('single authoring agent backbone and compatibility boundaries (S1/S2)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    currentProjectMock = { projectId: 'station-project', source: 'local' }
    whenReadyImpl = async () => {}
    currentFsMock = mockFs
  })

  it('preserves the /tabs/workspace/creative-team compatibility route', () => {
    const routerSource = readFileSync(resolve(import.meta.dirname, '../router/index.ts'), 'utf8')
    expect(routerSource).toContain('path: \'workspace/creative-team\'')
    expect(routerSource).toContain('CreativeTeamPage.vue')
  })

  it('blocks new starts on reconcile_required and omitted activeReservationCount with reservedMicroPoints', async () => {
    let points: ManagedAgentPointsAccount = {
      availableMicroPoints: 1000,
      reservedMicroPoints: 250,
      chargedMicroPoints: 0,
    }
    const store = useManagedAgentStore()
    const runtime = makeRuntime(makeSnapshot())
    store.configure({ runtime, points: { getPoints: async () => points } })

    await store.refreshPoints()
    expect(store.hasActiveTask).toBe(true)
    expect(store.canStartTask).toBe(false)

    points = { availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }
    await store.refreshPoints()
    expect(store.canStartTask).toBe(true)

    store.task = {
      taskId: 'task_reconcile',
      streamText: '',
      connecting: false,
      recovering: false,
      snapshot: makeSnapshot({ taskId: 'task_reconcile', status: 'reconcile_required', billingStatus: 'reconcile_required' }),
    }
    expect(store.requiresReconcile).toBe(true)
    expect(store.canStartTask).toBe(false)
    await expect(store.startTask({
      capability: 'generate-outline',
      clientRequestId: 'req-blocked',
      input: {},
      locale: 'zh-CN',
      project: { id: 'station-project', revision: 'rev_1', files: {} },
    })).rejects.toThrow(/reconciliation/i)
  })

  it('blocks new starts when generation is disabled while keeping history lookup, recovery, and cancel working', async () => {
    const runningSnapshot = makeSnapshot({ taskId: 'task_hist_01', status: 'running', billingStatus: 'reserved' })
    const runtime = makeRuntime(runningSnapshot)
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      generationEnabled: false,
      points: {
        getPoints: async () => ({
          activeTask: 'task_hist_01',
          availableMicroPoints: 500,
          reservedMicroPoints: 100,
          chargedMicroPoints: 0,
        }),
      },
    })

    expect(store.isGenerationEnabled).toBe(false)
    expect(store.canStartTask).toBe(false)
    const authoring = useManagedAuthoring()
    await expect(authoring.start('generate-outline', { hint: 'blocked' })).rejects.toMatchObject({
      code: 'generation_disabled',
    })
    expect(runtime.start).not.toHaveBeenCalled()

    await expect(store.inspectTask('task_hist_01')).resolves.toMatchObject({ taskId: 'task_hist_01' })
    await store.refreshPoints({ resume: false })
    await store.reconnect()
    await store.cancelActiveTask()
    expect(runtime.getTask).toHaveBeenCalledWith('task_hist_01')
    expect(runtime.cancel).toHaveBeenCalledWith('task_hist_01')
  })

  it('routes registered AuthoringModes through Managed v2 and fails closed for unregistered modes', async () => {
    const runtime = makeRuntime(makeSnapshot())
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      points: {
        getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }),
      },
    })
    await store.refreshPoints()

    const authoring = useManagedAuthoring()
    await expect(authoring.startForMode('art-brief', { hint: 'cover' })).rejects.toMatchObject({
      code: 'mode_unregistered',
    })
    await expect(authoring.startForMode('voice-brief', { hint: 'voice' })).rejects.toMatchObject({
      code: 'mode_unregistered',
    })
    await expect(authoring.startForMode('write', { hint: 'wrong cap' }, { capability: 'generate-outline' })).rejects.toMatchObject({
      code: 'capability_not_allowed',
    })
    expect(runtime.start).not.toHaveBeenCalled()

    const taskId = await authoring.startForMode('plan', { hint: 'Rainy station' })
    expect(taskId).toBe('task_started_01')
    expect(runtime.start).toHaveBeenCalledTimes(1)
    expect(vi.mocked(runtime.start).mock.calls[0]![0]).toMatchObject({
      capability: 'generate-outline',
      input: { hint: 'Rainy station' },
    })
  })

  it('uses one shared serverCapabilities snapshot across listModes and startForMode (#13)', async () => {
    const runtime = makeRuntime(makeSnapshot())
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      serverCapabilities: ['suggest-plot'],
      points: {
        getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }),
      },
    })
    await store.refreshPoints()

    const authoring = useManagedAuthoring()
    const planMode = authoring.listModes().find(item => item.mode === 'plan')
    expect(planMode).toMatchObject({
      available: true,
      defaultCapability: 'suggest-plot',
      availableCapabilities: ['suggest-plot'],
    })
    await expect(authoring.startForMode('plan', { chapterPath: 'adv/chapters/01.adv.md', hint: 'twist' })).resolves.toBe('task_started_01')
    expect(vi.mocked(runtime.start).mock.calls[0]![0]).toMatchObject({ capability: 'suggest-plot' })
  })

  it('recovers a local reconcile_required task when points settle without activeTask and exposes reconcile button (#14)', async () => {
    const settled = makeSnapshot({ taskId: 'task_reconcile_done', status: 'completed', billingStatus: 'settled' })
    const runtime = makeRuntime(settled)
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      points: {
        getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }),
      },
    })
    store.task = {
      taskId: 'task_reconcile_done',
      streamText: '',
      connecting: false,
      recovering: false,
      snapshot: makeSnapshot({ taskId: 'task_reconcile_done', status: 'reconcile_required', billingStatus: 'reconcile_required' }),
    }
    store.error = { code: 'reconcile_required', message: 'Pending ledger check', retryable: false }

    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
    const wrapper = mount(ManagedAgentConsole, {
      props: { loggedIn: true },
      global: { plugins: [getActivePinia()!, i18n], stubs: { RouterLink: true } },
    })
    expect(wrapper.find('button').text()).toContain('Reconnect')

    await store.refreshPoints()
    expect(runtime.getTask).toHaveBeenCalledWith('task_reconcile_done')
    expect(store.requiresReconcile).toBe(false)
    expect(store.canStartTask).toBe(true)
  })

  it('serializes concurrent startTask calls with a synchronous store lock (#15)', async () => {
    let resolveStart!: (run: AgentRun) => void
    const runtime: AgentRuntime = {
      start: vi.fn(() => new Promise<AgentRun>((resolve) => {
        resolveStart = resolve
      })),
      resume: vi.fn(async () => ({ taskId: 't1', events: (async function* () {})(), result: new Promise<AgentResult>(() => {}) })),
      getTask: vi.fn(async () => makeSnapshot()),
      cancel: vi.fn(async () => {}),
    }
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      points: { getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }) },
    })
    const req = {
      capability: 'generate-outline' as const,
      clientRequestId: 'req-1',
      input: {},
      locale: 'zh-CN',
      project: { id: 'station-project', revision: 'rev_1', files: {} },
    }

    const first = store.startTask(req)
    expect(store.isSubmitting).toBe(true)
    expect(store.canStartTask).toBe(false)
    await expect(store.startTask({ ...req, clientRequestId: 'req-2' })).rejects.toThrow(/in progress/i)
    expect(runtime.start).toHaveBeenCalledTimes(1)

    resolveStart({
      taskId: 't1',
      events: (async function* () {})(),
      result: new Promise<AgentResult>(() => {}),
    })
    await expect(first).resolves.toBe('t1')
    expect(store.isSubmitting).toBe(false)
  })

  it('aborts dispatch when project or connection changes across async boundaries (#16) and keeps inspectTask read-only (#17)', async () => {
    const runtime = makeRuntime(makeSnapshot({ taskId: 'task_ro' }))
    const store = useManagedAgentStore()
    store.configure({
      runtime,
      points: { getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }) },
    })
    await store.refreshPoints()

    // Read-only inspectTask must not mutate store.task.
    await expect(store.inspectTask('task_ro')).resolves.toMatchObject({ taskId: 'task_ro' })
    expect(store.task).toBeUndefined()

    const authStore = useAuthStore()
    authStore.userInfo = { id: 'acct-a' }
    const authoring = useManagedAuthoring()
    whenReadyImpl = async () => {
      currentProjectMock = { projectId: 'other-project', source: 'local' }
    }
    await expect(authoring.start('generate-outline', { hint: 'switch project' })).rejects.toMatchObject({
      code: 'project_unavailable',
    })
    expect(runtime.start).not.toHaveBeenCalled()

    currentProjectMock = { projectId: 'station-project', source: 'local' }
    whenReadyImpl = async () => {
      store.configure({
        runtime,
        points: { getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }) },
      })
    }
    await expect(authoring.start('generate-outline', { hint: 'switch connection' })).rejects.toMatchObject({
      code: 'service_unavailable',
    })
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('keeps admission blocked across accepted-but-unconfirmed interval (#8), rejects same-slug workspace replacement (#9), and enforces allowlist at store boundary (#12)', async () => {
    // #8 accepted-but-unconfirmed lock holds until authoritative snapshot arrives.
    const runtimeDelayed: AgentRuntime = {
      start: vi.fn(async () => ({
        taskId: 'task_delayed',
        events: (async function* () {})(),
        result: new Promise<AgentResult>(() => {}),
      })),
      resume: vi.fn(async () => ({ taskId: 'task_delayed', events: (async function* () {})(), result: new Promise<AgentResult>(() => {}) })),
      getTask: vi.fn(async () => makeSnapshot({ taskId: 'task_delayed', status: 'running', billingStatus: 'reserved' })),
      cancel: vi.fn(async () => {}),
    }
    const store = useManagedAgentStore()
    store.configure({
      runtime: runtimeDelayed,
      serverCapabilities: ['suggest-plot'],
      points: { getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }) },
    })
    const req = {
      capability: 'suggest-plot' as const,
      clientRequestId: 'req-delay-1',
      input: { chapterPath: 'adv/chapters/01.adv.md' },
      locale: 'zh-CN',
      project: { id: 'station-project', revision: 'rev_1', files: {} },
    }
    await expect(store.startTask(req)).resolves.toBe('task_delayed')
    expect(store.hasPendingAcceptance).toBe(true)
    expect(store.hasActiveTask).toBe(true)
    expect(store.canStartTask).toBe(false)
    await expect(store.startTask({ ...req, clientRequestId: 'req-delay-2' })).rejects.toThrow(/active/i)
    expect(runtimeDelayed.start).toHaveBeenCalledTimes(1)

    // #12 store allowlist blocks disallowed capabilities even directly or via caller override.
    const cleanRuntime = makeRuntime(makeSnapshot({ capability: 'suggest-plot' }))
    store.configure({
      runtime: cleanRuntime,
      serverCapabilities: ['suggest-plot'],
      points: { getPoints: async () => ({ availableMicroPoints: 1000, reservedMicroPoints: 0, chargedMicroPoints: 0 }) },
    })
    await store.refreshPoints()
    await expect(store.startTask({ ...req, capability: 'generate-outline' })).rejects.toThrow(/not enabled/i)

    const authoring = useManagedAuthoring()
    await expect(authoring.start('generate-outline', { hint: 'bypass' }, { serverCapabilities: ['generate-outline'] })).rejects.toMatchObject({
      code: 'mode_unregistered',
    })
    expect(cleanRuntime.start).not.toHaveBeenCalled()

    // #12 capability revoked during async collectAllFiles aborts dispatch.
    currentFsMock = {
      collectAllFiles: vi.fn(async () => {
        store.setServerCapabilities([])
        return [
          { path: 'adv/world.md', content: '# World' },
          { path: 'adv/chapters/01.adv.md', content: '# Ch 1\n@lin: hi' },
        ]
      }),
    }
    await expect(authoring.start('suggest-plot', { chapterPath: 'adv/chapters/01.adv.md' })).rejects.toMatchObject({
      code: 'mode_unregistered',
    })
    expect(cleanRuntime.start).not.toHaveBeenCalled()

    // #9 workspace replacement sharing the same projectId slug during whenReady() aborts dispatch.
    store.setServerCapabilities(['suggest-plot'])
    currentFsMock = mockFs
    currentProjectMock = { projectId: 'station-project', source: 'local' }
    whenReadyImpl = async () => {
      currentProjectMock = { projectId: 'station-project', source: 'local' }
    }
    await expect(authoring.start('suggest-plot', { chapterPath: 'adv/chapters/01.adv.md' })).rejects.toMatchObject({
      code: 'project_unavailable',
    })
    expect(cleanRuntime.start).not.toHaveBeenCalled()
  })
})
