import type { Page, TestInfo } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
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
  const search = page.getByPlaceholder('搜索角色名或 ID')
  await search.fill('missing-character')
  await expect(page.getByText('没有匹配的角色')).toBeVisible()
  await expect(row(page)).toHaveCount(0)
  await search.fill(' 梅 ')
  await expect(row(page)).toHaveCount(2)
  await search.fill(id.toUpperCase())
  await expect(page.locator('.library .s-list-item')).toHaveCount(2)
  await search.fill('')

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

test('viewing a character keeps library transfers available while unsaved edits block them', async ({ page }) => {
  const path = 'adv/characters/draft-check.character.md'
  await project(page, 'draft-check', { [path]: '---\nid: draft-check\nname: 林舟\n---\n' })
  await signIn(page, '/tabs/workspace/characters')
  const edit = page.getByTitle('编辑角色', { exact: true })
  const dialog = page.getByRole('dialog')
  const name = dialog.getByRole('textbox', { name: '角色名', exact: true })
  await edit.click()
  await expect(name).toHaveValue('林舟')
  await button(page, 'Markdown').click()
  await button(page, '取消').click()
  await button(page, '个人角色库').click()
  await expect(button(page, '存入角色库')).toBeEnabled()
  await button(page, '关闭').click()

  await edit.click()
  await name.fill('未保存的林舟')
  await button(page, '取消').click()
  await page.reload()
  await expect(page.getByText('有一份未保存的角色草稿')).toBeVisible()
  await button(page, '个人角色库').click()
  await expect(button(page, '存入角色库')).toBeDisabled()
  await button(page, '关闭').click()
  await button(page, '恢复').click()
  await expect(name).toHaveValue('未保存的林舟')
})

// Run "prepare", then CharacterLibraryUITests, then "verify" against one local database.
test('Web and native Studio exchange the same character', async ({ page }, info) => {
  const stage = process.env.ADVJS_STUDIO_HANDOFF
  test.skip(stage !== 'prepare' && stage !== 'verify' && stage !== 'verify-kit', 'Opt in to the native Studio handoff')
  const path = 'adv/characters/web-tide.character.md'
  const source = '---\nid: web-tide\nname: 晚潮\ncustom: { season: spring }\n---\n\n## 随笔\n\n渡口的信。\n'
  const projectId = `studio-handoff-${stage}`
  const rows = page.locator('.s-list-item').filter({ hasText: 'web-tide' })
  await page.setViewportSize({ width: 390, height: 844 })
  await project(page, projectId, stage === 'prepare' ? { [path]: source } : {})
  await signIn(page, '/tabs/workspace/characters')
  await button(page, '个人角色库').click()

  if (stage === 'prepare') {
    const action = rows.last().getByRole('button')
    await expect(action).toBeEnabled()
    const update = await rows.last().getByRole('button', { name: '更新角色库' }).isVisible()
    await action.click()
    if (update)
      await button(page, '确认').click()
    await expect(page.getByText('已将「晚潮」存入角色库')).toBeVisible()
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('晚潮')
    return
  }

  await expect(rows).toHaveCount(1)
  await page.getByPlaceholder('搜索角色名或 ID').fill('tide')
  const name = stage === 'verify-kit' ? /StudioKit Tide/ : /(?:Phone|Tablet) Tide/
  await expect(rows.first()).toContainText(name)
  await rows.first().getByText('导入项目').click()
  await expect(rows).toHaveCount(2)
  await expect(page.locator('.library')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByText(/已将.*导入项目/)).toBeHidden()
  await screenshot(page, info, stage === 'verify-kit' ? 'studio-library-from-kit' : 'studio-library-from-ios')
  await project(page, projectId)
  const imported = await page.evaluate(path => (window as any).memoryFsFixture.read(path), path)
  expect(imported).toMatch(name)
  expect(imported).toContain('id: web-tide')
  expect(imported).toContain('season: spring')
  expect(imported).toContain('## 随笔')
  expect(imported).toContain('渡口的信。')
})

