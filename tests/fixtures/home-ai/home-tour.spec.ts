import { expect, test } from '@playwright/test'
import { offlineArt } from '../story-art'

test.beforeEach(async ({ context, baseURL }) => {
  await offlineArt(context, baseURL!)
})

test('keeps implementation files opt-in and highlights Vue and TypeScript', async ({ page }) => {
  await page.goto('/')
  const demo = page.locator('#script')
  const toggle = demo.getByRole('button', { name: '组件与逻辑' })
  const files = demo.locator('.tree')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(files.getByText('TramStage.vue')).toHaveCount(0)
  await toggle.click()
  const code = demo.locator('.implementation .shiki')
  await expect(code).toContainText('<script setup lang="ts">')
  await expect(code.locator('span[style]').first()).toBeVisible()
  await files.getByText('player.ts', { exact: true }).click()
  await expect(code).toContainText('function useStoryPlayer')
  await toggle.click()
  await expect(demo.locator('.code-line').first()).toBeVisible()
  await expect(files.getByText('player.ts')).toHaveCount(0)
})

test('fills the explorer height with Vue source across viewports without collapsing short files', async ({ page }) => {
  const measure = () => page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector)
      if (!el)
        return null
      const r = el.getBoundingClientRect()
      return { height: r.height, bottom: r.bottom, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
    }
    return { explorer: rect('#script .explorer'), tree: rect('#script .tree'), impl: rect('#script .implementation') }
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?skin=scifi')
  const demo = page.locator('#script')
  await demo.scrollIntoViewIfNeeded()
  await demo.getByRole('button', { name: '组件与逻辑' }).click()
  await demo.locator('.tree').getByText('ScifiFinale.vue', { exact: true }).click()
  await expect(demo.locator('.implementation .shiki')).toContainText('class="finale sf"')

  const desktop = await measure()
  expect(Math.abs(desktop.impl!.height - desktop.explorer!.height)).toBeLessThanOrEqual(2)
  expect(Math.abs(desktop.impl!.bottom - desktop.explorer!.bottom)).toBeLessThanOrEqual(2)
  expect(Math.abs(desktop.impl!.height - desktop.tree!.height)).toBeLessThanOrEqual(2)
  expect(desktop.impl!.scrollHeight).toBeGreaterThan(desktop.impl!.clientHeight)

  await page.setViewportSize({ width: 820, height: 760 })
  await expect.poll(async () => {
    const tablet = await measure()
    return tablet.impl && tablet.explorer && tablet.tree
      && Math.abs(tablet.impl.height - tablet.explorer.height) <= 2
      && Math.abs(tablet.impl.height - tablet.tree.height) <= 2
      && tablet.impl.scrollHeight > tablet.impl.clientHeight
  }).toBe(true)

  await demo.locator('.tree').getByText('adv.config.json', { exact: true }).click()
  await expect(demo.locator('.code-line').first()).toBeVisible()
  const shortExplorer = await demo.locator('.explorer').boundingBox()
  expect(shortExplorer!.height).toBeGreaterThan(150)

  await page.setViewportSize({ width: 390, height: 844 })
  await demo.locator('.tree').getByText('ScifiFinale.vue', { exact: true }).click()
  await expect(demo.locator('.implementation .shiki')).toContainText('class="finale sf"')
  await expect.poll(async () => {
    const mobile = await measure()
    return mobile.impl && mobile.explorer
      && mobile.impl.height <= Math.ceil(844 * 0.72)
      && mobile.impl.scrollHeight > mobile.impl.clientHeight
      && Math.abs(mobile.impl.bottom - mobile.explorer.bottom) <= 2
  }).toBe(true)
})

test('restores a decision and keeps a single stamp across reloads', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /^开始试玩/ }).click()
  const player = page.locator('#play')
  const ticket = player.locator('.ticket')
  await ticket.locator('summary').click()
  const skip = ticket.getByRole('button', { name: '快进至选项' })
  await skip.click()
  const bookshop = player.getByRole('button', { name: /在旧书店下车/ })
  await expect(bookshop).toBeVisible()
  await ticket.getByRole('button', { name: '快存' }).click()
  await bookshop.click()
  await skip.click()
  await expect(ticket.locator('summary')).toContainText('1/6')
  await page.reload()
  await expect(ticket.locator('summary')).toContainText('1/6')
  await ticket.locator('summary').click()
  await ticket.getByRole('button', { name: '快读' }).click()
  await expect(bookshop).toBeVisible()
  await bookshop.click()
  await skip.click()
  await expect(player.locator('.ending')).toBeVisible()
  await expect(ticket.locator('summary')).toContainText('1/6')
})

