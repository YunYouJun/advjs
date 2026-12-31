import type { Locator } from '@playwright/test'
import { expect } from '@playwright/test'
import { test } from './sse-replay'

const replayModel = 'life-sim-replay'

async function choose(demo: Locator, label: string | RegExp) {
  const stage = demo.getByRole('tabpanel')
  const button = stage.getByRole('button', { name: label })
  const next = stage.getByRole('button', { name: /^(显示整句|下一句)$/ })
  while (!await button.isVisible()) {
    await expect(next.or(button).first()).toBeVisible()
    if (await button.isVisible())
      break
    await next.click()
  }
  await button.click()
}

test('life skin plays hand-written sketch without a key and runs AI birth, branchless prefetch, fork, and Life Scroll', async ({ page, replay }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  await expect(page.locator('.adv-home.is-ready')).toBeVisible()

  // Switch to the new `life` skin
  const demo = page.locator('#script')
  await page.getByRole('button', { name: '更多故事' }).click()
  await page.getByRole('radio', { name: /人生模拟器/ }).click()
  await expect(page.locator('.adv-home')).toHaveAttribute('data-skin', 'life')
  await page.getByRole('link', { name: /^开始试玩/ }).click()

  // Hand-written sketch plays with no API key
  await expect(demo.locator('.age-badge')).toContainText('0 岁')
  await choose(demo, /记住六岁那年的院子/)
  await expect(demo.locator('.age-badge')).toContainText('6 岁')

  // Enqueue 3 replies:
  // 1) y1: branchless quiet year (triggers automatic prefetch of y2)
  // 2) y2: year with choices (uses prefetched reply)
  // 3) y3: response to free-input at y2
  replay.enqueue(
    {
      first: `---\nplotSummary: 你在靠海的小镇出生。\n---\n\n## 海风初来\n\n> 窗外有很轻的潮声。这一年你在安静的日光里慢慢长大。\n`,
    },
    {
      first: `---\nplotSummary: 两岁时你第一次追着光斑跑。\n---\n\n## 院子里的光斑\n\n> 午后的墙面上有一块会移动的光。你伸手去抓，它又跳到了另一边。\n\n- 继续追着光跑\n- 坐在门槛上发呆\n`,
    },
    {
      first: `---\nplotSummary: 你把第一颗小石子藏进口袋。\n---\n\n## 口袋里的石子\n\n> 你在门外的石阶上捡到一颗圆润的小石子。\n\n- 把石子带回家\n- 放回石阶边\n`,
    },
  )

  // Turn on AI mode inside LifeStage
  await demo.getByRole('button', { name: /^AI 模式/ }).click()
  const dialog = page.getByRole('dialog', { name: 'AI 模式：人生模拟器' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('服务商').selectOption('custom')
  await dialog.getByLabel('服务地址', { exact: true }).fill(replay.baseURL)
  await dialog.getByLabel('模型', { exact: true }).fill(replayModel)
  await dialog.getByLabel('密钥', { exact: true }).fill('sk-life-replay')
  await dialog.getByRole('button', { name: '测试并开始' }).click()
  await expect(dialog).toBeHidden()

  // Birth free-input prompt
  const birthInput = demo.getByLabel('描述出生环境')
  await expect(birthInput).toBeVisible()
  await birthInput.fill('一座靠海的小镇')
  await demo.getByRole('button', { name: '出生', exact: true }).click()

  // Verify y1 rendered
  await expect(demo.locator('.age-badge')).toContainText('1 岁')
  await expect(demo.locator('.said')).toContainText('潮声')

  // Advance through y1 (branchless) -> automatically advances to y2 (prefetched)
  const nextBtn = demo.getByRole('tabpanel').getByRole('button', { name: /^(显示整句|下一句)$/ })
  await nextBtn.click()
  await nextBtn.click()
  await expect(demo.locator('.age-badge')).toContainText('2 岁')
  await expect(demo.getByRole('tabpanel').getByRole('button', { name: /继续追着光跑/ })).toBeVisible()

  // Verify the bottom standard choice button is clickable (not overlapped by AiFreeInput) at 1280x720
  const secondChoice = demo.getByRole('tabpanel').getByRole('button', { name: /坐在门槛上发呆/ })
  await expect(secondChoice).toBeVisible()
  const choiceBox = await secondChoice.boundingBox()
  const inputBox = await demo.getByLabel('自由输入行动').boundingBox()
  expect(choiceBox && inputBox && choiceBox.y + choiceBox.height <= inputBox.y).toBe(true)

  // Verify free-input at a choice point works
  const freeInput = demo.getByLabel('自由输入行动')
  await expect(freeInput).toBeVisible()
  await freeInput.fill('去门外捡石子')
  await demo.getByRole('button', { name: '行动', exact: true }).click()
  await expect(demo.locator('.age-badge')).toContainText('3 岁')
  await expect(demo.locator('.said')).toContainText('石子')

  // Verify parallel life fork keeps Age 1 instead of discarding it back to Birth
  await demo.getByRole('button', { name: /1 岁 海风初来/ }).click()
  const forkDialog = demo.getByRole('dialog', { name: '从 1 岁重来' })
  await expect(forkDialog).toBeVisible()
  await forkDialog.getByRole('button', { name: '从 1 岁重来' }).click()
  await expect(demo.locator('.age-badge')).toContainText('1 岁')
  await expect(demo.locator('.said')).toContainText('潮声')

  // Close the Life Scroll and verify ZIP export button is present
  await demo.getByRole('button', { name: '合上卷轴' }).click()
  const scroll = demo.getByRole('article', { name: '人生卷轴' })
  await expect(scroll).toBeVisible()
  await expect(scroll).toContainText('海风初来')
  await expect(scroll.getByRole('button', { name: '导出项目 (.zip)' })).toBeVisible()
  expect(replay.problems).toEqual([])
})
