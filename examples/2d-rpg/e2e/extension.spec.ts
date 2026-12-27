import type { Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { saveKey } from '../src/save'

test.use({ reducedMotion: 'reduce' })

async function capture(page: Page, name: string) {
  const directory = process.env.ADVJS_HARBOR_SCREENSHOTS
  if (!directory)
    return
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, `${name}.png`) })
}

test('the built game omits author-only switches', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '操作说明' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
})

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`local guide lights can be toggled without changing the quest at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const progress = () => page.evaluate(key => localStorage.getItem(key), saveKey)
    const map = () => page.locator('#world').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    const lights = page.getByRole('checkbox', { name: '作者扩展 · 引路灯' })
    await page.goto('http://127.0.0.1:3358/')
    for (const label of ['与阿汐交谈', '继续', '交给我吧', '继续'])
      await button(label).click()
    await expect(button('前往灯塔')).toBeVisible()
    const before = await map()
    const saved = await progress()
    expect(JSON.parse(saved!).story.state.pendingActivity.type).toBe('harbor/signal')
    await button('操作说明').click()
    await expect(lights).not.toBeChecked()
    await lights.check()
    await capture(page, `harbor-switch-${width}`)
    await button('继续探索').click()
    await expect.poll(async () => (await map()) !== before).toBe(true)
    await capture(page, `harbor-lights-${width}`)
    expect(await progress()).toEqual(saved)
    await button('操作说明').click()
    await lights.uncheck()
    await button('继续探索').click()
    await expect.poll(async () => (await map()) === before).toBe(true)
    expect(await progress()).toEqual(saved)
    await button('操作说明').click()
    await lights.check()
    await button('继续探索').click()
    await page.reload()
    await expect(button('前往雾钟')).toBeVisible()
    await button('操作说明').click()
    await expect(lights).not.toBeChecked()
    await button('继续探索').click()
    await expect(button('前往灯塔')).toBeVisible()
  })
}