for (const skin of ['tram', 'romance', 'book', 'life', 'fantasy', 'scifi']) {
  test(`${skin} opens its own interaction on demand`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const requested: string[] = []
    page.on('request', request => requested.push(request.url()))
    await page.goto(`/?skin=${skin}`)
    await expect(page.locator('.adv-home.is-ready')).toHaveAttribute('data-skin', skin)
    await page.locator('.stage a[href="#play"]').first().click()
    const player = page.locator('#play')
    await player.locator('.ticket summary').click()
    const skip = player.getByRole('button', { name: '快进至选项' })
    const choices = player.locator('.options button:enabled')
    if (await skip.isEnabled())
      await skip.click()
    await expect(choices.first()).toBeVisible()
    // Exercise the normal animations too. A reduced-motion-only run used to
    // hide the observatory's four-step jumps entirely.
    const commands = skin === 'scifi' ? player.locator('.options button').or(page.locator('.stage .menu .cmd')) : player.locator('.options button')
    const motions = await commands.evaluateAll(buttons => buttons.map((button) => {
      const style = getComputedStyle(button)
      return { name: style.animationName, easing: style.animationTimingFunction }
    }))
    for (const { name, easing } of motions) {
      if (skin === 'scifi')
        expect(name).not.toBe('none')
      expect(easing).not.toMatch(/step[s-]/)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => commands.evaluateAll(buttons => buttons.every(button => getComputedStyle(button).animationName === 'none'))).toBe(true)
    if (skin === 'tram')
      await expect(player.locator('.sprite')).toBeVisible()
    if (skin === 'book' || skin === 'life') {
      await choices.first().click()
      await skip.click()
      if (skin === 'book')
        await expect(player.locator('.ending')).toBeVisible()
      else
        await expect(choices.first()).toBeVisible()
    }
    if (skin === 'scifi') {
      await choices.nth(1).click()
      await skip.click()
      await player.getByRole('button', { name: /回到观测/ }).click()
      await player.getByRole('button', { name: /调快时间流速/ }).click()
      const dial = player.locator('.calibration input')
      await dial.press('End')
      await dial.press('ArrowLeft')
      await dial.press('ArrowLeft')
      await player.locator('.calibration button').click()
      await expect(player.locator('.said')).toContainText('小云的报站声')
    }

    expect(requested.filter(url => /TramRadio|RomanceBookmark|BookGallery|LifeAlbum|FantasyChart|ScifiOrbit|xiaoyun-opening/.test(url))).toEqual([])
    await player.locator(skin === 'romance' ? '.bookmark' : 'button.souvenir').click()
    const dialog = page.locator('dialog.keepsake')
    const action = (name: RegExp) => dialog.getByRole('button', { name })
    if (skin === 'tram') {
      await action(/车轮声/).click()
      await expect(action(/车轮声/)).toHaveAttribute('aria-pressed', 'true')
      expect(requested.some(url => url.includes('xiaoyun-opening'))).toBe(false)
      await page.route('**/xiaoyun-opening*.mp3', route => route.abort())
      await action(/听小云说话/).click()
      await expect(dialog).toContainText('配音加载失败')
    }
    if (skin === 'romance') {
      await expect(dialog.locator('strong')).toContainText('云乐坊环游票')
      await expect(dialog.locator('em')).toContainText('给明天')
    }
    if (skin === 'book') {
      await expect(dialog).toContainText('1/2')
      await expect(action(/一颗瓜子/)).toBeEnabled()
      await expect(action(/遥远的回音/)).toBeDisabled()
    }
    if (skin === 'life') {
      await action(/6 岁/).click()
      await expect(dialog.locator('.memory')).toContainText('铁皮小车')
      await action(/泛黄相纸/).click()
      await expect(action(/泛黄相纸/)).toHaveAttribute('aria-pressed', 'true')
    }
    if (skin === 'fantasy') {
      await action(/检查航线/).click()
      await expect(dialog).toContainText('ADV_RUNTIME_UNKNOWN_TARGET')
      await action(/修复并复查/).click()
      await expect(dialog).toContainText('检查通过')
    }
    if (skin === 'scifi') {
      await expect(dialog.locator('canvas')).toBeVisible()
      await action(/复位镜头/).click()
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })
}

