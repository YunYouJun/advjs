/**
 * Run one native UI suite with a disposable account, without the private API
 * repository. This fixture only speaks the iOS SDK and character endpoints.
 * Use the real local Studio service for Web handoff and account isolation.
 */
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import process from 'node:process'
import { text } from 'node:stream/consumers'

const [command, ...args] = process.argv.slice(2)
if (!command)
  throw new Error('Pass a native test command to character-library-fixture.mjs')

const author = { sub: 'local-studio-author', name: 'Test Author' }
const redirect = 'org.advjs.studio:/oauth/callback'
const token = randomUUID()
const challenges = new Map()
const files = new Map()
function save(id, name, source) {
  const file = { id, name, source, revision: randomUUID(), updatedAt: new Date().toISOString() }
  files.set(id, file)
  return file
}
save('web-tide', '晚潮', '---\nid: web-tide\nname: 晚潮\ncustom: { season: spring }\n---\n\n## 随笔\n\n渡口的信。\n')
// Match the Web tests: the library already contains a second character
// in this account before the handoff. Loading and retry each show just one cell.
save('mei', '梅子', '---\nid: mei\nname: 梅子\n---\n')

async function handle(request, response, origin) {
  const { pathname, searchParams } = new URL(request.url, origin)
  function reply(status, value = {}) {
    process.stderr.write(`${request.method} ${pathname} ${status}\n`)
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    response.end(JSON.stringify(value))
  }

  if (pathname === '/api/auth/oauth2/authorize') {
    const state = searchParams.get('state')
    const challenge = searchParams.get('code_challenge')
    if (!state || !challenge || searchParams.get('client_id') !== 'advjs-studio-ios'
      || searchParams.get('redirect_uri') !== redirect || searchParams.get('code_challenge_method') !== 'S256') {
      return reply(400)
    }
    const code = randomUUID()
    challenges.set(code, challenge)
    const location = new URL(redirect)
    location.search = new URLSearchParams({ state, code, iss: `${origin}/api/auth` }).toString()
    response.setHeader('Location', location.href)
    return reply(302)
  }
  if (pathname === '/api/auth/oauth2/token' && request.method === 'POST') {
    const form = new URLSearchParams(await text(request))
    const code = form.get('code')
    const expected = challenges.get(code)
    challenges.delete(code)
    if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== expected)
      return reply(400)
    return reply(200, { access_token: token, refresh_token: randomUUID(), token_type: 'Bearer', expires_in: 3600 })
  }
  if (pathname === '/api/auth/oauth2/revoke')
    return reply(200)
  if (request.headers.authorization !== `Bearer ${token}`)
    return reply(401)
  if (pathname === '/api/auth/oauth2/userinfo')
    return reply(200, author)
  if (pathname === '/v1/advjs/library')
    return reply(200, { uid: author.sub })
  if (pathname === '/v1/advjs/characters') {
    const characters = Array.from(files.values(), ({ id, name, revision, updatedAt }) => ({ id, name, revision, updatedAt }))
    return reply(200, { characters })
  }
  const id = pathname.match(/^\/v1\/advjs\/characters\/(web-tide|ye-qing|mei)$/u)?.[1]
  if (!id)
    return reply(404)
  const existing = files.get(id)
  if (request.method === 'GET' && existing)
    return reply(200, existing)
  if (request.method === 'PUT') {
    const { name, source, expectedRevision } = JSON.parse(await text(request))
    if (expectedRevision !== (existing?.revision ?? null))
      return reply(409)
    return reply(200, save(id, name, source))
  }
  return reply(404)
}

const server = createServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`
server.on('request', (request, response) => {
  handle(request, response, origin).catch(() => {
    response.writeHead(400).end()
  })
})
try {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ADVJS_STUDIO_API_ORIGIN: origin, TEST_RUNNER_ADVJS_STUDIO_API_ORIGIN: origin },
  })
  const [code] = await once(child, 'exit')
  process.exitCode = code ?? 1
  if (code === 0 && !files.get('web-tide').name.endsWith(' Tide'))
    throw new Error('No native character update received. Check the selected tests and test runner environment.')
}
finally {
  server.close()
}
