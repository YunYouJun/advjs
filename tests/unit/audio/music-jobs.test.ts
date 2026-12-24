import { createHash } from 'node:crypto'
import { parseAdvMusicMetadata } from '@advjs/assets'
import {
  createMemoryMusicGenerationStore,
  createMusicGenerationRunner,
  createMusicMetadata,
  MusicGenerationNotDispatchedError,
  MusicProviderUncertainError,
  parseMusicGenerationStore,
  planMusicGeneration,
  projectRuntimeAudioAsset,
} from '@advjs/audio'
import { describe, expect, it } from 'vitest'

const testBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69])
const testSha = createHash('sha256').update(testBytes).digest('hex')

function baseBrief() {
  return {
    summary: 'Calm rainy station piano theme',
    mood: 'nostalgic',
    style: 'lo-fi piano',
    durationSeconds: 60,
    tempoBpm: 76,
    instrumental: true,
    loopIntent: true,
  }
}

describe('advMusicMetadata provider-ai provenance & runtime stripping', () => {
  it('round-trips provider-ai provenance and strips author metadata from runtime projection', () => {
    const metadata = createMusicMetadata({
      usage: 'background',
      source: {
        type: 'provider-ai',
        tool: 'Google Lyria',
        providerId: 'google-lyria',
        model: 'lyria-4',
        jobId: 'job_019d137e-7abc-7000-8000-000000000001',
        receiptId: 'rcpt_019d137e-7abc-7000-8000-000000000002',
        interactionId: 'int_abc123',
      },
      brief: baseBrief(),
      rights: { license: 'author-owned' },
    })
    const parsed = parseAdvMusicMetadata(metadata)
    expect(parsed.source.type).toBe('provider-ai')
    expect(parsed.source.providerId).toBe('google-lyria')
    expect(parsed.source.model).toBe('lyria-4')
    expect(parsed.source.interactionId).toBe('int_abc123')
    expect(parsed.review.status).toBe('pending')

    const runtime = projectRuntimeAudioAsset({
      id: 'audio_019d137e-7abc-7000-8000-000000000010',
      type: 'audio',
      kind: 'bgm',
      path: 'audio/music/theme.wav',
      sha256: testSha,
      bytes: testBytes.byteLength,
      mimeType: 'audio/wav',
      title: 'Rainy Station',
      music: parsed,
    })
    expect((runtime as unknown as Record<string, unknown>).music).toBeUndefined()
    expect(runtime.kind).toBe('bgm')
  })

  it('rejects missing providerId/model on provider-ai and rejects provider fields on manual/external-ai', () => {
    expect(() => parseAdvMusicMetadata({
      schemaVersion: 1,
      usage: 'theme',
      source: { type: 'provider-ai', model: 'lyria-4' },
      review: { status: 'pending' },
    })).toThrow('MUSIC_METADATA_INVALID')

    expect(() => parseAdvMusicMetadata({
      schemaVersion: 1,
      usage: 'theme',
      source: { type: 'provider-ai', providerId: 'google-lyria' },
      review: { status: 'pending' },
    })).toThrow('MUSIC_METADATA_INVALID')

    expect(() => parseAdvMusicMetadata({
      schemaVersion: 1,
      usage: 'theme',
      source: { type: 'manual', providerId: 'google-lyria' },
      review: { status: 'pending' },
    })).toThrow('MUSIC_METADATA_INVALID')

    expect(() => parseAdvMusicMetadata({
      schemaVersion: 1,
      usage: 'theme',
      source: { type: 'external-ai', model: 'suno-v4' },
      review: { status: 'pending' },
    })).toThrow('MUSIC_METADATA_INVALID')
  })
})