test('follows the observatory source on a phone and keeps line jumps live after switching files', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?skin=scifi')
  await expect(page.locator('.adv-home.is-ready')).toHaveAttribute('data-skin', 'scifi')
  await page.locator('.stage a[href="#play"]').first().click()
  const player = page.locator('#play')
  await player.locator('.ticket summary').click()
  const skip = player.getByRole('button', { name: '快进至选项' })
  if (await skip.isEnabled())
    await skip.click()
  await expect(player.locator('.options .cmd').first()).toBeVisible()

  const tree = page.locator('#script .tree')
  const source = page.locator('#script .source .code')
  const active = tree.locator('[aria-current="page"]')
  await expect(active).toHaveAttribute('title', '02-console.adv.md')
  await expect.poll(() => active.evaluate((tab) => {
    const rect = tab.getBoundingClientRect()
    const strip = tab.parentElement!.getBoundingClientRect()
    return rect.left >= strip.left - 1 && rect.right <= strip.right + 1
  })).toBe(true)
  await expect(source.locator('button.is-active').filter({ hasText: '继续观测' })).toHaveCount(1)
  await expect(source.locator('.code-line').last()).toContainText('回到观测')
  await tree.getByText('01-briefing.adv.md').click()
  await expect(source).toContainText('目标：仓鼠文明')
  await expect(source).not.toContainText('继续观测')
  await page.locator('#script .follow').click()
  await expect(source.locator('.code-line').last()).toContainText('回到观测')
  await source.locator('button.code-line').filter({ hasText: '回到观测' }).last().click()
  await expect(player.getByRole('button', { name: /回到观测/ })).toBeVisible()
})

test('keeps the current decision when another story fails to load', async ({ page }) => {
  await page.route('**/after-school.*.js', route => route.abort())
  await page.goto('/')
  await page.locator('.stage a[href="#play"]').first().click()
  const player = page.locator('#play')
  await player.locator('.ticket summary').click()
  await player.getByRole('button', { name: '快进至选项' }).click()
  const choice = player.getByRole('button', { name: /在旧书店下车/ })
  await expect(choice).toBeVisible()
  await page.locator('#home-stories .is-romance').click()
  await expect(page.getByRole('button', { name: /放课后.*加载失败/ })).toBeVisible()
  await expect(choice).toBeVisible()
  await expect(player).toHaveAttribute('aria-label', '末班电车')
})

test('loads only the chosen scripts and ignores late results', async ({ page }) => {
  const scripts: string[] = []
  const story = /\/(after-school|life-sim|beyond-the-map|hamster-summer|observatory)\.[\w-]+\.js$/
  page.on('request', (request) => {
    const id = request.url().match(story)?.[1]
    if (id)
      scripts.push(id)
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/after-school.*.js', async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/')
  await expect(page.locator('.adv-home.is-ready')).toBeVisible()
  expect(scripts).toEqual([])
  await page.locator('#home-stories .is-romance').click()
  await expect(page.locator('.shelf [role=status]')).toBeVisible()
  await page.locator('#home-stories .is-fantasy').click()
  const player = page.locator('#play')
  await expect(player).toHaveAttribute('aria-label', '地图之外')
  const response = page.waitForResponse('**/after-school.*.js')
  release()
  await response
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(player).toHaveAttribute('aria-label', '地图之外')
  expect(scripts).toEqual(['after-school', 'beyond-the-map'])
  await page.locator('#features').getByRole('button', { name: /放课后/ }).first().click()
  await expect(player).toHaveAttribute('aria-label', '放课后')
  await expect(player).toBeInViewport()
})

test('defers the exhibit and diagram renderer until their content is requested', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'script')
      requests.push(request.url())
  })
  await page.goto('/')
  await expect(page.locator('.adv-home.is-ready')).toBeVisible()
  await expect(page.locator('#compose .lost')).toHaveCount(0)
  expect(requests.filter(url => /LostAndFoundDemo|[Mm]ermaid|[Oo]bservatory|after-school|hamster-summer|life-sim|beyond-the-map/.test(url))).toEqual([])
  await page.locator('#compose').scrollIntoViewIfNeeded()
  const exhibit = page.locator('#compose .lost')
  await expect(exhibit).toBeVisible()
  const line = exhibit.locator('.line span')
  const before = (await line.textContent())?.trim() ?? ''
  await exhibit.locator('.actions button').first().click()
  await expect(line).not.toHaveText(before)
  const after = (await line.textContent())?.trim() ?? ''
  await page.getByRole('link', { name: /^开始试玩/ }).first().scrollIntoViewIfNeeded()
  await expect(line).toHaveText(after)
  await page.goto('/about/design/design-system.html')
  await expect(page.locator('.mermaid svg').first()).toBeVisible({ timeout: 15_000 })
})

