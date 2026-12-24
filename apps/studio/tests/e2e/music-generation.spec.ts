import { Buffer } from 'node:buffer'
import { createHash, randomBytes } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createLocalVoiceServiceOptions, createStudioVoiceService } from 'advjs/node'
import { createGoogleLyriaMusicProvider } from '../../../../plugins/plugin-google-lyria/src'
import { createEditorVoiceDesignFixture } from '../../../../tests/fixtures/audio/editor-voice-design'

function makePlayableWav(durationSeconds = 0.6, sampleRate = 24000): Buffer {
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
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000)
    buffer.writeInt16LE(sample, 44 + i * 2)
  }
  return buffer
}

async function startMockMusicHost(projectId: string, origin: string) {
  const wav = makePlayableWav()
  const sha256 = createHash('sha256').update(wav).digest('hex')
  const fixture = await createEditorVoiceDesignFixture()
  const catalogPath = join(fixture.root, 'adv/assets.json')
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'))
  catalog.assets = []
  await writeFile(catalogPath, JSON.stringify(catalog))
  fixture.provider.doctor = async () => ({ provider: fixture.provider.id, supported: true, ready: true, checks: [] })

  const lyria = createServer((req, res) => {
    if (req.url === '/v1beta/interactions' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'int_studio_e2e_1',
        model_output: {
          steps: [{ content: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }] }],
        },
      }))
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>(done => lyria.listen(0, '127.0.0.1', done))
  const lyriaPort = (lyria.address() as { port: number }).port
  const musicProvider = createGoogleLyriaMusicProvider({ apiKey: 'mock-e2e-key', baseURL: `http://127.0.0.1:${lyriaPort}` })
  const accessToken = randomBytes(32).toString('hex')
  const service = await createStudioVoiceService(createLocalVoiceServiceOptions({
    accessToken,
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    port: 0,
    stateDirectory: fixture.storeDirectory,
    allowedOrigins: [origin],
    projects: [{
      projectId,
      root: fixture.root,
      config: {
        ...fixture.config,
        authoring: {
          ...fixture.config.authoring,
          music: { defaultProvider: 'google-lyria', defaultModel: 'lyria-4', providers: [musicProvider] },
        },
      },
    }],
  }))
  const { url } = await service.start()
  return {
    url,
    accessToken,
    sha256,
    async close() {
      await service.stop()
      await new Promise<void>(done => lyria.close(() => done()))
      await rm(fixture.directory, { recursive: true, force: true })
    },
  }
}

test('pairs local music host, reviews cost, generates via mock Google Lyria, and imports pending master', async ({ page, baseURL }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto('/tabs/workspace')
  await page.getByText('立即体验', { exact: true }).first().click()
  await expect(page).toHaveURL(/\/tabs\/world$/u, { timeout: 30_000 })
  await page.goto('/tabs/workspace/audio')
  await page.getByRole('button', { name: '创建原生目录', exact: true }).click()
  await expect(page.getByTestId('audio-workspace').locator('.audio-library')).toBeVisible()

  const pairing = page.getByTestId('local-voice-connection')
  await expect(pairing).toBeVisible()
  const projectId = (await pairing.getByTestId('audio-local-project-id').textContent())!.trim()
  const host = await startMockMusicHost(projectId, baseURL!)

  try {
    await pairing.getByLabel('本地服务地址', { exact: true }).fill(host.url)
    await pairing.getByLabel('配对凭据', { exact: true }).fill(host.accessToken)
    await pairing.getByRole('button', { name: '连接本地服务', exact: true }).click()
    await expect(pairing.getByRole('status')).toHaveText(`已连接本机服务：${host.url}`)

    const generator = page.getByTestId('studio-music-gen')
    await generator.locator('summary').first().click()
    await generator.getByLabel('音乐创作说明', { exact: true }).fill('Harbor twilight theme')
    await generator.getByTestId('studio-music-gen-plan').click()
    await expect(generator.getByTestId('studio-music-gen-review')).toBeVisible()
    await generator.getByTestId('studio-music-gen-confirm').click()

    const card = page.locator('.audio-library__asset').filter({ hasText: 'Harbor twilight theme' })
    await expect(card).toBeVisible({ timeout: 20_000 })
    const review = card.getByTestId('music-review')
    await expect(review).toContainText('待试听审核')
    await expect(review.getByRole('button', { name: '审核通过', exact: true })).toBeDisabled()
    await expect(review.getByRole('button', { name: '绑定到章节', exact: true })).toBeDisabled()
    expect(errors).toEqual([])
  }
  finally {
    await host.close()
  }
})
