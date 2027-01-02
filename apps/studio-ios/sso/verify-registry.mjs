/* eslint-disable no-console -- CLI check: reports PASS lines to stdout. */
// Verifies the live YunleFun OAuth 2.0 / PKCE metadata, JWKS, Studio API auth gate,
// and fail-closed authorization parameter checks for advjs-studio-ios / advjs-studio-web.
// Read-only: never signs in or issues authorization codes/tokens.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import process from 'node:process'

const issuer = 'https://auth.yunle.fun/api/auth'
const apiOrigin = 'https://api.yunle.fun'
const resource = 'https://advjs-api.yunle.fun'
const webRedirect = 'https://studio.advjs.org/auth/callback'
const iosRedirect = 'org.advjs.studio:/oauth/callback'

function authorizeUrl(params) {
  const url = new URL(`${issuer}/oauth2/authorize`)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined)
      url.searchParams.set(key, value)
  }
  return url
}

async function main() {
  const discoveryRes = await fetch(`${issuer}/.well-known/openid-configuration`, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  assert.equal(discoveryRes.status, 200, 'OIDC discovery: HTTP 200')
  const discovery = await discoveryRes.json()
  assert.equal(discovery.issuer, issuer, 'OIDC discovery: issuer')
  assert.equal(discovery.authorization_endpoint, `${issuer}/oauth2/authorize`, 'OIDC discovery: authorization_endpoint')
  assert.equal(discovery.token_endpoint, `${issuer}/oauth2/token`, 'OIDC discovery: token_endpoint')
  assert.equal(discovery.authorization_response_iss_parameter_supported, true, 'OIDC discovery: iss response parameter')
  assert.ok(discovery.code_challenge_methods_supported?.includes('S256'), 'OIDC discovery: S256 PKCE')
  assert.ok(discovery.grant_types_supported?.includes('authorization_code'), 'OIDC discovery: authorization_code')
  assert.ok(discovery.grant_types_supported?.includes('refresh_token'), 'OIDC discovery: refresh_token')
  console.log('PASS OIDC discovery metadata')

  const jwksRes = await fetch(discovery.jwks_uri, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  assert.equal(jwksRes.status, 200, 'JWKS: HTTP 200')
  const jwks = await jwksRes.json()
  assert.ok(Array.isArray(jwks.keys) && jwks.keys.some(key => key.alg === 'EdDSA'), 'JWKS: contains EdDSA signing key')
  console.log('PASS JWKS EdDSA key')

  for (const path of ['/v1/advjs/library', '/v1/advjs/characters']) {
    const res = await fetch(`${apiOrigin}${path}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(res.status, 401, `${path}: unauthenticated must return 401`)
    assert.match(res.headers.get('cache-control') || '', /no-store/, `${path}: no-store`)
    const data = await res.json()
    assert.equal(data.error, 'unauthorized', `${path}: error payload`)
    console.log(`PASS ${apiOrigin}${path}: HTTP 401 (origin=${res.headers.get('x-yunle-api-origin') || 'unknown'})`)
  }

  const base = {
    client_id: 'advjs-studio-ios',
    response_type: 'code',
    redirect_uri: iosRedirect,
    scope: 'openid profile offline_access',
    state: randomBytes(16).toString('base64url'),
    nonce: randomBytes(16).toString('base64url'),
    code_challenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
    code_challenge_method: 'S256',
    resource,
    prompt: 'login consent',
  }

  const cases = [
    ['ios registered redirect + pkce', {}, 200],
    ['web registered redirect + pkce', { client_id: 'advjs-studio-web', redirect_uri: webRedirect, prompt: undefined }, 200],
    ['unregistered redirect', { redirect_uri: 'https://example.com/callback' }, 400],
    ['missing PKCE', { code_challenge: undefined, code_challenge_method: undefined }, 400],
    ['wrong resource', { resource: 'https://example.com' }, 400],
    ['unregistered client', { client_id: 'nonexistent-client' }, 400],
  ]

  for (const [name, overrides, expectedStatus] of cases) {
    const res = await fetch(authorizeUrl({ ...base, ...overrides }), {
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(res.status, expectedStatus, `${name}: expected HTTP ${expectedStatus}, got ${res.status}`)
    const location = res.headers.get('location') || ''
    assert.ok(!location.includes('code='), `${name}: must never issue authorization code`)
    if (expectedStatus >= 400) {
      const data = await res.json()
      assert.equal(data.error, 'invalid_request', `${name}: error code`)
    }
    console.log(`PASS ${name}: HTTP ${res.status}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
