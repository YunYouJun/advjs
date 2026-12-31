import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { build } from 'vite'

type Probe = ReturnType<typeof import('./media-probe').probe>
declare global {
  interface Window {
    mediaFixture: typeof import('./media-probe')
    mediaProbe: Probe
  }
}

let bundle: string

test.beforeAll(async () => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@advjs/assets': fileURLToPath(new URL('../../../packages/assets/src/chapter.ts', import.meta.url)) } },
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL('./media-probe.ts', import.meta.url)), name: 'mediaFixture', formats: ['iife'] },
    },
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!('output' in output) || output.output[0]?.type !== 'chunk')
    throw new Error('Unable to compile chapter media fixture')
  bundle = output.output[0].code
})

test.beforeEach(async ({ page, browserName }) => {
  const variant = browserName === 'webkit' ? 'm4a' : 'webm'
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/probe')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><button>Unlock</button><canvas></canvas>' })
    if (url.pathname === '/media/voice')
      return route.fulfill({ path: fileURLToPath(new URL(`../audio/public/variants/voice.${variant}`, import.meta.url)), contentType: variant === 'm4a' ? 'audio/mp4' : 'audio/webm' })
    if (url.pathname.endsWith('.webp')) {
      const file = url.pathname.endsWith('actor.webp') ? 'afternoon' : 'dawn'
      return route.fulfill({ path: fileURLToPath(new URL(`../../../examples/2d-rpg/src/assets/${file}.webp`, import.meta.url)), contentType: 'image/webp' })
    }
    return route.abort()
  })
  await page.goto('/probe')
  await page.addScriptTag({ content: bundle })
})

test('decodes visible WebPs and reuses a real prefetched AudioBuffer without playing sound', async ({ page }, info) => {
  const requests: string[] = []
  page.on('request', r => requests.push(new URL(r.url()).pathname))
  await page.evaluate(() => {
    window.mediaProbe = window.mediaFixture.probe('/media/voice')
  })
  await page.getByRole('button').click()
  const blocked = await page.evaluate(() => window.mediaProbe.blocked())
  expect(blocked).toMatchObject({ skippedPredictions: 1, overBudget: true })
  expect(requests).toEqual(['/media/bay.webp'])
  await page.evaluate(() => window.mediaProbe.show())
  await expect.poll(() => page.evaluate(() => window.mediaProbe.stats().entries)).toBe(3)
  const ready = await page.evaluate(() => window.mediaProbe.stats())
  expect(ready.bytes).toBeGreaterThan(ready.pinnedBytes)
  expect(ready.overBudget).toBe(false)
  await page.evaluate(() => window.mediaProbe.useVoice())
  expect(requests.filter(url => url === '/media/voice')).toHaveLength(1)
  const final = await page.evaluate(() => window.mediaProbe.dispose())
  expect(final).toMatchObject({ pending: 0, entries: 0, bytes: 0, reserved: 0 })
  await info.attach('decoded-chapter-media', { body: JSON.stringify({ blocked, ready, final }), contentType: 'application/json' })
})

test('releases decoded images without retaining fallback nodes or requesting the page again', async ({ page, browserName }) => {
  const client = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
  const requests: string[] = []
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  const nodes: number[] = []
  for (let pass = 0; pass < 2; pass++) {
    const result = await page.evaluate(async () => {
      const stats = await window.mediaFixture.replaceImages()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return stats
    })
    expect(result).toMatchObject({ bytes: 0, pending: 0, entries: 0 })
    if (client) {
      await client.send('HeapProfiler.collectGarbage')
      nodes.push((await client.send('Memory.getDOMCounters')).nodes)
    }
  }
  expect(requests).toEqual(Array.from({ length: 16 }, (_, i) => `/media/room-${i % 8}.webp`))
  if (client) {
    expect(nodes[1]).toBeLessThanOrEqual(nodes[0] + 4)
    await client.detach()
  }
})

test('renders only the active Pixi scene and actor, evicts private textures and preserves the canvas', async ({ page }, info) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('.webp'))
      requests.push(new URL(r.url()).pathname)
  })
  const result = await page.evaluate(() => window.mediaFixture.render())
  expect(requests).toEqual(['/media/bay.webp', '/media/actor.webp', '/media/library.webp'])
  expect(result.initial.entries).toBe(0)
  expect(result.actors).toBe(1)
  expect(result.rendered).toBe(true)
  expect(result.screen.every(value => value > 0)).toBe(true)
  expect(result.first.entries).toBe(2)
  expect(result.ready.entries).toBe(1)
  expect(result.released && result.disposed).toBe(true)
  expect(result.final).toMatchObject({ pending: 0, entries: 0, bytes: 0, reserved: 0 })
  await expect(page.locator('canvas')).toHaveCount(1)
  await info.attach('pixi-chapter-media', { body: JSON.stringify(result), contentType: 'application/json' })
})