describe('musicGenerationJob planner, store, and runner invariants', () => {
  it('enforces budget caps and explicit unknown-cost review gate', async () => {
    await expect(planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      brief: baseBrief(),
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, maxCost: { currency: 'USD', amountMicros: 50_000 }, allowUnknownCost: false },
    })).rejects.toThrow('MUSIC_JOB_COST_LIMIT')

    await expect(planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-3-clip-preview',
      usage: 'insert',
      format: 'mp3',
      brief: baseBrief(),
      estimatedCost: null,
      budget: { maxTracks: 1, allowUnknownCost: false },
    })).rejects.toThrow('MUSIC_JOB_UNKNOWN_COST')

    const allowedUnknown = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-3-clip-preview',
      usage: 'insert',
      format: 'mp3',
      brief: baseBrief(),
      estimatedCost: null,
      budget: { maxTracks: 1, allowUnknownCost: true },
    })
    expect(allowedUnknown.job.estimatedCost).toBeNull()
    expect(allowedUnknown.job.status).toBe('queued')
  })

  it('commits synchronous dispatch, hits idempotency cache on replay, and excludes raw brief prose', async () => {
    const store = createMemoryMusicGenerationStore()
    const brief = { ...baseBrief(), notes: 'TOP_SECRET_LYRICS_MARKER_XYZ' }
    const planned = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, maxCost: { currency: 'USD', amountMicros: 100_000 }, allowUnknownCost: false },
    })
    await store.mutate((draft) => {
      draft.jobs[planned.job.id] = planned.job
    })

    let dispatchCount = 0
    const runner = createMusicGenerationRunner({
      store,
      resolve: async () => ({
        providerId: 'google-lyria',
        model: 'lyria-4',
        usage: 'background',
        format: 'wav',
        brief,
        estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      }),
      execute: async () => {
        dispatchCount += 1
        return {
          status: 'completed',
          remoteJobId: 'int_sync_1',
          candidate: {
            id: 'music_1',
            providerId: 'google-lyria',
            model: 'lyria-4',
            format: 'wav',
            mimeType: 'audio/wav',
            path: '.advjs/music/previews/google-lyria/music_1.wav',
            sha256: testSha,
            bytes: testBytes.byteLength,
            durationSeconds: 1.5,
            sampleRate: 24000,
            interactionId: 'int_sync_1',
          },
        }
      },
      commitCandidate: async (_job, candidate, ctx) => ({
        assetId: 'audio_019d137e-7abc-7000-8000-000000000020',
        assetPath: 'audio/music/audio_019d137e-7abc-7000-8000-000000000020.wav',
        sha256: candidate.sha256,
        bytes: candidate.bytes,
        mimeType: candidate.mimeType,
        durationSeconds: candidate.durationSeconds,
        sampleRate: candidate.sampleRate,
        receiptId: ctx.receiptId,
      }),
    })

    const finished = await runner.run(planned.job.id)
    expect(finished.status).toBe('committed')
    expect(finished.assetId).toBe('audio_019d137e-7abc-7000-8000-000000000020')
    expect(dispatchCount).toBe(1)

    const persisted = await store.read()
    expect(JSON.stringify(parseMusicGenerationStore(persisted))).not.toContain('TOP_SECRET_LYRICS_MARKER_XYZ')

    // Re-planning with same brief hits idempotency cache without re-billing.
    const replay = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, maxCost: { currency: 'USD', amountMicros: 100_000 }, allowUnknownCost: false },
      store: persisted,
    })
    expect(replay.cacheHit).toBe(true)
    expect(replay.existingAssetId).toBe(finished.assetId)
    expect(replay.job.status).toBe('committed')
  })

  it('releases reservation on pre-dispatch failure and forbids silent retry on unknown charged state', async () => {
    const store = createMemoryMusicGenerationStore()
    const brief = baseBrief()

    // 1. Pre-dispatch failure releases reservation
    const failPlan = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, allowUnknownCost: false },
    })
    await store.mutate((draft) => {
      draft.jobs[failPlan.job.id] = failPlan.job
    })
    const failRunner = createMusicGenerationRunner({
      store,
      resolve: async () => ({ providerId: 'google-lyria', model: 'lyria-4', usage: 'background', format: 'wav', brief, estimatedCost: { currency: 'USD', amountMicros: 100_000 } }),
      execute: async () => {
        throw new MusicGenerationNotDispatchedError('MUSIC_PROVIDER_AUTH_FAILED')
      },
      commitCandidate: async () => {
        throw new Error('should not commit')
      },
    })
    const failed = await failRunner.run(failPlan.job.id)
    expect(failed.status).toBe('failed')
    expect(failed.chargedCostMicros).toBe(0)
    expect(failed.errorCode).toBe('MUSIC_PROVIDER_AUTH_FAILED')

    // 2. Post-dispatch uncertain error retains reservation & refuses silent retry
    const unknownPlan = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'theme',
      format: 'mp3',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, allowUnknownCost: false },
    })
    await store.mutate((draft) => {
      draft.jobs[unknownPlan.job.id] = unknownPlan.job
    })
    let calls = 0
    const unknownRunner = createMusicGenerationRunner({
      store,
      resolve: async () => ({ providerId: 'google-lyria', model: 'lyria-4', usage: 'theme', format: 'mp3', brief, estimatedCost: { currency: 'USD', amountMicros: 100_000 } }),
      execute: async () => {
        calls += 1
        throw new MusicProviderUncertainError('MUSIC_PROVIDER_RESULT_UNCERTAIN')
      },
      commitCandidate: async () => {
        throw new Error('should not commit')
      },
    })
    const unknown = await unknownRunner.run(unknownPlan.job.id)
    expect(unknown.status).toBe('unknown')
    expect(unknown.chargedCostMicros).toBe(100_000)
    await expect(unknownRunner.run(unknownPlan.job.id)).rejects.toThrow('MUSIC_JOB_UNKNOWN_REQUIRES_RECONCILE')
    expect(calls).toBe(1)
  })

  it('supports async background polling and explicit cancellation', async () => {
    const store = createMemoryMusicGenerationStore()
    const brief = baseBrief()
    const asyncPlan = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'opening',
      format: 'wav',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, allowUnknownCost: false },
    })
    const cancelPlan = await planMusicGeneration({
      accountId: 'acc-1',
      projectId: 'proj-1',
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'ending',
      format: 'wav',
      brief,
      estimatedCost: { currency: 'USD', amountMicros: 100_000 },
      budget: { maxTracks: 1, allowUnknownCost: false },
    })
    await store.mutate((draft) => {
      draft.jobs[asyncPlan.job.id] = asyncPlan.job
      draft.jobs[cancelPlan.job.id] = cancelPlan.job
    })

    let pollCount = 0
    const runner = createMusicGenerationRunner({
      store,
      resolve: async job => ({ providerId: job.providerId, model: job.model, usage: job.usage, format: job.format, brief, estimatedCost: job.estimatedCost }),
      execute: async () => ({ status: 'running', remoteJobId: 'int_async_99' }),
      query: async () => {
        pollCount += 1
        if (pollCount === 1)
          return { status: 'running' }
        return {
          status: 'completed',
          candidate: {
            id: 'music_async',
            providerId: 'google-lyria',
            model: 'lyria-4',
            format: 'wav',
            mimeType: 'audio/wav',
            path: '.advjs/music/previews/google-lyria/music_async.wav',
            sha256: testSha,
            bytes: testBytes.byteLength,
            interactionId: 'int_async_99',
          },
        }
      },
      commitCandidate: async (_job, candidate, ctx) => ({
        assetId: 'audio_019d137e-7abc-7000-8000-000000000099',
        assetPath: 'audio/music/audio_019d137e-7abc-7000-8000-000000000099.wav',
        sha256: candidate.sha256,
        bytes: candidate.bytes,
        mimeType: candidate.mimeType,
        receiptId: ctx.receiptId,
      }),
    })

    const running = await runner.run(asyncPlan.job.id)
    expect(running.status).toBe('running')
    expect(running.remoteJobId).toBe('int_async_99')
    expect((await runner.poll(asyncPlan.job.id)).status).toBe('running')
    const completed = await runner.poll(asyncPlan.job.id)
    expect(completed.status).toBe('committed')
    expect(completed.assetId).toBe('audio_019d137e-7abc-7000-8000-000000000099')

    const cancelled = await runner.cancel(cancelPlan.job.id)
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.chargedCostMicros).toBe(0)
  })
})
