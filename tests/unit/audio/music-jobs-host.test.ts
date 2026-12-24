import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { projectRuntimeAudioAsset } from '@advjs/audio'
import { resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { createEditorBridge, createStudioVoiceService } from '../../../packages/advjs/node'
import { createGoogleLyriaMusicProvider } from '../../../plugins/plugin-google-lyria/src'

function makeTestWav(durationSeconds = 0.2, sampleRate = 24000): Buffer {
  const numSamples = Math.floor(durationSeconds * sampleRate)
  const dataSize = numSamples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  return buffer
}

async function createSampleProject(root: string) {
  await mkdir(resolve(root, 'adv/chapters'), { recursive: true })
  await writeFile(resolve(root, 'adv.config.json'), JSON.stringify({ id: 'music-host-test', format: 'adv-md', root: 'adv' }))
  await writeFile(resolve(root, 'adv/assets.json'), JSON.stringify({
    schemaVersion: 2,
    id: 'music-host-assets',
    defaultProfile: 'local',
    profiles: { local: { provider: 'project', root: 'adv/assets' } },
    assets: [],
  }, null, 2))
  await writeFile(resolve(root, 'adv/chapters/ch1.adv.md'), '# Chapter 1\n\nHello.\n')
}

async function startMockLyriaServer(wav: Buffer) {
  const server = createServer((req, res) => {
    if (req.url === '/v1beta/interactions' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'int_local_http_1',
        model_output: {
          steps: [{ content: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }] }],
        },
      }))
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const address = server.address() as { port: number }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>(r => server.close(() => r())),
  }
}

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  while (cleanups.length)
    await cleanups.pop()!()
})

