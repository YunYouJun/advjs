import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { saveKey } from '../src/save'

function action(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
function progress(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), saveKey)
}

test('loads narrative on demand and gives keyboard control back to the map', async ({ page }) => {
  const scripts: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'script')
      scripts.push(new URL(request.url()).pathname)
  })
  await page.goto('/')
  const canvas = page.locator('#world')
  await expect(canvas).toBeFocused()
  expect(scripts).toHaveLength(1)
  await page.keyboard.press('e')
  await expect(page.getByRole('dialog')).toContainText('邮船')
  expect(scripts.some(path => path.includes('/quest-'))).toBe(true)
  expect(scripts.some(path => path.includes('/harbor.adv-'))).toBe(true)
  await expect(canvas).not.toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  const later = action(page, '我先逛一会儿')
  await expect(later).toBeVisible()
  const saved = await progress(page)
  expect(saved.story.state.status).toBe('waiting-choice')
  await page.reload()
  await later.click()
  await action(page, '继续').click()
  await expect(canvas).toBeFocused()
  expect((await progress(page)).position).toEqual(saved.position)
  await page.keyboard.press('d')
  await expect.poll(async () => (await progress(page)).position.x).toBeGreaterThan(saved.position.x)
  await action(page, '前往邮局').click()
  await action(page, '与阿汐交谈').click()
  await expect(page.getByRole('dialog')).toContainText('邮船')
  await page.keyboard.press('Escape')
  await expect(canvas).toBeFocused()
  await expect.poll(async () => (await progress(page)).story).toBeUndefined()
})

test('a native dialog close after reload releases the quest and restores input', async ({ page }) => {
  await page.goto('/')
  await action(page, '与阿汐交谈').click()
  await action(page, '继续').click()
  await expect(action(page, '交给我吧')).toBeVisible()
  await page.reload()
  await expect(action(page, '交给我吧')).toBeVisible()
  // Some browser close requests bypass the cancel event.
  await page.locator('#story').evaluate((dialog: HTMLDialogElement) => dialog.close())
  await expect(page.locator('#world')).toBeFocused()
  await expect.poll(async () => (await progress(page)).story).toBeUndefined()
  await page.keyboard.press('e')
  await expect(page.getByRole('dialog')).toContainText('邮船')
})

test.describe('touch exploration', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })

  for (const [destination, signal, outcome] of [
    ['前往灯塔', '点亮灯塔', '灯光'],
    ['前往雾钟', '敲响雾钟', '钟声'],
  ]) {
    test(`${destination} resumes the pending request and saves the ending`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto('/')
      for (const label of ['与阿汐交谈', '继续', '交给我吧', '继续'])
        await action(page, label).tap()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      const request = (await progress(page)).story.state.pendingActivity
      expect(request.type).toBe('harbor/signal')
      const target = await action(page, destination).elementHandle()
      await action(page, destination).tap()
      await expect(action(page, signal)).toBeVisible()
      expect(await target?.evaluate(el => el.isConnected && el.textContent)).toBe(signal)
      await expect.poll(async () => (await progress(page)).position.x).not.toBe(192)
      const moved = await progress(page)
      await page.reload()
      await expect(action(page, signal)).toBeInViewport()
      expect((await progress(page)).story.state.pendingActivity).toEqual(request)
      expect((await progress(page)).position).toEqual(moved.position)
      await action(page, signal).tap()
      await expect(page.getByRole('dialog')).toContainText(outcome)
      expect((await progress(page)).story.state.pendingActivity).toBeUndefined()

      await page.setViewportSize({ width: 844, height: 390 })
      await page.reload()
      await expect(page.getByRole('dialog')).toContainText(outcome)
      await expect(action(page, '继续')).toBeInViewport()
      await action(page, '继续').tap()
      await page.reload()
      await expect(page.getByRole('status')).toContainText('已靠岸')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await action(page, '重新开始').tap()
      await action(page, '取消').tap()
      await expect(page.getByRole('status')).toContainText('已靠岸')
      await action(page, '重新开始').tap()
      await page.getByRole('dialog').getByRole('button', { name: '重新开始' }).tap()
      await expect(action(page, '与阿汐交谈')).toBeVisible()
      expect((await progress(page)).signal).toBeNull()
      expect(errors).toEqual([])
    })
  }
})

test('invalid saves recover without trapping movement or replaying an activity', async ({ page }) => {
  await page.goto('/')
  await action(page, '与阿汐交谈').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.evaluate((key) => {
    const save = JSON.parse(localStorage.getItem(key)!)
    save.story.program.hash = 'old'
    save.position.x += 8
    localStorage.setItem(key, JSON.stringify(save))
  }, saveKey)
  // A different document is needed because the running host saves on pagehide.
  const second = await page.context().newPage()
  await second.goto('/')
  await expect(second.getByRole('alert')).toContainText('剧情进度已失效')
  await expect(second.locator('#world')).toBeFocused()
  await expect(action(second, '前往邮局')).toBeVisible()
  expect((await progress(second)).story).toBeUndefined()
  await second.close()
})

test('exploration and dialogue work even when local storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage is unavailable', 'SecurityError')
      },
    })
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('无法读取进度')
  for (const label of ['与阿汐交谈', '继续', '交给我吧', '继续', '前往雾钟', '敲响雾钟'])
    await action(page, label).click()
  await expect(page.getByRole('dialog')).toContainText('钟声')
  await action(page, '继续').click()
  await expect(page.getByRole('alert')).toContainText('无法保存进度')
  await expect(page.getByRole('status')).toContainText('已靠岸')
})
