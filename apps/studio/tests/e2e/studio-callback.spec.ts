import { readFileSync } from 'node:fs'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// Run against the built Pages entry and the local Studio account fixture only.
test.skip(process.env.ADVJS_STUDIO_LIBRARY_E2E !== '1', 'Requires the local Studio account fixture')

test.beforeEach(async ({ page, baseURL }) => {
  expect(baseURL).toBe('http://127.0.0.1:3455')
  const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')
  const csp = headers.split('/auth/callback*')[1]?.match(/Content-Security-Policy: (.*)/u)?.[1]
  if (!csp?.includes('connect-src https://auth.yunle.fun;'))
    throw new Error('Missing Pages callback policy')
  // Vite preview does not apply Cloudflare _headers. Only substitute the local issuer.
  await page.route('**/auth/callback*', async (route) => {
    const response = await route.fetch()
    expect(await response.text()).not.toMatch(/monaco-editor|data:text|legacy-entry/u)
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': csp.replace('https://auth.yunle.fun', 'http://127.0.0.1:4380') },
    })
  })
})

test('the Web callback completes PKCE, drops the query and restores the requested view', async ({ page }) => {
  await page.goto('/login?returnTo=/tabs/me')
  const callback = page.waitForResponse(r => new URL(r.url()).pathname === '/auth/callback' && r.request().isNavigationRequest())
  await page.locator('.login-submit').click()
  expect((await callback).status()).toBe(200)
  await expect(page).toHaveURL('/tabs/me')
  await expect(page.getByText('本地作者', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByText('本地作者', { exact: true }).first()).toBeVisible()
})

test('unmatched Web responses fail closed and native fragments never initiate exchange', async ({ page }) => {
  let exchanges = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/oauth2/token'))
      exchanges++
  })
  await page.goto('/auth/callback?code=unmatched&state=missing')
  await expect(page).toHaveURL('/login')
  await expect(page.locator('.login-error')).toBeVisible()
  await page.goto('/auth/callback#ylf_sso=native')
  await expect(page).toHaveURL('/auth/callback')
  await expect(page.getByText(/请回到 ADV.JS Studio App/u)).toBeVisible()
  expect(exchanges).toBe(0)
})
