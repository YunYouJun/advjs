import type { AgentProposal, AgentUsageSummary } from '../src'
import { describe, expect, it } from 'vitest'
import { ManagedAgentPointsClient, ManagedAgentRuntime } from '../src'

const applicationId = 'ai-runtime-dev-synthetic'
const taskId = 'task_v2_fixture'
const projectRevision = 'revision_v2_fixture'
const proposal: AgentProposal = {
  summary: 'P6 synthetic no-op proposal',
  projectRevision,
  patches: [],
  diagnostics: [{
    code: 'p6-synthetic-noop',
    message: 'Synthetic validation never changes project files.',
    severity: 'info',
  }],
}
const usage: AgentUsageSummary = {
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  providerCostMicroCny: 0,
  chargedMicroPoints: 0,
}

function snapshot(status: 'queued' | 'completed' | 'cancelled') {
  return {
    protocolVersion: 2,
    taskId,
    applicationId,
    capability: 'generate-outline',
    status,
    billingStatus: status === 'queued' ? 'reserved' : status === 'completed' ? 'settled' : 'released',
    streamText: status === 'completed' ? 'p6 synthetic ok' : '',
    streamRevision: status === 'completed' ? 1 : 0,
    reservedMicroPoints: 100,
    chargedMicroPoints: 0,
    context: { projectId: 'project_v2_fixture', projectRevision },
    ...(status === 'completed' ? { result: proposal, usage } : {}),
    traceId: 'request_v2_fixture',
    createdAt: 1,
    updatedAt: 2,
  }
}