test('keeps mobile heroes framed, touch targets sized, offscreen animations paused, and keepsakes dismissible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 375, height: 667 })

  for (const [skin, pitchSelector] of [
    ['tram', '.stop-btn'],
    ['romance', '.page-btn'],
    ['scifi', '.prog-btn'],
  ] as const) {
    await page.goto(`/?skin=${skin}`)
    await expect(page.locator('.adv-home.is-ready')).toHaveAttribute('data-skin', skin)

    const metrics = await page.evaluate((selector) => {
      const hero = document.querySelector<HTMLElement>('.hero .h-stage')
      const buttons = [...document.querySelectorAll<HTMLElement>(`.hero .h-stage ${selector}`)].map((el) => {
        const r = el.getBoundingClientRect()
        return { width: r.width, height: r.height }
      })
      const cursor = document.querySelector<HTMLElement>('#workflow .cursor')
      return {
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        heroOverflow: hero ? hero.scrollWidth - hero.clientWidth : -1,
        buttons,
        cursorState: cursor ? getComputedStyle(cursor).animationPlayState : null,
      }
    }, pitchSelector)

    expect(metrics.docOverflow).toBeLessThanOrEqual(0)
    expect(metrics.heroOverflow).toBeLessThanOrEqual(1)
    expect(metrics.buttons.length).toBe(3)
    for (const btn of metrics.buttons) {
      expect(btn.width).toBeGreaterThanOrEqual(36)
      expect(btn.height).toBeGreaterThanOrEqual(36)
    }
    if (metrics.cursorState !== null)
      expect(metrics.cursorState).toBe('paused')
  }

  // Backdrop tap closes the keepsake dialog cleanly while body taps keep it open.
  const souvBtn = page.locator('#play button.souvenir')
  await souvBtn.scrollIntoViewIfNeeded()
  await souvBtn.click()
  const dialog = page.locator('dialog.keepsake')
  await expect(dialog).toBeVisible()
  await dialog.locator('.keepsake-body').click({ position: { x: 12, y: 12 } })
  await expect(dialog).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(dialog).toBeHidden()
})

test('routes newcomers to a complete workflow, focused player and embed tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/')
  const start = page.getByRole('navigation', { name: '从这里开始' })
  await start.getByText('AI 快速开发').click()
  await expect(page.locator('#workflow-title')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#workflow .canvas')).toBeInViewport({ ratio: 1 })
  await start.getByText('先试玩再看源码').click()
  await expect(page.locator('#play')).toBeFocused()
  await start.getByText('嵌入已有 Web 游戏').click()
  await expect(page.locator('#modular-tab-embed')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#modular-panel')).toBeInViewport()
})

test('copies the selected client commands and shows four complete static scenes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#workflow')
  const workflow = page.locator('#workflow')
  await expect(workflow.locator('.canvas')).toBeInViewport({ ratio: 1 })
  await workflow.getByRole('tab', { name: 'Codex' }).press('ArrowRight')
  await workflow.locator('.copy').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('adv doctor . --client claude-code')
  await workflow.getByRole('tab', { name: '无 MCP' }).click()
  await workflow.locator('.copy').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('adv context --chapter 1')
  for (const [i, text] of ['Markdown', '2 endings reachable', 'Hot Reload', 'https://rain-letter.pages.dev'].entries()) {
    await workflow.locator('.step').nth(i).click()
    await expect(workflow.locator(`[data-scene="${i + 1}"]`)).toContainText(text)
    await expect(workflow.locator('.progress')).toHaveCount(0)
  }
})

