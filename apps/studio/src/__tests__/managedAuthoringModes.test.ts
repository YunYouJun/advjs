import type { AgentRuntime, AgentTaskSnapshot, ManagedAgentPointsAccount } from '@advjs/agent'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AGENT_PROTOCOL_VERSION } from '@advjs/agent'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useManagedAuthoring } from '../composables/useManagedAuthoring'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ locale: { value: 'zh-CN' } }),
}))

const mockFs = {
  collectAllFiles: vi.fn(async () => [
    { path: 'adv/world.md', content: '# World' },
    { path: 'adv/outline.md', content: '# Outline' },
    { path: 'adv/chapters/01.adv.md', content: '# Ch 1\n@lin: hello' },
  ]),
}

vi.mock('../stores/useStudioStore', () => ({
  useStudioStore: () => ({
    currentProject: { projectId: 'station-project', source: 'local' },
  }),
}))

vi.mock('../composables/useProjectContent', () => ({
  useProjectContent: () => ({
    whenReady: async () => {},
    getFs: () => mockFs,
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
      result: new Promise(() => {}),
    })),
    resume: vi.fn(async () => {
      return { taskId: snapshot.taskId, events: (async function* () {})(), result: new Promise(() => {}) }
    }),
    getTask: vi.fn(async () => snapshot),
    cancel: vi.fn(async () => {}),
  }
}

describe('single authoring agent backbone and compatibility boundaries (S1/S2)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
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
})
