import type { FrameLocator, Locator, Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'

const base = process.env.ADV_TEST_GAME_URL || 'http://localhost:3333'

async function capture(page: Page, name: string) {
  const directory = process.env.ADVJS_PLAYER_SCREENSHOTS
  if (!directory)
    return
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
}

async function advance(current: Locator, next: Locator) {
  await current.click()
  if (!await next.waitFor({ state: 'visible', timeout: 500 }).then(() => true, () => false))
    await current.click()
  await expect(next).toBeVisible()
}

async function openStory(game: Page | FrameLocator) {
  const first = game.locator('.adv-dialog-box').filter({ hasText: '哈喽，我是小云' })
  await advance(game.locator('.adv-black'), first)
  await expect(first.locator('.typed-cursor')).toBeVisible()
  return first
}

test.use({ locale: 'zh-CN', reducedMotion: 'reduce' })

test('independent preview plays a cross-chapter route and keeps quick saves in memory', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400 && response.request().resourceType() === 'image')
      errors.push(response.url())
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('advjs:records:quick', 'player-slot'))
  await page.goto(`${base}/#/preview`)
  const first = await openStory(page)
  await capture(page, 'standalone-phone')
  await page.locator('.quick-save-button').first().click()
  await expect(page.locator('.quick-save-feedback')).toContainText('已快速存档')
  const dialog = page.locator('.adv-dialog-box')
  await first.click()
  await advance(dialog.filter({ hasText: '欢迎来到' }), page.getByRole('button', { name: '直接开始' }))
  await page.getByRole('button', { name: '直接开始' }).click()
  const narration = page.locator('.adv-black')
  await advance(dialog.filter({ hasText: '最小项目' }), narration)
  const letter = page.getByRole('button', { name: '打开窗边的来信' })
  await advance(narration, letter)
  await letter.click()
  await expect(narration).toContainText('信纸没有署名')
  await page.locator('.quick-save-button').nth(1).click()
  await expect(first).toBeVisible()
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('advjs:records:')))).toEqual([['advjs:records:quick', 'player-slot']])
  expect(errors).toEqual([])
})

test('the embed shares no keyboard handlers with its host and resizes without resetting playback', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto(`${base}/?source=host#/embed`)
  const frame = page.frameLocator('iframe')
  const first = await openStory(frame)
  await capture(page, 'embedded-desktop')
  const snippet = page.getByRole('textbox', { name: '嵌入代码' })
  await expect(snippet).toHaveValue(/\/#\/preview"/)
  expect(await snippet.inputValue()).not.toContain('source=host')
  await expect(page.getByRole('link', { name: '独立试玩' })).toHaveAttribute('href', `${base}/#/preview`)
  await page.getByRole('button', { name: '复制嵌入代码' }).click()
  await expect(page.locator('output')).toContainText(/已复制|手动复制/)
  await snippet.press('Space')
  await snippet.press('Enter')
  await expect(first).toBeVisible()
  await page.getByRole('button', { name: '手机' }).click()
  await expect(page.locator('iframe')).toHaveCSS('width', '390px')
  await expect(first).toBeVisible()
  await capture(page, 'embedded-phone-width')
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(page.locator('iframe')).toHaveCSS('width', '320px')
  await expect(first).toBeVisible()
  expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await capture(page, 'embedded-mobile')
  // The host textbox owns focus until the player clicks inside the frame.
  await first.click()
  await expect(frame.locator('.adv-dialog-box')).toContainText('欢迎来到')
  await expect(frame.locator('.typed-cursor')).toBeVisible()
  const body = frame.locator('.dialog-content')
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
  if (await body.evaluate(el => el.clientHeight < el.scrollHeight - 1)) {
    await page.keyboard.press('Space')
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  }
  await page.keyboard.press('Space')
  await expect(frame.getByRole('button', { name: '直接开始' })).toBeVisible()
})

test('the copied iframe plays from a different origin with no ADV.JS scripts in the host', async ({ page }) => {
  await page.goto(`${base}/#/embed`)
  const html = await page.getByRole('textbox', { name: '嵌入代码' }).inputValue()
  const host = createServer((_, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(`<!doctype html><html lang="zh-CN"><title>Host</title><textarea></textarea>${html}</html>`)
  })
  await new Promise<void>((resolve, reject) => host.once('error', reject).listen(0, '127.0.0.1', resolve))
  try {
    const address = host.address()
    if (!address || typeof address === 'string')
      throw new Error('Missing host address')
    await page.goto(`http://127.0.0.1:${address.port}/`)
    const first = await openStory(page.frameLocator('iframe'))
    await page.locator('textarea').fill('host')
    await page.keyboard.press('Space')
    await expect(page.locator('textarea')).toHaveValue('host ')
    await expect(first).toBeVisible()
  }
  finally {
    host.close()
  }
})
