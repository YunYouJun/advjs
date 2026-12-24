import type { MusicGenerationJob, MusicGenerationReceipt } from '@advjs/audio'
import type { StudioMusicGenerationTransport } from '../utils/musicGeneration'
import { createHash, webcrypto } from 'node:crypto'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import AudioMusicGenerator from '../components/audio/AudioMusicGenerator.vue'
import zh from '../i18n/locales/zh-CN.json'
import { createHostedMusicGenerationTransport, studioMusicGenerationTransportKey } from '../utils/musicGeneration'

const wavBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]).buffer
const wavSha = createHash('sha256').update(new Uint8Array(wavBytes)).digest('hex')

const i18n = () => createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zh } })

function makeJob(status: MusicGenerationJob['status']): MusicGenerationJob {
  return {
    schemaVersion: 1,
    id: 'job_019d137e-7abc-7000-8000-000000000501',
    accountId: 'acc-1',
    projectId: 'proj-1',
    providerId: 'google-lyria',
    model: 'lyria-4',
    usage: 'background',
    format: 'wav',
    createdAt: '2026-12-24T12:00:00.000Z',
    updatedAt: '2026-12-24T12:00:00.000Z',
    expiresAt: '2027-01-23T12:00:00.000Z',
    retentionDays: 30,
    budget: { maxTracks: 1, maxCost: { currency: 'USD', amountMicros: 100_000 }, allowUnknownCost: false },
    inputFingerprint: 'a'.repeat(64),
    idempotencyKey: 'b'.repeat(64),
    briefHash: 'c'.repeat(64),
    estimatedCost: { currency: 'USD', amountMicros: 100_000 },
    chargedCostMicros: 100_000,
    status,
    attempts: status === 'queued' ? 0 : 1,
    cancelled: false,
    ...(status === 'committed'
      ? {
          assetId: 'audio_019d137e-7abc-7000-8000-000000000502',
          receiptId: 'rcpt_019d137e-7abc-7000-8000-000000000503',
          sha256: wavSha,
        }
      : {}),
  }
}

const receipt: MusicGenerationReceipt = {
  receiptId: 'rcpt_019d137e-7abc-7000-8000-000000000503',
  jobId: 'job_019d137e-7abc-7000-8000-000000000501',
  providerId: 'google-lyria',
  model: 'lyria-4',
  interactionId: 'int_studio_1',
  inputFingerprint: 'a'.repeat(64),
  assetId: 'audio_019d137e-7abc-7000-8000-000000000502',
  assetPath: 'audio/music/audio_019d137e-7abc-7000-8000-000000000502.wav',
  sha256: wavSha,
  bytes: wavBytes.byteLength,
  mimeType: 'audio/wav',
  durationSeconds: 0.5,
  estimatedCost: { currency: 'USD', amountMicros: 100_000 },
  createdAt: '2026-12-24T12:00:00.000Z',
  mediaUrl: '/v1/audio/projects/proj-1/music-jobs/job_019d137e-7abc-7000-8000-000000000501/media/rcpt_019d137e-7abc-7000-8000-000000000503',
}

