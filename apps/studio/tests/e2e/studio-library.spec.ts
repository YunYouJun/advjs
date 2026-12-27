import type { Page, TestInfo } from '@playwright/test'
import process from 'node:process'
import { expect, test } from '@playwright/test'

// Requires the loopback YunLeFun/api fixture. Never point this at a live account.
test.skip(process.env.ADVJS_STUDIO_LIBRARY_E2E !== '1', 'Requires the local Studio account fixture')
test.setTimeout(90000)

async function project(page: Page, projectId: string, files: Record<string, string> = {}) {
  await page.goto('/tests/fixtures/creative-team/memory-fs.html')
  await page.waitForFunction(() => Boolean((window as any).memoryFsFixture))
  await page.evaluate(async ({ projectId, files }) => {
    const fixture = (window as any).memoryFsFixture
    await fixture.open(projectId)
    await fixture.write(files)
    await fixture.flush()
    const project = { projectId, name: projectId, source: 'local', lastOpened: Date.now() }
    localStorage.setItem('advjs-studio-projects', JSON.stringify([project]))
    localStorage.setItem('advjs-studio-current', projectId)
  }, { projectId, files })
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function signIn(page: Page, target: string, second = false) {
  if (second) {
    await page.route('http://127.0.0.1:*/api/auth/oauth2/authorize?*', async (route) => {
      const url = new URL(route.request().url())
      url.searchParams.set('login_hint', 'second-author')
      await route.continue({ url: url.href })
    })
  }
  await page.goto(`/login?returnTo=${encodeURIComponent(target)}`)
  await page.locator('.login-submit').click()
  await page.waitForURL(`**${target}`)
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`)
  await page.screenshot({ path, animations: 'disabled' })
  await info.attach(name, { path, contentType: 'image/png' })
}

test('personal library preserves Markdown, detects concurrent updates and isolates accounts', async ({ page, browser }, info) => {
  const id = `mei-${Date.now()}`
  const path = `adv/characters/${id}.character.md`
  const target = '/tabs/workspace/characters'
  const source = `---\nid: ${id}\nname: 梅\ncustom: { season: spring }\n---\n\n## 随笔\n\n渡口的信。\n`
  const revised = source.replace('name: 梅', 'name: 梅子')
  const row = (author: Page) => author.locator('.s-list-item').filter({ hasText: id })
  await page.setViewportSize({ width: 390, height: 844 })
  await project(page, 'harbor', { [path]: source })
  await signIn(page, target)
  await button(page, '个人角色库').click()
  await button(page, '存入角色库').click()
  await expect(row(page)).toHaveCount(2)
  await expect(page.getByText('已将「梅」存入角色库')).toBeHidden()
  await screenshot(page, info, 'studio-characters-phone')

  const other = await browser.newPage({ locale: 'zh-CN' })
  try {
    await project(other, 'harbor', { [path]: revised })
    await signIn(other, target)
    await button(other, '个人角色库').click()
    await button(other, '更新角色库').click()
    await button(other, '确认').click()
    await expect(row(other).first()).toContainText('梅子')
    await button(page, '更新角色库').click()
    await button(page, '确认').click()
    await expect(page.getByRole('alert')).toContainText('其他窗口或设备')
    await button(page, '刷新角色库').click()
    await expect(row(page).first()).toContainText('梅子')
    await row(page).first().getByText('导入项目').click()
    await button(page, '取消').click()
    await expect(row(page).last()).not.toContainText('梅子')
  }
  finally {
    await other.close()
  }

  await project(page, 'lighthouse')
  await page.goto(target)
  await button(page, '个人角色库').click()
  await row(page).getByText('导入项目').click()
  await expect(row(page)).toHaveCount(2)
  await page.reload()
  await expect(page.locator('.cc-name')).toHaveText('梅子')
  await project(page, 'lighthouse')
  expect(await page.evaluate(path => (window as any).memoryFsFixture.read(path), path)).toBe(revised)

  const second = await browser.newPage({ locale: 'zh-CN' })
  try {
    await signIn(second, target, true)
    await button(second, '个人角色库').click()
    await expect(second.getByText(/另一位作者/)).toBeVisible()
    await expect(row(second)).toHaveCount(0)
  }
  finally {
    await second.close()
  }
})