async function sync(page: Page) {
  await page.goto('/tabs/workspace')
  await button(page, '云同步').click()
  await button(page, '确认').click()
  await expect(page.getByText(/同步完成/)).toBeVisible()
}

test('scene upload and full project sync use the same private image across devices', async ({ page, browser }, info) => {
  const id = `ferry-${Date.now()}`
  const target = '/tabs/workspace/scenes'
  const file = fileURLToPath(new URL('../../../../examples/2d-rpg/src/assets/dawn.webp', import.meta.url))
  const digest = createHash('sha256').update(await readFile(file)).digest('hex')
  const media = `adv/assets/scenes/pier/background.${digest}.webp`
  const key = `adv-projects/${id}/${media}`
  const uploads: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/v1/advjs/files/content' && request.method() === 'PUT')
      uploads.push(url.searchParams.get('key')!)
  })
  await project(page, id, {
    'adv.config.json': '{"root":"adv","format":"adv-md"}',
    'adv/chapters/start.adv.md': '【渡口，黄昏，外景】\n\n```yaml\ntype: background\nname: pier\n```\n\n> 船开了。',
  })
  await signIn(page, target)
  await button(page, '创建场景').first().click()
  await page.getByPlaceholder('例如: classroom').fill('pier')
  await page.getByPlaceholder('例如: 教室').fill('渡口')
  await page.locator('input[type=file]').setInputFiles(file)
  await page.locator('.cem-save-btn').click()
  await expect(button(page, '上传图片')).toBeVisible()
  expect(uploads).toEqual([])
  await button(page, '云端预览').click()
  await expect(page.getByText(/云端还没有这张图片/)).toBeVisible()
  await button(page, '上传图片').click()
  await expect(page.getByText(/图片已保存到你的私人项目空间/)).toBeVisible()
  expect(uploads).toEqual([key])
  await page.reload()
  await expect(page.locator('.scene-card__img')).toHaveJSProperty('complete', true)
  await screenshot(page, info, 'studio-scene-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '云端预览').click()
  const preview = page.getByRole('img', { name: '渡口' })
  await expect(preview).toHaveAttribute('src', /^blob:/)
  await preview.evaluate(async image => (image as HTMLImageElement).decode())
  await screenshot(page, info, 'studio-cloud-image-phone')
  await button(page, '关闭').click()
  await sync(page)
  expect(uploads.filter(item => item === key)).toHaveLength(1)
  expect(uploads).toContain(`adv-projects/${id}/adv/scenes/pier.md`)
  expect(uploads).toContain(`adv-projects/${id}/adv/assets.json`)

  for (const second of [false, true]) {
    const device = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } })
    try {
      await project(device, id)
      await signIn(device, target, second)
      await sync(device)
      await device.goto(target)
      if (second) {
        await expect(device.getByText('暂无场景文件')).toBeVisible()
        await project(device, id)
        expect(await device.evaluate(path => (window as any).memoryFsFixture.exists(path), media)).toBe(false)
        continue
      }
      await expect(device.getByText('渡口')).toBeVisible()
      await device.locator('.scene-card__img').evaluate(async image => (image as HTMLImageElement).decode())
      await screenshot(device, info, 'studio-scene-reopened-phone')
      await project(device, id)
      const saved = await device.evaluate(async (path) => {
        const fixture = (window as any).memoryFsFixture
        const { bytes, mimeType } = await fixture.readMedia(path)
        const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
        return {
          digest: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''),
          mimeType,
          scene: await fixture.read('adv/scenes/pier.md'),
          catalog: await fixture.read('adv/assets/backgrounds.json'),
        }
      }, media)
      expect(saved).toMatchObject({ digest, mimeType: 'image/webp' })
      expect(saved.scene).toContain('assetId: background/pier-')
      expect(saved.catalog).toContain(digest)
      expect(saved.scene + saved.catalog).not.toMatch(/blob:|127\.0\.0\.1|adv-projects\//)
    }
    finally {
      await device.close()
    }
  }
})
