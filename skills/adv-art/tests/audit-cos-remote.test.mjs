import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { it } from 'vitest'
import { auditCosRemote } from '../scripts/audit-cos-remote.mjs'

async function withPublicImage(run) {
  const bytes = Buffer.from('remote image bytes')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const objectKey = `games/example/v1/backgrounds/room.${sha256.slice(0, 12)}.webp`
  const exposeHeaders = [
    'Cache-Control',
    'Content-Length',
    'Content-Type',
    'ETag',
    'x-cos-meta-advjs-id',
    'x-cos-meta-sha256',
  ]
  const cache = new Map()
  const requests = []
  let vary = true
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const cors = Boolean(request.headers.origin)
    const key = vary ? request.url + String(cors) : request.url
    if (!cache.has(key))
      cache.set(key, cors)
    if (url.search)
      requests.push([url.search, cors])
    if (url.pathname !== `/${objectKey}`) {
      response.writeHead(404).end()
      return
    }
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD')
    response.setHeader('Vary', 'Origin')
    if (cache.get(key))
      response.setHeader('Access-Control-Expose-Headers', exposeHeaders.join(', '))
    response.setHeader('Cache-Control', 'immutable, public, max-age=31536000')
    response.setHeader('Content-Length', request.method === 'OPTIONS' ? 0 : bytes.length)
    response.setHeader('Content-Type', 'image/webp')
    response.setHeader('ETag', 'fixture')
    response.setHeader('x-cos-meta-advjs-id', 'background/room')
    response.setHeader('x-cos-meta-advjs-schema', '2')
    response.setHeader('x-cos-meta-sha256', sha256)
    response.writeHead(200)
    response.end(request.method === 'HEAD' || request.method === 'OPTIONS' ? undefined : bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address()
    assert(address && typeof address === 'object')
    const plan = {
      publicBaseUrl: `http://127.0.0.1:${address.port}/`,
      policy: {
        cors: {
          allowedMethods: ['GET', 'HEAD'],
          exposeHeaders,
        },
      },
      objects: [{
        id: 'background/room',
        objectKey,
        bytes: bytes.length,
        sha256,
        headers: {
          'Content-Type': 'image/webp',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      }],
    }

    await run({
      plan,
      requests,
      ignoreVary() {
        vary = false
      },
    })
  }
  finally {
    await new Promise(resolve => server.close(resolve))
  }
}

it('verifies remote bytes, metadata, cache semantics, and GET/HEAD CORS', async () => {
  await withPublicImage(async ({ plan, requests }) => {
    assert.deepEqual(await auditCosRemote(plan, {
      concurrency: 1,
      origin: 'https://demo.advjs.org',
      timeoutMs: 2_000,
    }), {
      objectCount: 1,
      schemaVersions: { 2: 1 },
      errors: [],
    })
    assert.deepEqual(requests, [])
  })
})

it('checks both cache fill orders and catches a cache that ignores Vary', async () => {
  await withPublicImage(async ({ plan, requests, ignoreVary }) => {
    const options = { checkCacheVariants: true, timeoutMs: 2_000 }
    const result = await auditCosRemote(plan, options)
    assert.deepEqual(result.errors, [])
    assert.equal(result.objectCount, 1)
    assert.equal(result.cacheVariantSample, 'background/room')
    assert.deepEqual(requests.map(([, cors]) => cors), [false, true, true, true, false, true])
    const keys = requests.map(([key]) => key)
    assert.equal(new Set(keys.slice(0, 3)).size, 1)
    assert.equal(new Set(keys.slice(3)).size, 1)
    assert.notEqual(keys[0], keys[3])

    ignoreVary()
    const mixed = await auditCosRemote(plan, options)
    assert(mixed.errors.some(error => error.includes('plain-first') && error.includes('Access-Control-Expose-Headers')))
    assert.notEqual(requests[6][0], keys[0])
  })
})
