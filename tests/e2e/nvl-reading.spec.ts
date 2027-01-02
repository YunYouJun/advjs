import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({
  locale: 'zh-CN',
})

const starterUrl = 'http://localhost:3333/#/start'
const gameRoutePattern = /.*\/#\/game(?:\?.*)?$/

async function advanceTo(current: Locator, next: Locator) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await current.click()
    try {
      await next.waitFor({ state: 'visible', timeout: 700 })
      return
    }
    catch {}
  }
  await expect(next).toBeVisible()
}

async function enterLetterNvl(page: Page) {
  await page.goto(starterUrl)
  const title = page.getByRole('heading', { name: 'ADV.JS Starter' })
  await expect(title).toBeVisible({ timeout: 15_000 })

  await page.locator('.start-menu-item').first().click()
  await expect(page).toHaveURL(gameRoutePattern)

  const narration = page.locator('.adv-black')
  const dialog = page.locator('.adv-dialog-box')

  await expect(narration).toContainText('这段旁白直接来自一个')
  await advanceTo(narration, dialog.filter({ hasText: '哈喽，我是小云！' }))
  await advanceTo(dialog, dialog.filter({ hasText: '欢迎来到 ADV.JS' }))

  const skipSyntax = page.getByRole('button', { name: '直接开始' })
  await advanceTo(dialog, skipSyntax)
  await skipSyntax.click()

  await expect(dialog).toContainText('最小项目已经跑通')
  await advanceTo(dialog, narration.filter({ hasText: '窗边却多了一封信' }))

  const openLetter = page.getByRole('button', { name: '打开窗边的来信' })
  await advanceTo(narration, openLetter)
  await openLetter.click()

  await expect(narration).toContainText('信纸没有署名')
  await advanceTo(narration, dialog.filter({ hasText: '信封和信纸也许藏着不同的线索' }))

  const enterNvl = page.getByRole('button', { name: '以书信长文模式细读来信' })
  await advanceTo(dialog, enterNvl)
  await enterNvl.click()
}

const viewports = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'narrow', width: 390, height: 844 },
] as const

test.describe('NVL letter reading presentation', () => {
  test.setTimeout(60_000)

  for (const vp of viewports) {
    test(`walks #letter-nvl end-to-end on ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      const pageErrors: string[] = []
      const consoleErrors: string[] = []
      page.on('pageerror', error => pageErrors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error')
          consoleErrors.push(message.text())
      })

      await enterLetterNvl(page)

      const nvlBox = page.locator('.adv-nvl-box[data-surface="letter"]')
      await expect(nvlBox).toBeVisible()
      await expect(nvlBox.locator('.adv-nvl-title')).toHaveText('窗边的来信')
      await expect(page.locator('.adv-dialog-box')).toBeHidden()
      await expect(page.locator('.adv-black')).toBeHidden()

      // Wait for line 1 typing (including {wait:250} pause) to finish and render strong text.
      await expect(nvlBox).toContainText('如果此刻还在读这一行，说明故事已经越过了第一页。', { timeout: 10_000 })
      await expect(nvlBox.locator('.adv-text-strong').first()).toBeVisible()
      const strongText = (await nvlBox.locator('.adv-text-strong').allTextContents()).join('')
      expect(strongText).toBe('致明天的你')

      // Advance to line 2: both paragraphs accumulate, and ruby annotation renders cleanly.
      await advanceTo(nvlBox, nvlBox.filter({ hasText: '不必急着把所有答案一次性写完。' }))
      await expect(nvlBox.locator('.adv-nvl-entry')).toHaveCount(2)
      await expect(nvlBox).toContainText('致明天的你')
      const ruby = nvlBox.locator('ruby').first()
      await expect(ruby).toBeVisible()
      await expect(ruby).toContainText('星海')
      await expect(ruby.locator('rt')).toHaveText('せいかい')

      // Advance across `---` page break: previous paragraphs clear for page 2.
      await advanceTo(nvlBox, nvlBox.filter({ hasText: '第二页只有两句话。' }))
      await expect(nvlBox.locator('.adv-nvl-entry')).toHaveCount(1)
      await expect(nvlBox).not.toContainText('致明天的你')
      await expect(nvlBox).not.toContainText('不必急着把所有答案一次性写完。')

      // Advance across divider + third paragraph + inline choice inside NVL surface.
      const divider = nvlBox.locator('.adv-nvl-divider[role="separator"]')
      await advanceTo(nvlBox, divider)
      await expect(divider).toBeVisible()
      await expect(nvlBox).toContainText('你折好信纸，决定带着这份微光回到笔记旁。')

      const exitChoice = nvlBox.getByRole('button', { name: '收好信纸，返回整理思路' })
      await advanceTo(nvlBox, exitChoice)
      await expect(exitChoice).toBeVisible()
      await expect(page.locator('.adv-choice')).toBeHidden()

      // Ensure no horizontal overflow on narrow mobile viewport.
      const hasOverflow = await nvlBox.evaluate(el => el.scrollWidth > el.clientWidth + 1)
      expect(hasOverflow).toBe(false)

      // Exit NVL back to #revisit ADV narration.
      await exitChoice.click()
      await expect(nvlBox).toBeHidden()
      await expect(page.locator('.adv-black')).toContainText('你把信纸摊在笔记旁')

      expect(pageErrors).toEqual([])
      expect(consoleErrors).toEqual([])
    })
  }
})
