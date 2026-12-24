import type { Page } from '@playwright/test'
import type { Signal } from '../src/map'
import { expect, test } from '@playwright/test'
import { approach } from '../src/map'
import { saveKey } from '../src/save'

function action(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
async function tap(page: Page, ...labels: string[]) {
  for (const label of labels)
    await action(page, label).tap()
}
function progress(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)!), saveKey)
}

// A completed v1 map has no runtime snapshot.
async function cleared(page: Page, signal: Signal) {
  await page.addInitScript(([key, value]) => {
    if (!localStorage.getItem(key))
      localStorage.setItem(key, value)
  }, [saveKey, JSON.stringify({ signal, position: approach[signal] })])
  await page.goto('/')
  await expect(action(page, '送信给小云')).toBeVisible()
}

test.describe('the window at Yunlefang', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })

  for (const signal of ['lamp', 'bell'] as const) {
    test(`delivers the ${signal} save to Xiaoyun and resumes the original letter`, async ({ page }) => {
      const errors: string[] = []
      const assets: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('request', request => assets.push(new URL(request.url()).pathname))
      const lamp = signal === 'lamp'
      await cleared(page, signal)
      expect(assets.some(path => path.endsWith('.webp') || path.includes('/mail-'))).toBe(false)
      await tap(page, '送信给小云')
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText(lamp ? '小灯' : '船舷')
      await expect(page.locator('#byline')).toHaveText('小云')
      await expect.poll(() => page.locator('#xiaoyun').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
      const text = (await page.locator('#passage').boundingBox())!
      await page.touchscreen.tap(text.x + text.width / 2, text.y + text.height / 2)
      await expect(dialog).toContainText('请交给今天第一次来到这里的人')
      await tap(page, '继续', '继续', '把信放在窗边')
      await expect(dialog).toContainText('「云乐」小蓝印')
      await tap(page, '继续', '继续', '继续')
      await expect(dialog).toContainText('前传完')
      expect(assets.some(path => path.includes('/afternoon-'))).toBe(false)
      await tap(page, '先回雾灯港')
      await expect(action(page, '继续读信')).toBeVisible()
      await page.reload()
      await expect(dialog).toHaveCount(0)
      await tap(page, '继续读信', '打开《窗边的来信》')
      await expect(dialog).toContainText('替明天的我保存一点今天的光')
      await expect.poll(() => assets.some(path => path.includes('/afternoon-'))).toBe(true)
      await tap(page, '继续', '继续', lamp ? '检查信封上的邮戳' : '先读信纸上的淡字')
      await expect(dialog).toContainText(lamp ? '邮戳没有城市名' : '一件值得记住的小事')
      await tap(page, '继续', '继续', lamp ? '记住日期，重新整理思路' : '放下信纸，重新整理思路', '继续', '继续')
      const previous = await progress(page)
      expect(previous.mail.snapshot.state.variables.clueFound).toBe(lamp)
      await page.setViewportSize({ width: 568, height: 286 })
      await page.reload()
      await expect(action(page, '先把来信收好')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('#passage')).toContainText(lamp ? '邮戳的日期' : '还缺少一个日期')
      expect((await progress(page)).mail.snapshot.state).toEqual(previous.mail.snapshot.state)
      if (lamp) {
        await tap(page, '沿着邮戳理解这封信', '继续', '继续', '把光寄回明天')
      }
      else {
        await expect(action(page, '沿着邮戳理解这封信')).toHaveCount(0)
        await tap(page, '先把来信收好')
      }
      await tap(page, '继续', '继续', '继续')
      await expect(dialog).toContainText(lamp ? '把光寄回明天' : '留一封未拆的信')
      await page.reload()
      await expect(dialog).toContainText(lamp ? '两点碎金' : '笃、笃')
      await tap(page, '回到港口')
      await expect(page.locator('#world')).toBeFocused()
      await tap(page, '重读来信')
      await expect(dialog).toContainText('信纸没有署名')
      expect((await progress(page)).mail.snapshot.state.variables.clueFound).toBe(false)
      await page.keyboard.press('Escape')
      await expect(action(page, '继续读信')).toBeVisible()
      const saved = await progress(page)
      expect(saved.position).toEqual(approach[signal])
      expect(saved.signal).toBe(signal)
      expect(saved.mail.open).toBe(false)
      expect(errors).toEqual([])
    })
  }
})

test('returning to the harbor persists before the browser dispatches close', async ({ page }) => {
  await cleared(page, 'lamp')
  await action(page, '送信给小云').click()
  await action(page, '继续').click()
  await expect(page.locator('#passage')).toContainText('我可天天都来')
  const paused = await page.locator('#return').evaluate((button: HTMLButtonElement, key) => {
    button.click()
    return JSON.parse(localStorage.getItem(key)!).mail
  }, saveKey)
  expect(paused.open).toBe(false)
  await page.reload()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await action(page, '继续读信').click()
  await expect(page.locator('#passage')).toContainText('我可天天都来')
})

test('a broken reading restarts only the handoff and preserves keyboard access', async ({ page }) => {
  await cleared(page, 'bell')
  await page.keyboard.press('e')
  await expect(action(page, '继续')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#passage')).toContainText('第一次来到这里')
  await page.evaluate((key) => {
    const data = JSON.parse(localStorage.getItem(key)!)
    data.mail.snapshot.program.hash = 'unknown'
    localStorage.setItem(key, JSON.stringify(data))
  }, saveKey)
  const second = await page.context().newPage()
  await second.goto('/')
  await expect(second.locator('#passage')).toContainText('船舷')
  await second.keyboard.press('Escape')
  await expect(second.locator('#world')).toBeFocused()
  expect((await progress(second)).position).toEqual(approach.bell)
  await action(second, '再玩一次').click()
  await second.getByRole('dialog').getByRole('button', { name: '重新开始' }).click()
  await expect(action(second, '与阿汐交谈')).toBeVisible()
  expect((await progress(second)).mail).toBeUndefined()
  await second.close()
})