test('plays one round, freezes offscreen and waits for replay at the published game', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const workflow = page.locator('#workflow')
  await page.locator('.start a[href="#workflow"]').click()
  const progress = workflow.locator('.progress')
  await expect(progress).toHaveCSS('animation-play-state', 'running')
  await workflow.getByRole('button', { name: '暂停演示' }).click()
  await expect(progress).toHaveCSS('animation-play-state', 'paused')
  await workflow.getByRole('button', { name: '继续演示' }).click()
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(progress).toHaveCSS('animation-play-state', 'paused')
  await workflow.locator('.layout').scrollIntoViewIfNeeded()
  for (let i = 2; i <= 4; i++)
    await expect(workflow.locator(`[data-scene="${i}"]`)).toBeVisible({ timeout: 9000 })
  const replay = workflow.getByRole('button', { name: '重播演示' })
  await expect(replay).toBeVisible({ timeout: 8000 })
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await workflow.locator('.layout').scrollIntoViewIfNeeded()
  await expect(workflow.locator('[data-scene="4"]')).toBeVisible()
  await expect(progress).toHaveCount(0)
  await replay.click()
  await expect(workflow.locator('[data-scene="1"]')).toBeVisible()
})

test('checks off real player actions and dismisses the guide for this session', async ({ page }) => {
  await page.goto('/')
  await page.locator('.start a[href="#play"]').click()
  const guide = page.locator('#script .guide')
  await page.locator('#play').press('Space')
  await expect(guide.locator('.done')).toHaveCount(1)
  await page.locator('#script button.code-line').first().click()
  await expect(guide.locator('.done')).toHaveCount(2)
  await page.locator('#script-tab-json').click()
  await expect(guide.locator('.done')).toHaveCount(3)
  await expect(guide).toHaveCount(0)
  await page.reload()
  await expect(guide).toHaveCount(0)
})

test('dismisses the guide manually and expands the two ledgers without reordering', async ({ page }) => {
  await page.goto('/')
  await page.locator('#script .guide').getByRole('button', { name: '知道了', exact: true }).click()
  await expect(page.locator('#script .guide')).toHaveCount(0)
  const ledger = page.locator('#features')
  const toggle = ledger.locator('[aria-controls="items-shown items-station"]')
  await expect(ledger.locator('.items li')).toHaveCount(28)
  await expect(ledger.locator('#items-shown li:visible')).toHaveCount(8)
  await expect(ledger.locator('#items-station li:visible')).toHaveCount(4)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(ledger.locator('.items li:visible')).toHaveCount(28)
  await toggle.click()
  await expect(ledger.locator('.items li:visible')).toHaveCount(12)
  await expect(toggle).toBeInViewport()
})

for (const locale of ['/', '/en/']) {
  test(`keeps the phone workflow stable across skins and color modes on ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const skin of ['tram', 'scifi', 'romance', 'fantasy', 'book', 'life']) {
      await page.goto(`${locale}?skin=${skin}#workflow`)
      await expect(page.locator('.adv-home.is-ready')).toHaveAttribute('data-skin', skin)
      for (const dark of [false, true]) {
        await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark)
        const workflow = page.locator('#workflow')
        const layout = workflow.locator('.layout')
        await layout.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await expect(layout).toBeInViewport({ ratio: 1 })
        const top = await layout.evaluate(el => el.querySelector('.canvas')!.getBoundingClientRect().top - el.getBoundingClientRect().top)
        for (const step of await workflow.locator('.step').all()) {
          await step.click()
          const metrics = await workflow.evaluate((el) => {
            const canvas = el.querySelector('.canvas')!
            const scene = el.querySelector('.scene')!
            return {
              overflow: document.documentElement.scrollWidth - innerWidth,
              top: canvas.getBoundingClientRect().top - el.querySelector('.layout')!.getBoundingClientRect().top,
              height: canvas.getBoundingClientRect().height,
              clipped: scene.scrollHeight > scene.clientHeight || scene.scrollWidth > scene.clientWidth,
            }
          })
          expect(metrics, skin).toEqual({ overflow: 0, top, height: 210, clipped: false })
        }
      }
    }
  })
}