function sse(events: readonly unknown[]): Response {
  return new Response(events.map((event, index) => [
    `id: event_v2_${index + 1}`,
    'event: message',
    `data: ${JSON.stringify(event)}`,
    '',
    '',
  ].join('\n')).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

describe('managed Runtime protocol v2', () => {
  it('projects v2 submit, SSE, snapshot and cancel into the stable Studio AgentRuntime', async () => {
    const paths: string[] = []
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      paths.push(`${init?.method ?? 'GET'} ${url.pathname}`)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer access-token-v2')
      if (url.pathname === `/v2/ai/apps/${applicationId}/tasks` && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toMatchObject({
          protocolVersion: 2,
          context: { project: { revision: projectRevision } },
        })
        return Response.json({
          protocolVersion: 2,
          taskId,
          status: 'queued',
          reservedMicroPoints: 100,
          eventsUrl: `/v2/ai/apps/${applicationId}/tasks/${taskId}/events`,
        }, { status: 202 })
      }
      if (url.pathname.endsWith(`/${taskId}/events`)) {
        return sse([
          { protocolVersion: 2, id: 'event_v2_1', cursor: 'v2:1:1', event: { type: 'state.snapshot', task: snapshot('completed') } },
          { protocolVersion: 2, id: 'event_v2_2', cursor: 'v2:1:2', event: { type: 'result.ready', taskId, result: proposal } },
          { protocolVersion: 2, id: 'event_v2_3', cursor: 'v2:1:3', event: { type: 'usage.settled', taskId, usage } },
          { protocolVersion: 2, id: 'event_v2_4', cursor: 'v2:1:4', event: { type: 'run.finished', taskId } },
        ])
      }
      if (url.pathname.endsWith(`/${taskId}/cancel`) && init?.method === 'POST')
        return Response.json(snapshot('cancelled'))
      if (url.pathname.endsWith(`/${taskId}`))
        return Response.json(snapshot('completed'))
      throw new Error(`Unexpected v2 path: ${url.pathname}`)
    }
    const runtime = new ManagedAgentRuntime({
      baseUrl: 'https://runtime-v2.fixture.invalid',
      getAccessToken: () => 'access-token-v2',
      protocol: 'v2',
      applicationId,
      fetch,
    })
    const run = await runtime.start({
      capability: 'generate-outline',
      clientRequestId: 'p6s-client-request',
      input: { goal: 'synthetic' },
      locale: 'zh-CN',
      project: { id: 'project_v2_fixture', revision: projectRevision, files: {} },
    })
    const events = []
    for await (const event of run.events)
      events.push(event.event.type)
    await expect(run.result).resolves.toEqual({ taskId, proposal, usage })
    await expect(runtime.getTask(taskId)).resolves.toMatchObject({ protocolVersion: 1, taskId, proposal })
    await runtime.cancel(taskId)
    expect(events).toEqual(['state.snapshot', 'proposal.ready', 'usage.settled', 'run.finished'])
    expect(paths).toContain(`POST /v2/ai/apps/${applicationId}/tasks`)
  })

  it('uses the raw v2 points endpoint without weakening account parsing', async () => {
    const client = new ManagedAgentPointsClient({
      baseUrl: 'https://runtime-v2.fixture.invalid',
      getAccessToken: () => 'access-token-v2',
      protocol: 'v2',
      applicationId,
      fetch: async (input) => {
        expect(new URL(String(input)).pathname).toBe('/v2/ai/points/me')
        expect(new URL(String(input)).searchParams.get('applicationId')).toBe(applicationId)
        return Response.json({
          availableMicroPoints: 1_000_000,
          reservedMicroPoints: 0,
          chargedMicroPoints: 0,
        })
      },
    })
    await expect(client.getPoints()).resolves.toEqual({
      availableMicroPoints: 1_000_000,
      reservedMicroPoints: 0,
      chargedMicroPoints: 0,
    })
  })

  it('normalizes v2 ending UTF-16 text.delta offsets to internal starting offsets (S3)', async () => {
    const runtime = new ManagedAgentRuntime({
      baseUrl: 'https://runtime-v2.fixture.invalid',
      getAccessToken: () => 'access-token-v2',
      protocol: 'v2',
      applicationId,
      fetch: async (input) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/events')) {
          return sse([
            // Real Runtime v2 reader emits `offset = nextOffset` (ending UTF-16 offset).
            { protocolVersion: 2, id: 'job:text.delta:1', cursor: 'v2:1:3', event: { type: 'text.delta', taskId, delta: '雨🚂', offset: 3 } },
            { protocolVersion: 2, id: 'job:text.delta:2', cursor: 'v2:1:8', event: { type: 'text.delta', taskId, delta: 'hello', offset: 8 } },
            { protocolVersion: 2, id: 'job:text.delta:3', cursor: 'v2:1:10', event: { type: 'text.delta', taskId, delta: 'e\u{0301}', offset: 10 } },
          ])
        }
        if (url.pathname.endsWith(`/${taskId}`))
          return Response.json({ ...snapshot('completed'), streamText: '雨🚂helloe\u{0301}' })
        throw new Error(`Unexpected path: ${url.pathname}`)
      },
    })

    const run = await runtime.resume(taskId)
    const deltas: { delta: string, offset: number }[] = []
    for await (const envelope of run.events) {
      if (envelope.event.type === 'text.delta')
        deltas.push({ delta: envelope.event.delta, offset: envelope.event.offset })
    }
    expect(deltas).toEqual([
      { delta: '雨🚂', offset: 0 },
      { delta: 'hello', offset: 3 },
      { delta: 'e\u{0301}', offset: 8 },
    ])

    // Negative normalized offset (`offset < delta.length`) must fail with protocol_unsupported.
    const invalidRuntime = new ManagedAgentRuntime({
      baseUrl: 'https://runtime-v2.fixture.invalid',
      getAccessToken: () => 'access-token-v2',
      protocol: 'v2',
      applicationId,
      fetch: async () => sse([
        { protocolVersion: 2, id: 'job:text.delta:bad', cursor: 'v2:1:2', event: { type: 'text.delta', taskId, delta: '雨🚂', offset: 2 } },
      ]),
    })
    const invalidRun = await invalidRuntime.resume(taskId)
    await expect(async () => {
      for await (const _ of invalidRun.events) {
        // drain
      }
    }).rejects.toMatchObject({ detail: { code: 'protocol_unsupported' } })
  })

  it('projects all five capabilities including non-patch streamText results for suggest-plot and simulate-roleplay', async () => {
    const patchCapabilities = ['generate-outline', 'generate-chapter-draft', 'check-consistency'] as const
    for (const capability of patchCapabilities) {
      const runtime = new ManagedAgentRuntime({
        baseUrl: 'https://runtime-v2.fixture.invalid',
        getAccessToken: () => 'access-token-v2',
        protocol: 'v2',
        applicationId,
        fetch: async () => Response.json({ ...snapshot('completed'), capability }),
      })
      await expect(runtime.getTask(taskId)).resolves.toMatchObject({
        capability,
        proposal,
      })

      // Patch capabilities must still reject non-patch `{ streamText }` results.
      const invalidPatchRuntime = new ManagedAgentRuntime({
        baseUrl: 'https://runtime-v2.fixture.invalid',
        getAccessToken: () => 'access-token-v2',
        protocol: 'v2',
        applicationId,
        fetch: async () => Response.json({
          ...snapshot('completed'),
          capability,
          result: { streamText: 'not-a-proposal' },
        }),
      })
      await expect(invalidPatchRuntime.getTask(taskId)).rejects.toMatchObject({
        detail: { code: 'protocol_unsupported' },
      })
    }

    const nonPatchPayloads = [
      ['suggest-plot', JSON.stringify({ suggestions: [{ label: 'Stay', synopsis: 'Wait at the platform', hook: 'Clock strikes 23:17' }] })],
      ['simulate-roleplay', JSON.stringify({ lines: [{ speakerId: 'lin', speakerName: 'Lin', content: 'Who are you waiting for?' }] })],
    ] as const
    for (const [capability, streamText] of nonPatchPayloads) {
      const runtime = new ManagedAgentRuntime({
        baseUrl: 'https://runtime-v2.fixture.invalid',
        getAccessToken: () => 'access-token-v2',
        protocol: 'v2',
        applicationId,
        fetch: async (input) => {
          const url = new URL(String(input))
          if (url.pathname.endsWith('/events')) {
            return sse([
              { protocolVersion: 2, id: 'job:result.ready:1', cursor: 'v2:1:5', event: { type: 'result.ready', taskId, result: { streamText } } },
              { protocolVersion: 2, id: 'job:usage.settled:1', cursor: 'v2:1:6', event: { type: 'usage.settled', taskId, usage } },
              { protocolVersion: 2, id: 'job:run.finished:1', cursor: 'v2:1:7', event: { type: 'run.finished', taskId } },
            ])
          }
          return Response.json({
            ...snapshot('completed'),
            capability,
            streamText: '',
            result: { streamText },
          })
        },
      })

      const fetched = await runtime.getTask(taskId)
      expect(fetched.capability).toBe(capability)
      expect(fetched.proposal).toBeUndefined()
      expect(fetched.streamText).toBe(streamText)

      const run = await runtime.resume(taskId)
      const eventTypes: string[] = []
      let resultText = ''
      for await (const envelope of run.events) {
        eventTypes.push(envelope.event.type)
        if (envelope.event.type === 'result.text')
          resultText = envelope.event.streamText
      }
      expect(eventTypes).toEqual(['result.text', 'usage.settled', 'run.finished'])
      expect(resultText).toBe(streamText)
      await expect(run.result).resolves.toEqual({ taskId, usage })
    }
  })
})
