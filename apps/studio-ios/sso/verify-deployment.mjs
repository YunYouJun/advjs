/* eslint-disable no-console -- CLI check: reports PASS lines to stdout. */
// Checks the files studio.advjs.org must serve for Web and native sign-in.
// Read-only: never signs in, issues codes or touches credentials.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import process from 'node:process'

const origin = 'https://studio.advjs.org'
const publicDir = new URL('../../studio/public/', import.meta.url)

async function fetchOk(path, contentType) {
  const response = await fetch(new URL(path, origin), { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
  assert.equal(response.status, 200, `${path}: HTTPS 200 without redirects`)
  assert.match(response.headers.get('content-type') || '', contentType, `${path}: MIME type`)
  return response
}

async function main() {
  // Exact byte checks for static public assets shared with iOS.
  for (const [path, file, contentType] of [
    ['/.well-known/apple-app-site-association', '.well-known/apple-app-site-association', /^application\/json/],
    ['/favicon.png', 'favicon.png', /^image\/png/],
  ]) {
    const response = await fetchOk(path, contentType)
    const actual = Buffer.from(await response.arrayBuffer())
    const expected = await readFile(new URL(file, publicDir))
    assert.deepEqual(actual, expected, `${path}: deployed bytes match source`)
    console.log(`PASS ${origin}${path}`)
  }

  // The Vite-built Web/native callback entry must stay uncached, framed-denied and CSP-restricted.
  const callback = await fetchOk('/auth/callback', /^text\/html/)
  assert.equal(callback.headers.get('cache-control'), 'no-store', '/auth/callback: no caching')
  assert.equal(callback.headers.get('referrer-policy'), 'no-referrer', '/auth/callback: no referrer')
  assert.equal(callback.headers.get('x-robots-tag'), 'noindex, nofollow', '/auth/callback: no indexing')
  assert.equal(callback.headers.get('x-frame-options'), 'DENY', '/auth/callback: frame protection')
  assert.equal(callback.headers.get('x-content-type-options'), 'nosniff', '/auth/callback: nosniff')
  const csp = callback.headers.get('content-security-policy') || ''
  assert.match(csp, /connect-src\s+https:\/\/auth\.yunle\.fun\b/, '/auth/callback: CSP connect-src')
  assert.match(csp, /frame-ancestors\s+'none'/, '/auth/callback: CSP frame-ancestors')
  const html = await callback.text()
  assert.match(html, /返回 ADV\.JS Studio/, '/auth/callback: native return fallback copy')
  console.log(`PASS ${origin}/auth/callback (headers + CSP)`)

  const scriptMatch = html.match(/src="(\/assets\/callback-[^"]+\.js)"/)
  const styleMatch = html.match(/href="(\/assets\/callback-[^"]+\.css)"/)
  assert.ok(scriptMatch, '/auth/callback: references hashed callback JS chunk')
  assert.ok(styleMatch, '/auth/callback: references hashed callback CSS chunk')
  const jsResponse = await fetchOk(scriptMatch[1], /(?:text|application)\/javascript/)
  assert.ok((await jsResponse.text()).length > 0, `${scriptMatch[1]}: non-empty`)
  console.log(`PASS ${origin}${scriptMatch[1]}`)
  const cssResponse = await fetchOk(styleMatch[1], /^text\/css/)
  assert.ok((await cssResponse.text()).length > 0, `${styleMatch[1]}: non-empty`)
  console.log(`PASS ${origin}${styleMatch[1]}`)

  // Service Worker must never intercept the auth callback or AASA.
  const swResponse = await fetchOk('/sw.js', /(?:text|application)\/javascript/)
  const swText = await swResponse.text()
  assert.match(swText, /\\\/auth\\\/callback/, '/sw.js: excludes /auth/callback from navigation fallback')
  assert.match(swText, /\\\/\\\.well-known\\\//, '/sw.js: excludes /.well-known/ from navigation fallback')
  console.log(`PASS ${origin}/sw.js (denylist)`)

  // iOS reads the association through Apple's CDN in production builds.
  if (process.argv.includes('--apple-cdn')) {
    const response = await fetch('https://app-site-association.cdn-apple.com/a/v1/studio.advjs.org', {
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(response.status, 200, `Apple CDN: ${response.headers.get('apple-failure-reason') || response.status}`)
    const expected = JSON.parse(await readFile(new URL('.well-known/apple-app-site-association', publicDir), 'utf8'))
    assert.deepEqual(await response.json(), expected, 'Apple CDN: association matches source')
    console.log('PASS Apple CDN association')
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
