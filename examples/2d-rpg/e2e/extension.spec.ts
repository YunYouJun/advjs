import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'
import { EXTENSION_STORAGE_KEY } from '../src/extensions/storage'
import { saveKey } from '../src/save'

test.use({ reducedMotion: 'reduce' })

async function capture(page: Page, name: string) {
  const directory = process.env.ADVJS_HARBOR_SCREENSHOTS
  if (!directory)
    return
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, `${name}.png`) })
}

function normalizeSave(raw: string | null) {
  if (!raw)
    return null
  const parsed = JSON.parse(raw)
  if (parsed.story && 'createdAt' in parsed.story)
    delete parsed.story.createdAt
  return parsed
}

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`built-in extensions toggle, persist and preserve save integrity at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const progress = () => page.evaluate(key => localStorage.getItem(key), saveKey)
    const map = () => page.locator('#world').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    const toggle = (name: string) => page.getByRole('checkbox', { name: `启用 ${name}` })

    await page.goto('/')
    for (const label of ['与阿汐交谈', '继续', '交给我吧', '继续'])
      await button(label).click()
    await expect(button('前往灯塔')).toBeVisible()

    const before = await map()
    const saved = await progress()
    expect(JSON.parse(saved!).story.state.pendingActivity.type).toBe('harbor/signal')

    await button('扩展管理').click()
    const dialog = page.getByRole('dialog', { name: '扩展管理' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('引路灯')
    await expect(dialog).toContainText('航向小地图')
    await expect(dialog).toContainText('航行日志与辅助提示')
    await expect(dialog).toContainText('世界渲染')
    await expect(dialog).toContainText('HUD 组件')
    await expect(toggle('引路灯')).not.toBeChecked()
    await expect(toggle('航向小地图')).not.toBeChecked()
    await expect(toggle('航行日志与辅助提示')).not.toBeChecked()

    await toggle('引路灯').check()
    await toggle('航向小地图').check()
    await toggle('航行日志与辅助提示').check()
    await capture(page, `harbor-extensions-panel-${width}`)
    await button('继续探索').click()

    await expect.poll(async () => (await map()) !== before).toBe(true)
    const hud = page.locator('#extension-hud')
    await expect(hud).toBeVisible()
    await expect(hud).toContainText('港口缩略图')
    await expect(hud).toContainText('航行步骤')
    await capture(page, `harbor-extensions-active-${width}`)
    expect(await progress()).toEqual(saved)

    // Preferences persist across reloads without mutating game progress (only story.createdAt refreshes on restore).
    await page.reload()
    await expect(button('前往灯塔')).toBeVisible()
    await expect(hud).toBeVisible()
    await expect(hud).toContainText('港口缩略图')
    expect(normalizeSave(await progress())).toEqual(normalizeSave(saved))
    const savedAfterReload = await progress()

    await button('扩展管理').click()
    await expect(toggle('引路灯')).toBeChecked()
    await expect(toggle('航向小地图')).toBeChecked()
    await expect(toggle('航行日志与辅助提示')).toBeChecked()
    await button('全部停用').click()
    await button('继续探索').click()
    await expect(hud).toBeHidden()
    await expect.poll(async () => (await map()) === before).toBe(true)
    expect(await progress()).toEqual(savedAfterReload)

    // Core quest remains completable after disabling all extensions.
    for (const label of ['前往灯塔', '点亮灯塔', '继续'])
      await button(label).click()
    await expect(page.getByRole('status')).toContainText('灯火引航')
  })
}

test('custom JSON extension validates permissions, rejects local scripts, persists and removes cleanly', async ({ page }) => {
  const progress = () => page.evaluate(key => localStorage.getItem(key), saveKey)
  const extPrefs = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), EXTENSION_STORAGE_KEY)

  await page.goto('/')
  const savedBefore = await progress()
  await page.getByRole('button', { name: '扩展管理', exact: true }).click()
  await page.locator('.ext-import summary').click()

  // Reject local executable scripts cleanly.
  await page.locator('#ext-file-input').setInputFiles({
    name: 'untrusted.js',
    mimeType: 'text/javascript',
    buffer: Buffer.from('alert(1)'),
  })
  await expect(page.locator('#ext-import-status')).toContainText('不会执行本地脚本')

  // Reject JSON missing declared capability.
  await page.locator('#ext-json-input').fill(JSON.stringify({
    schemaVersion: 1,
    manifest: {
      id: 'missing-cap',
      name: '越权测试',
      version: '1.0.0',
      description: '尝试在未声明 state:read 时读取坐标。',
      capabilities: ['hud:widget'],
      defaultEnabled: true,
    },
    hudBadges: [{ id: 'pos', label: '位置', template: '{x},{y}' }],
  }))
  await page.getByRole('button', { name: '校验并注册' }).click()
  await expect(page.locator('#ext-import-status')).toContainText('state:read')

  // Load valid sample JSON extension and verify HUD & persistence.
  await page.getByRole('button', { name: '填入示例' }).click()
  await page.getByRole('button', { name: '校验并注册' }).click()
  await expect(page.locator('#ext-import-status')).toContainText('已安全注册')
  await page.getByRole('button', { name: '继续探索' }).click()

  const hud = page.locator('#extension-hud')
  await expect(hud).toContainText('阶段')
  await expect(hud).toContainText('点地')
  await expect.poll(async () => (await extPrefs()).customSpecs?.length).toBe(1)
  expect(await progress()).toEqual(savedBefore)

  await page.reload()
  await expect(hud).toContainText('阶段')
  const savedAfterReload = await progress()
  await page.getByRole('button', { name: '扩展管理', exact: true }).click()
  await page.getByRole('button', { name: '卸载 栈桥信标' }).click()
  await page.getByRole('button', { name: '继续探索' }).click()
  await expect(hud).toBeHidden()
  expect((await extPrefs()).customSpecs).toEqual([])
  expect(await progress()).toEqual(savedAfterReload)
  expect(JSON.parse(savedAfterReload!)).toEqual({ position: { x: 192, y: 160 }, signal: null })
})

test('runtime fault in an extension auto-disables it without crashing siblings or the main loop', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))

  // Inject a failing guide-lights module on the dev server only (zero prod backdoors).
  await page.route('**/src/extensions/builtins/guide-lights.ts*', async (route) => {
    await route.fulfill({
      contentType: 'application/javascript',
      body: `
        export const GUIDE_LIGHTS_ID = 'guide-lights'
        export function guideLights(defaultEnabled = false) {
          return {
            manifest: {
              id: GUIDE_LIGHTS_ID,
              name: '引路灯',
              version: '1.1.0',
              description: 'fault-injection test module',
              capabilities: ['world:render', 'state:read', 'events:subscribe'],
              defaultEnabled,
              source: 'builtin',
            },
            onRender() {
              throw new Error('simulated-render-crash')
            },
          }
        }
      `,
    })
  })

  await page.goto('http://127.0.0.1:3358/')
  const savedBefore = await page.evaluate(key => localStorage.getItem(key), saveKey)
  await page.getByRole('button', { name: '扩展管理', exact: true }).click()
  await page.getByRole('checkbox', { name: '启用 航向小地图' }).check()
  // Use click() because the failing extension auto-disables itself on the next frame.
  await page.getByRole('checkbox', { name: '启用 引路灯' }).click()

  const card = page.locator('[data-extension-id="guide-lights"]')
  await expect(card).toContainText('已自动禁用')
  await expect(card).toContainText('simulated-render-crash')
  await expect(card).toContainText('渲染阶段')
  await expect(page.getByRole('checkbox', { name: '启用 引路灯' })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: '启用 航向小地图' })).toBeChecked()
  await capture(page, 'harbor-extension-fault-isolated')

  await page.getByRole('button', { name: '继续探索' }).click()
  // Sibling extension HUD remains healthy and no uncaught page error fires.
  await expect(page.locator('#extension-hud')).toContainText('港口缩略图')

  expect(await page.evaluate(key => localStorage.getItem(key), saveKey)).toEqual(savedBefore)
  expect(pageErrors).toEqual([])
})