describe('editor bridge & Hosted Studio music-jobs HTTP contract', () => {
  it('runs plan -> stale reject -> enqueue -> generate -> pending asset -> receipt media -> runtime strip on both hosts', async () => {
    const wav = makeTestWav()
    const wavSha = createHash('sha256').update(wav).digest('hex')
    const mock = await startMockLyriaServer(wav)
    cleanups.push(mock.close)

    const tempRoot = await mkdtemp(resolve(tmpdir(), 'advjs-music-hosts-'))
    cleanups.push(() => rm(tempRoot, { recursive: true, force: true }))
    const editorProject = resolve(tempRoot, 'editor-proj')
    const hostedProject = resolve(tempRoot, 'hosted-proj')
    const storeDir = resolve(tempRoot, 'state')
    await createSampleProject(editorProject)
    await createSampleProject(hostedProject)

    const provider = createGoogleLyriaMusicProvider({ apiKey: 'mock-key', baseURL: mock.origin })
    const musicConfig = { authoring: { music: { defaultProvider: 'google-lyria', defaultModel: 'lyria-4', providers: [provider] } } }

    // 1. Local Editor Bridge
    const publicRoot = resolve(tempRoot, 'public')
    await mkdir(publicRoot, { recursive: true })
    await writeFile(resolve(publicRoot, 'index.html'), '<!doctype html><html><body>editor</body></html>')
    const bridge = await createEditorBridge({
      host: '127.0.0.1',
      projectRoot: editorProject,
      publicRoot,
      port: 0,
      musicJobs: { config: musicConfig, storeDirectory: resolve(storeDir, 'editor') },
    })
    const ready = await bridge.start()
    cleanups.push(() => bridge.stop())
    const editorOrigin = new URL(ready.url).origin
    const editorToken = new URLSearchParams(new URL(ready.url).hash.slice(1)).get('advjs-token')!
    const editorHeaders = { 'authorization': `Bearer ${editorToken}`, 'content-type': 'application/json' }

    const snap = await (await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs`, { headers: editorHeaders })).json()
    expect(snap.configured).toBe(true)
    expect(snap.providers[0].id).toBe('google-lyria')

    const planInput = {
      providerId: 'google-lyria',
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      brief: { summary: 'Soft twilight harbor piano', instrumental: true },
      budget: { maxTracks: 1, maxCost: { currency: 'USD', amountMicros: 100_000 }, allowUnknownCost: false },
    }
    const stalePlan = await (await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs/plan`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify(planInput),
    })).json()
    // Mutate catalog with a new entry to trigger stale revision rejection
    await writeFile(resolve(editorProject, 'adv/assets.json'), JSON.stringify({
      schemaVersion: 2,
      id: 'music-host-assets',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [{
        id: 'audio_019d137e-7abc-7000-8000-000000009999',
        type: 'audio',
        kind: 'sfx',
        path: 'sfx/click.wav',
        sha256: '0'.repeat(64),
        bytes: 12,
        mimeType: 'audio/wav',
      }],
    }, null, 2))
    const staleRes = await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs/enqueue`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({ planId: stalePlan.plan.id, planHash: stalePlan.planHash }),
    })
    expect(staleRes.status).toBe(400)
    expect((await staleRes.json()).error).toBe('MUSIC_JOB_REVIEW_STALE')

    // Re-plan cleanly and run
    const freshPlan = await (await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs/plan`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify(planInput),
    })).json()
    const enqueued = await (await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs/enqueue`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({ planId: freshPlan.plan.id, planHash: freshPlan.planHash }),
    })).json()
    const completed = await (await fetch(`${editorOrigin}/__advjs/api/audio/music-jobs/command`, {
      method: 'POST',
      headers: editorHeaders,
      body: JSON.stringify({ jobId: enqueued.id, action: 'run' }),
    })).json()
    expect(completed.status).toBe('committed')
    expect(completed.sha256).toBe(wavSha)

    const editorManifest = JSON.parse(await readFile(resolve(editorProject, 'adv/assets.json'), 'utf8'))
    const editorAsset = editorManifest.assets.find((item: { id: string }) => item.id === completed.assetId)
    expect(editorAsset.music.source.type).toBe('provider-ai')
    expect(editorAsset.music.source.providerId).toBe('google-lyria')
    expect(editorAsset.music.review.status).toBe('pending')
    expect((projectRuntimeAudioAsset(editorAsset) as unknown as Record<string, unknown>).music).toBeUndefined()

    // 2. Hosted Studio Audio Service
    const service = await createStudioVoiceService({
      port: 0,
      stateDirectory: resolve(storeDir, 'hosted'),
      allowedOrigins: ['http://localhost:5173'],
      authenticate: async token => token === 'valid-session' ? { accountId: 'acc-hosted' } : undefined,
      projects: [{ accountId: 'acc-hosted', projectId: 'proj-hosted', root: hostedProject, config: musicConfig }],
    })
    const { url: hostedOrigin } = await service.start()
    cleanups.push(() => service.stop())
    const hostedHeaders = { 'authorization': 'Bearer valid-session', 'content-type': 'application/json' }
    const base = `${hostedOrigin}/v1/audio/projects/proj-hosted/music-jobs`

    const hostedSnap = await (await fetch(base, { headers: hostedHeaders })).json()
    expect(hostedSnap.configured).toBe(true)
    expect(hostedSnap.accountId).toBe('acc-hosted')
    expect(hostedSnap.projectId).toBe('proj-hosted')

    const hPlan = await (await fetch(`${base}/plan`, { method: 'POST', headers: hostedHeaders, body: JSON.stringify(planInput) })).json()
    expect(hPlan.error, JSON.stringify(hPlan)).toBeUndefined()
    const hEnq = await (await fetch(`${base}/enqueue`, { method: 'POST', headers: hostedHeaders, body: JSON.stringify({ planId: hPlan.plan.id, planHash: hPlan.planHash }) })).json()
    expect(hEnq.error, JSON.stringify(hEnq)).toBeUndefined()
    const hDone = await (await fetch(`${base}/command`, { method: 'POST', headers: hostedHeaders, body: JSON.stringify({ jobId: hEnq.id, action: 'run' }) })).json()
    expect(hDone.status, JSON.stringify(hDone)).toBe('committed')

    const receiptsPayload = await (await fetch(`${base}/${hDone.id}/receipts`, { headers: hostedHeaders })).json()
    expect(receiptsPayload.receipts).toHaveLength(1)
    const receipt = receiptsPayload.receipts[0]
    expect(receipt.sha256).toBe(wavSha)

    const mediaRes = await fetch(`${hostedOrigin}${receipt.mediaUrl}`, { headers: { authorization: 'Bearer valid-session' } })
    expect(mediaRes.status).toBe(200)
    expect(mediaRes.headers.get('x-advjs-sha256')).toBe(wavSha)
    const downloaded = Buffer.from(await mediaRes.arrayBuffer())
    expect(downloaded).toEqual(wav)
  })
})