describe('studio AI music generation', () => {
  it('enforces account/project scope in createHostedMusicGenerationTransport', async () => {
    const transport = createHostedMusicGenerationTransport({
      baseUrl: 'http://127.0.0.1:3389',
      accountId: 'acc-1',
      projectId: 'proj-1',
      getAccessToken: async () => 'tok',
      assertCurrent: () => {},
      fetch: async () => new Response(JSON.stringify({
        configured: true,
        accountId: 'acc-other',
        projectId: 'proj-1',
        providers: [],
        jobs: [],
        receipts: [],
      }), { status: 200 }),
    })
    await expect(transport.read()).rejects.toThrow('MUSIC_JOB_SCOPE_MISMATCH')
  })

  it('plans, confirms, verifies SHA-256 receipt, and imports generated music as pending', async () => {
    vi.stubGlobal('crypto', webcrypto)
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const transport: StudioMusicGenerationTransport = {
      read: vi.fn<StudioMusicGenerationTransport['read']>(async () => ({
        configured: true,
        defaultProvider: 'google-lyria',
        defaultModel: 'lyria-4',
        providers: [{
          id: 'google-lyria',
          label: 'Google Lyria',
          backend: 'cloud',
          query: true,
          cancel: true,
          default: true,
          models: [{
            id: 'lyria-4',
            formats: ['mp3', 'wav'],
            supportsInstrumental: true,
            supportsLyrics: true,
            supportsAsyncPolling: true,
            estimatedCost: { currency: 'USD', amountMicros: 100_000 },
          }],
        }],
        jobs: [],
        receipts: [],
      })),
      plan: vi.fn(async () => ({
        plan: makeJob('queued'),
        planHash: 'f'.repeat(64),
        snapshotRevision: 'e'.repeat(64),
        cacheHit: false,
      })),
      enqueue: vi.fn(async () => makeJob('queued')),
      command: vi.fn(async () => makeJob('committed')),
      receipts: vi.fn(async () => ({ job: makeJob('committed'), receipts: [receipt] })),
      downloadMedia: vi.fn(async () => wavBytes.slice(0)),
    }

    const wrapper = mount(AudioMusicGenerator, {
      props: { active: true, busy: false, revision: 'rev-1' },
      global: {
        plugins: [createPinia(), i18n()],
        provide: { [studioMusicGenerationTransportKey as symbol]: transport },
      },
    })
    await flushPromises()
    wrapper.get('details').element.open = true
    await wrapper.get('textarea').setValue('Rainy harbor BGM')
    await wrapper.get('[data-testid="studio-music-gen-plan"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="studio-music-gen-review"]').exists()).toBe(true)

    await wrapper.get('[data-testid="studio-music-gen-confirm"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('importGenerated')).toHaveLength(1))
    const [data, file, expectedRev] = wrapper.emitted('importGenerated')![0]! as [Record<string, any>, File, string]
    expect(expectedRev).toBe('rev-1')
    expect(file.type).toBe('audio/wav')
    expect(data.music.source.type).toBe('provider-ai')
    expect(data.music.source.providerId).toBe('google-lyria')
    expect(data.music.source.interactionId).toBe('int_studio_1')
    expect(data.music.review.status).toBe('pending')
    wrapper.unmount()
  })

  it('shows explicit unknown warning with poll action and never exposes retry for unknown charged jobs', async () => {
    const transport: StudioMusicGenerationTransport = {
      read: vi.fn<StudioMusicGenerationTransport['read']>(async () => ({
        configured: true,
        defaultProvider: 'google-lyria',
        defaultModel: 'lyria-4',
        providers: [{
          id: 'google-lyria',
          label: 'Google Lyria',
          backend: 'cloud',
          query: true,
          cancel: true,
          default: true,
          models: [{
            id: 'lyria-4',
            formats: ['mp3', 'wav'],
            supportsInstrumental: true,
            supportsLyrics: true,
            supportsAsyncPolling: true,
            estimatedCost: { currency: 'USD', amountMicros: 100_000 },
          }],
        }],
        jobs: [makeJob('unknown')],
        receipts: [],
      })),
      plan: vi.fn(),
      enqueue: vi.fn(),
      command: vi.fn(async () => makeJob('unknown')),
      receipts: vi.fn(async () => ({ job: makeJob('unknown'), receipts: [] })),
      downloadMedia: vi.fn(),
    }

    const wrapper = mount(AudioMusicGenerator, {
      props: { active: true, busy: false, revision: 'rev-1' },
      global: {
        plugins: [createPinia(), i18n()],
        provide: { [studioMusicGenerationTransportKey as symbol]: transport },
      },
    })
    await flushPromises()
    const jobItem = wrapper.get('.music-gen__job')
    expect(jobItem.text()).toContain('计费执行结果未知')
    expect(jobItem.findAll('button').map(b => b.text().trim())).toEqual(['查询状态'])
    wrapper.unmount()
  })
})
