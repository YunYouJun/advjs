import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { offlineArt } from '../story-art'

const gameKey = 'advjs:settings:game:v1:star-letter'

test.beforeEach(async ({ context, baseURL }) => {
  await offlineArt(context, baseURL!)
})

async function saveData(page: Page) {
  return page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('advjs:star-letter:'))))
}

async function openTicket(page: Page, id: 'choice' | 'activity' | 'home' | 'tomorrow') {
  const raw = await readFile(new URL(`./tickets/${id}.json`, import.meta.url), 'utf8')
  await page.goto('/')
  await page.evaluate(value => localStorage.setItem('advjs:star-letter:1', value), raw)
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.locator('nav')).toBeVisible()
}

test('defers dialogs and translations, changes language at a choice and reloads with no artwork', async ({ page }) => {
  const files: string[] = []
  page.on('request', r => files.push(new URL(r.url()).pathname))
  await page.setViewportSize({ width: 320, height: 620 })
  await openTicket(page, 'choice')
  await expect(page.getByRole('button', { name: '在旧书店下车' })).toBeVisible()
  expect(files.filter(f => /(?:Album|ReadingSettings|TicketDesk|\.en|\/en)-/.test(f))).toEqual([])
  const original = await saveData(page)
  const previous = await page.locator('.options').evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize))
  await page.getByRole('button', { name: '设置' }).click()
  await page.getByLabel('正文字号').selectOption('large')
  await page.getByLabel('载入插画').uncheck()
  await page.getByLabel('语言').selectOption('en')
  const dialog = page.getByRole('dialog', { name: 'Reading settings' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: 'Get off at the old bookshop' })).toBeVisible()
  await expect(page.locator('.portrait,.art')).toHaveCount(0)
  expect(await page.locator('.options').evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(previous)
  expect(await saveData(page)).toEqual(original)
  expect(files.filter(f => f.includes('.en-'))).toHaveLength(1)
  expect(files.find(f => f.includes('.en-'))).toContain('/tram.en-')
  files.length = 0
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Get off at the old bookshop' }).click()
  await expect(page.locator('.line')).toContainText('bookseller')
  expect(files.filter(f => f.endsWith('.webp'))).toEqual([])
  await page.getByRole('button', { name: 'Settings' }).click()
  await dialog.getByRole('button', { name: 'Reset settings' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.line')).toContainText('书店老板')
  await expect(page.locator('.art')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), gameKey)).toBe('{}')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('tracks only completed stops, keeps the hidden stamp secret and fetches the requested print on demand', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const images: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('.webp'))
      images.push(r.url())
  })
  await openTicket(page, 'tomorrow')
  await page.getByRole('button', { name: '回到封面' }).click()
  const original = await saveData(page)
  await page.getByRole('button', { name: '旅程册' }).click()
  const album = page.getByRole('dialog', { name: '旅程册' })
  await expect(album).toContainText('7 / 8')
  await expect(album).not.toContainText('欢迎回来')
  await expect(album.getByRole('button', { name: /未收集/ })).toBeDisabled()
  expect(images.every(url => url.includes('/tram/'))).toBe(true)
  await album.getByRole('button', { name: /星海观测站/ }).click()
  const image = album.getByRole('img', { name: '星海观测站' })
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  expect(images.filter(url => !url.includes('/tram/'))).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(album).toHaveCount(0)
  await expect(page.locator('.portrait')).toBeVisible()
  expect(await saveData(page)).toEqual(original)
  await page.reload()
  await page.getByRole('button', { name: '旅程册' }).click()
  await expect(album).toContainText('7 / 8')
  await album.getByRole('button', { name: '关闭' }).click()
  const raw = await readFile(new URL('./tickets/home.json', import.meta.url), 'utf8')
  await page.getByRole('button', { name: '我的车票' }).click()
  await page.getByLabel('备份文件').setInputFiles({ name: 'ticket.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  await page.getByRole('button', { name: '回到封面' }).click()
  await page.getByRole('button', { name: '旅程册' }).click()
  await expect(album).toContainText('8 / 8')
  await expect(album.getByRole('button', { name: /欢迎回来/ })).toBeEnabled()
})

test('falls back to the original language during an interrupted pack request and retries without moving the dial', async ({ page }) => {
  await openTicket(page, 'activity')
  const before = await saveData(page)
  await page.getByRole('slider').press('End')
  await page.route('**/scifi.en-*.js', route => route.abort(), { times: 1 })
  await page.getByRole('button', { name: '设置' }).click()
  await page.getByLabel('语言').selectOption('en')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /译文暂不可用|Translation unavailable/ }).click()
  await expect(page.getByRole('slider', { name: 'Tune to Channel 7' })).toHaveValue('9')
  expect(await saveData(page)).toEqual(before)
  await page.getByRole('slider').press('ArrowLeft')
  await page.getByRole('slider').press('ArrowLeft')
  await page.getByRole('button', { name: /Send reading/ }).click()
  await expect(page.locator('.line')).toContainText('Through the static')
})

test('keeps both ticket actions on screen at 320px with English labels and a current save', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openTicket(page, 'home')
  await page.getByRole('button', { name: '设置' }).click()
  await page.getByLabel('语言').selectOption('en')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Return to title' }).click()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeInViewport({ ratio: 0.999999 })
  await page.getByRole('button', { name: 'Tickets' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true)
  await expect(dialog.getByRole('button', { name: 'Open' }).first()).toBeInViewport({ ratio: 0.999999 })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Tickets' })).toBeFocused()
})

test('never applies an old translation when the player switches back during a delayed download', async ({ page }) => {
  await openTicket(page, 'choice')
  const original = await saveData(page)
  const blocked = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/tram.en-*.js', async (route) => {
    blocked.resolve()
    await release.promise
    await route.continue()
  })
  await page.getByRole('button', { name: '设置' }).click()
  await page.getByLabel('语言').selectOption('en')
  await blocked.promise
  await page.getByLabel('语言').selectOption('zh-CN')
  const response = page.waitForResponse('**/tram.en-*.js')
  release.resolve()
  await (await response).finished()
  await page.keyboard.press('Escape')
  await expect(page.locator('main')).toHaveAttribute('lang', 'zh-CN')
  await expect(page.getByRole('button', { name: '在旧书店下车' })).toBeVisible()
  expect(await saveData(page)).toEqual(original)
})