test('lazy-loads route map, recovers from failed chunk, syncs source and stage', async ({ page }) => {
  const flowRequests: string[] = []
  let failOnce = true
  await page.route(/HomeFlowPreview.*\.js/, async (route) => {
    flowRequests.push(route.request().url())
    if (failOnce) {
      failOnce = false
      await route.abort('failed')
      return
    }
    await route.continue()
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const demo = page.locator('#script')
  await demo.scrollIntoViewIfNeeded()
  expect(flowRequests).toHaveLength(0)

  await demo.getByRole('tab', { name: '路线图' }).click()
  const panel = demo.locator('#script-panel-flow')
  await expect(panel.getByRole('button', { name: /重试/ })).toBeVisible()
  expect(flowRequests).toHaveLength(1)

  await panel.getByRole('button', { name: /重试/ }).click()
  await expect(panel.locator('.hf-node').first()).toBeVisible()
  await expect(panel.locator('.hf-edge').first()).toBeAttached()

  // Inspect another station and jump to it without switching away from Route Map; focus moves cleanly.
  const clockStation = panel.locator('[data-station-id="clock#clock"]')
  await clockStation.click()
  await panel.getByRole('button', { name: '跳至此处' }).click()
  await expect(demo.locator('.code-line.is-active').first()).toBeVisible()
  await expect(clockStation).toHaveAttribute('aria-current', 'location')
  await expect(clockStation).toBeFocused()

  // Step to the choice node, execute a live choice, and return to stage with focus.
  await panel.getByRole('button', { name: /单步推进/ }).click()
  const seaChoice = panel.locator('.hf-edge-chip.is-live').filter({ hasText: '去海边' })
  await expect(seaChoice).toBeVisible()
  await seaChoice.click()
  await expect(panel.locator('[data-station-id="clock#sea"]')).toHaveAttribute('aria-current', 'location')

  await panel.getByRole('button', { name: /回到舞台/ }).click()
  await expect(demo.locator('#script-panel-stage')).toBeVisible()
  await expect(demo.locator('#play')).toBeFocused()
})

test('renders route map cleanly across all six skins on desktop and phone', async ({ page }) => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp)
    for (const skin of ['tram', 'scifi', 'romance', 'fantasy', 'book', 'life']) {
      await page.goto(`/?skin=${skin}`)
      await expect(page.locator('.adv-home.is-ready')).toHaveAttribute('data-skin', skin)
      const demo = page.locator('#script')
      await demo.getByRole('tab', { name: '路线图' }).click()
      const panel = demo.locator('#script-panel-flow')
      await expect(panel.locator('.hf-node').first()).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(overflow, `${skin}@${vp.width}`).toBe(0)

      if (vp.width < 560) {
        await expect(panel.locator('.hf')).toHaveAttribute('data-direction', 'TB')
        // Fit button must keep every station inside the horizontal viewport bounds on phone.
        await panel.getByRole('button', { name: '总览居中' }).click()
        const vpBox = await panel.locator('.hf-viewport').boundingBox()
        for (const node of await panel.locator('.hf-node').all()) {
          const box = await node.boundingBox()
          expect(box!.x, `${skin}@phone left`).toBeGreaterThanOrEqual(vpBox!.x - 2)
          expect(box!.x + box!.width, `${skin}@phone right`).toBeLessThanOrEqual(vpBox!.x + vpBox!.width + 2)
        }
      }

      const panelBox = await panel.boundingBox()
      const inspectorBox = await panel.locator('.hf-inspector').boundingBox()
      expect(panelBox!.height).toBeGreaterThanOrEqual(400)
      expect(inspectorBox!.y + inspectorBox!.height).toBeLessThanOrEqual(panelBox!.y + panelBox!.height + 2)
      const snippet = panel.locator('.hf-ins-snippet')
      if (await snippet.count()) {
        const snipBox = await snippet.boundingBox()
        expect(snipBox!.y + snipBox!.height, `${skin}@${vp.width} snippet`).toBeLessThanOrEqual(inspectorBox!.y + inspectorBox!.height + 1)
      }
    }
  }
})

test('renders English route map labels on /en/', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/en/')
  const demo = page.locator('#script')
  await demo.getByRole('tab', { name: 'Route Map' }).click()
  const panel = demo.locator('#script-panel-flow')
  await expect(panel.locator('.hf-node').first()).toBeVisible()
  await expect(panel.getByRole('button', { name: /Back to stage/ })).toBeVisible()
})
