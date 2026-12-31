import type { Locator } from '@playwright/test'
import type { AdvContext } from '../../packages/client/types/context'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { expect, test } from '@playwright/test'

const gameUrl = process.env.ADV_TEST_GAME_URL || 'http://localhost:3333'

test.use({ locale: 'zh-CN' })

// Match the player surface in desktop sandboxes and exported games.
// The dev server's separate floating author toolbar can cover mobile controls.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '#__advjs-devtools-container__ { display: none; }'
      document.head.append(style)
    }, { once: true })
  })
})

test('persists local game mode and keeps modal keyboard focus inside the game', async ({ page }) => {
  await page.goto(`${gameUrl}/#/start`)
  const game = page.locator('[data-adv-ui="game"]')
  const settings = page.getByRole('button', { name: '设置', exact: true })
  await expect(settings).toBeVisible()
  const hostDark = await page.locator('html').evaluate(element => element.classList.contains('dark'))
  await settings.focus()
  await settings.press('Enter')
  const dialog = game.getByRole('dialog', { name: '设置', exact: true })
  await expect(dialog).toBeVisible()
  const close = dialog.getByRole('button', { name: '关闭', exact: true }).first()
  await expect(close).toBeFocused()
  const toggle = dialog.getByRole('button', { name: '切换深色模式' })
  const target = await toggle.getAttribute('aria-pressed') === 'true' ? 'light' : 'dark'
  await toggle.click()
  await expect(game).toHaveAttribute('data-adv-color-scheme', target)
  expect(await page.locator('html').evaluate(element => element.classList.contains('dark'))).toBe(hostDark)
  await close.focus()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(settings).toBeFocused()
  await page.reload()
  await expect(game).toHaveAttribute('data-adv-color-scheme', target)
  await page.getByRole('button', { name: '开始游戏', exact: true }).click()
  await expect(page).toHaveURL(/#\/game/)
  await expect(game).toHaveAttribute('data-adv-color-scheme', target)
  await page.getByRole('button', { name: '回看', exact: true }).click()
  const history = game.getByRole('dialog', { name: '历史记录' })
  await expect(history).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(history).toBeHidden()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const inGameSettings = game.getByRole('dialog', { name: '设置', exact: true })
  await expect(inGameSettings.getByRole('tab', { name: '对白', exact: true })).toHaveCSS('font-size', '18px')
  const save = inGameSettings.locator('.adv-settings-tools').getByRole('button', { name: '存储存档', exact: true })
  await expect(save).toHaveCSS('font-size', '16px')
  await save.click()
  await expect(inGameSettings).toBeHidden()
  await expect(game.getByRole('dialog', { name: '存储存档', exact: true })).toBeVisible()
})

test('shows every manual slot without vertical scrolling in desktop game canvases', async ({ page }) => {
  await page.goto(`${gameUrl}/#/start`)
  const trigger = page.getByRole('button', { name: '加载存档', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '加载存档', exact: true })
  await dialog.getByRole('button', { name: '手动存档第 2 页' }).click()
  const cards = dialog.locator('.swiper-slide-active .saved-card')
  await expect(cards).toHaveCount(6)
  await expect(cards.first()).toHaveAttribute('data-save-index', '7')
  await expect(cards.last()).toHaveAttribute('data-save-index', '12')

  for (const viewport of [{ width: 1200, height: 720 }, { width: 800, height: 450 }]) {
    await page.setViewportSize(viewport)
    await expect.poll(() => dialog.evaluate((element) => {
      const body = element.querySelector('.modal-body')!
      const scroll = element.querySelector('.swiper-slide-active .save-slots-scroll')!
      return Math.max(body.scrollHeight - body.clientHeight, scroll.scrollHeight - scroll.clientHeight)
    })).toBeLessThanOrEqual(1)
    await expect(cards.last()).toBeInViewport({ ratio: 1 })
  }

  await page.setViewportSize({ width: 390, height: 844 })
  const scroll = dialog.locator('.swiper-slide-active .save-slots-scroll')
  await expect.poll(() => scroll.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
  await scroll.evaluate(element => element.scrollTop = element.scrollHeight)
  await expect(cards.last()).toBeInViewport({ ratio: 1 })
  await dialog.getByRole('button', { name: '手动存档第 10 页' }).click()
  await expect(dialog.locator('.swiper-slide-active .saved-card').last()).toHaveAttribute('data-save-index', '60')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('fits an embedded canvas independently of host typography and follows its local save theme', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '加载存档', exact: true }).click()
  const game = page.locator('[data-adv-ui="game"]')
  const dialog = game.getByRole('dialog', { name: '加载存档', exact: true })
  await dialog.getByRole('button', { name: '手动存档第 1 页' }).click()
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px'
    document.documentElement.classList.add('dark')
    const app = document.querySelector<HTMLElement>('#app')!
    app.style.width = '800px'
    app.style.height = '450px'
    const game = document.querySelector<HTMLElement>('[data-adv-ui="game"]')!
    game.dataset.advColorScheme = 'dark'
    game.style.setProperty('--adv-c-primary', '#b58748')
    game.style.setProperty('--adv-save-card-radius', '0px')
    game.style.setProperty('--adv-save-control-radius', '0px')
  })
  await expect(game).toHaveCSS('width', '800px')
  await expect(dialog.locator('.adv-modal-heading')).toHaveCSS('font-size', '20px')
  await expect(dialog.locator('.modal-close-button .adv-icon')).toHaveCSS('font-size', '22px')
  const card = dialog.locator('.swiper-slide-active .saved-card').last()
  await expect(card).toHaveCSS('font-size', '14px')
  await expect(card).toHaveCSS('border-radius', '0px')
  await expect(card).toBeInViewport({ ratio: 1 })
  await expect.poll(() => dialog.locator('.swiper-slide-active .save-slots-scroll').evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
  await card.hover()
  await expect(card).toHaveCSS('border-top-color', 'rgb(181, 135, 72)')
  await expect(dialog.locator('[data-save-page="1"]')).toHaveCSS('border-radius', '0px')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('html')).toHaveCSS('font-size', '32px')
})

test('loads language and voice controls only when narration is enabled', async ({ page }, info) => {
  const duplicates: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Duplicate keys'))
      duplicates.push(message.text())
  })
  await page.addInitScript(() => {
    const a = { name: '晨光', lang: 'zh-CN', voiceURI: 'local-1' }
    const b = { name: '晚风', lang: 'zh-CN', voiceURI: 'local-2' }
    const c = { name: 'Lin', lang: 'en-US', voiceURI: 'local-3' }
    Object.defineProperty(speechSynthesis, 'getVoices', { value: () => [a, b, a, c] })
  })
  await page.setViewportSize({ width: 1200, height: 720 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('tab', { name: '语音', exact: true }).click()
  const toggle = dialog.getByRole('checkbox', { name: '语音合成', exact: true })
  const language = dialog.getByRole('combobox', { name: '语音语言' })
  const voice = dialog.getByRole('combobox', { name: '朗读声音' })
  await expect(language).toHaveCount(0)
  await toggle.click()
  await language.selectOption('zh-CN')
  await voice.selectOption('local-2')
  await page.evaluate(() => speechSynthesis.dispatchEvent(new Event('voiceschanged')))
  await expect(language.locator('option[value="zh-CN"]')).toHaveCount(1)
  await expect(voice.locator('option')).toHaveText(['系统默认', '晨光', '晚风'])
  await expect(voice).toHaveValue('local-2')
  for (const width of [1200, 390]) {
    await page.setViewportSize({ width, height: 720 })
    await expect(voice).toBeInViewport({ ratio: 0.99 })
    if (process.env.ADVJS_PLAYER_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.ADVJS_PLAYER_SCREENSHOTS, `speech-${width}-${info.project.name}.png`) })
  }
  await language.selectOption('en-US')
  await expect(voice).toHaveCount(0)
  await toggle.click()
  await expect(language).toHaveCount(0)
  expect(duplicates).toEqual([])
})

test('keeps settings and menu controls compact in embedded and narrow previews', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 720 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  const content = dialog.getByRole('tabpanel', { name: '对白', exact: true })
  const audio = dialog.getByRole('tabpanel', { name: '音频', exact: true })
  const menu = dialog.locator('.adv-settings-tools')
  await expect(dialog.getByRole('tab')).toHaveText(['对白', '画面', '音频', '语音'])
  await expect(dialog.getByRole('tab', { name: '对白', exact: true })).toHaveCSS('font-size', '18px')
  await expect(menu.getByRole('button', { name: '加载存档', exact: true })).toHaveCSS('font-size', '16px')
  await expect(content.locator('.adv-menu-item--label').first()).toHaveCSS('font-size', '16px')
  await expect.poll(() => content.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)

  // A large host font and a small pane must not enlarge game controls.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px'
    const app = document.querySelector<HTMLElement>('#app')!
    app.style.width = '800px'
    app.style.height = '450px'
    const game = document.querySelector<HTMLElement>('[data-adv-ui="game"]')!
    game.style.setProperty('--adv-c-primary', '#b58748')
    game.style.setProperty('--adv-control-radius', '0px')
  })
  await expect(dialog.getByRole('tab', { name: '对白', exact: true })).toHaveCSS('font-size', '18px')
  await expect(menu.getByRole('button', { name: '加载存档', exact: true })).toHaveCSS('font-size', '16px')
  await expect(content.getByRole('button', { name: '中', exact: true }).first()).toHaveCSS('border-radius', '0px')
  await expect(dialog.locator('.modal-close-button')).toHaveCSS('right', '12px')
  await expect.poll(() => dialog.locator('.modal-body').evaluate(el => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(1)
  await expect.poll(() => content.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(menu.getByRole('button', { name: '关闭', exact: true })).toBeInViewport({ ratio: 1 })

  // Native keyboard controls still write the existing settings.
  await dialog.getByRole('tab', { name: '对白', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('tabpanel', { name: '画面', exact: true })).toBeVisible()
  await expect(content).toBeHidden()
  await expect(dialog.getByRole('checkbox', { name: '是否全屏', exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(audio).toBeVisible()
  await expect(audio.getByRole('checkbox')).toHaveCount(6)
  await expect(audio.getByRole('slider')).toHaveCount(6)
  const sound = audio.getByRole('checkbox', { name: '剧情音效', exact: true })
  const checked = await sound.getAttribute('aria-checked')
  await sound.focus()
  await sound.press('Space')
  await expect(sound).toHaveAttribute('aria-checked', checked === 'true' ? 'false' : 'true')
  const volume = audio.getByRole('spinbutton', { name: '音乐音量', exact: true })
  await volume.fill('0.75')
  const slider = audio.getByRole('slider', { name: '音乐音量', exact: true })
  await expect(slider).toHaveAttribute('aria-valuenow', '0.75')
  await slider.focus()
  await slider.press('ArrowRight')
  await expect(volume).toHaveValue('0.8')
  await slider.press('Home')
  await expect(volume).toHaveValue('0')
  await slider.press('End')
  await expect(volume).toHaveValue('1')
  await volume.fill('0.75')
  await dialog.getByRole('tab', { name: '语音', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: '语音合成', exact: true })).toBeVisible()
  await dialog.getByRole('tab', { name: '对白', exact: true }).click()
  await content.getByRole('group', { name: '字体大小', exact: true }).getByRole('button', { name: '超大', exact: true }).click()
  await expect(content.locator('.adv-dialog-reading')).toHaveCSS('font-size', '36px')
  await expect(menu.getByRole('button', { name: '加载存档', exact: true })).toHaveCSS('font-size', '16px')
  await dialog.getByRole('tab', { name: '音频', exact: true }).click()
  await expect(volume).toHaveValue('0.75')
  await expect(sound).toHaveAttribute('aria-checked', checked === 'true' ? 'false' : 'true')
  await dialog.getByRole('tab', { name: '对白', exact: true }).click()
  await expect(content.locator('.adv-dialog-reading')).toHaveCSS('font-size', '36px')

  // Reproduce a 320px settings pane on a larger stage, like a folded display.
  await page.evaluate(() => {
    const app = document.querySelector<HTMLElement>('#app')!
    const mask = app.querySelector<HTMLElement>('.modal-mask')!
    app.style.width = '800px'
    app.style.height = '700px'
    mask.style.paddingInlineEnd = '482px'
  })
  await expect.poll(async () => {
    const nav = await menu.boundingBox()
    const tabs = await dialog.locator('.adv-settings-tabs').boundingBox()
    return nav!.y >= tabs!.y + tabs!.height
  }).toBe(true)
  await expect.poll(() => dialog.locator('.modal-body').evaluate(el => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(1)
  const textSize = content.getByRole('group', { name: '字体大小', exact: true })
  const selectedSize = textSize.getByRole('button', { name: '超大', exact: true })
  const selectedBar = content.getByRole('radio', { checked: true, name: '常驻', exact: true })
  await expect.poll(async () => (await selectedSize.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect.poll(async () => (await selectedBar.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(selectedSize).toHaveCSS('text-decoration-line', 'underline')
  await expect(textSize.getByRole('button', { name: '小', exact: true })).toHaveCSS('text-decoration-line', 'none')
  await expect(content.locator('.settings-radio-option.selected').getByText('常驻', { exact: true })).toHaveCSS('text-decoration-line', 'underline')
  const language = dialog.getByRole('button', { name: '切换语言', exact: true })
  await language.focus()
  await language.press('Space')
  const japaneseDialog = page.getByRole('dialog', { name: '設定', exact: true })
  const japaneseText = japaneseDialog.getByRole('tabpanel', { name: '会話', exact: true })
  await expect(japaneseText).toBeVisible()
  await expect.poll(() => japaneseText.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await japaneseDialog.getByRole('button', { name: '言語を切り替える', exact: true }).press('Space')
  const englishDialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const englishText = englishDialog.getByRole('tabpanel', { name: 'Text', exact: true })
  await expect(englishText).toBeVisible()
  await expect.poll(() => englishText.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await englishDialog.getByRole('button', { name: 'Change languages', exact: true }).press('Space')
  await expect(menu.getByRole('button', { name: '加载存档', exact: true })).toBeInViewport({ ratio: 1 })
  await menu.getByRole('button', { name: '加载存档', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('dialog', { name: '加载存档', exact: true })).toBeVisible()
})

test('preserves physical settings control sizes on a scaled game stage', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 450 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  // Reproduce the 1920×1080 contain stage used by fixed-canvas projects.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px'
    const stage = document.querySelector<HTMLElement>('#adv-content')!
    stage.style.setProperty('--adv-screen-scale', String(800 / 1920))
    stage.style.setProperty('--adv-screen-width', '1920px')
    stage.style.setProperty('--adv-screen-height', '1080px')
    stage.style.transform = `translate(-50%, -50%) scale(${800 / 1920})`
  })
  await expect.poll(() => dialog.locator('.adv-settings-panel').evaluate((el) => {
    const scale = Number(getComputedStyle(el).getPropertyValue('--adv-screen-scale'))
    return Number.parseFloat(getComputedStyle(el).fontSize) * scale
  })).toBeCloseTo(16, 1)
  const load = dialog.locator('.adv-settings-tools').getByRole('button', { name: '加载存档', exact: true })
  await expect.poll(async () => (await load.boundingBox())!.height).toBeCloseTo(44, 0)
  // Transformed edges can differ by less than one physical pixel.
  await expect(load).toBeInViewport({ ratio: 0.999 })
  await expect(dialog.locator('.modal-close-button')).toBeInViewport({ ratio: 0.999 })
  await expect.poll(() => dialog.locator('.modal-body').evaluate(el => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(1)
  await dialog.locator('.adv-settings-tools').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
})

// Dialogue and narration have independent layout contracts. Keeping them in
// separate cases also gives each its own normal test deadline.
for (const surface of ['dialogue', 'narration']) {
  test(`keeps ${surface} reading sizes and multiline text clear of controls on a scaled game stage`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.goto(`${gameUrl}/#/start`)
    await page.getByRole('button', { name: '开始游戏', exact: true }).click()
    await expect(page).toHaveURL(/#\/game/)
    await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible()
    const fixedCanvas = await page.evaluate(async () => {
      const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
      const adv = app._context.provides['$advjs-context']
      if (adv.store.current?.kind === 'narration')
        await adv.runtime.next()
      return adv.config.value.viewportFit !== 'responsive'
    })
    await expect(page.locator('.adv-dialog-box')).toBeVisible()

    const box = page.locator('.adv-dialog-box')
    const body = box.locator('.dialog-content')
    const name = box.locator('.dialog-name')
    const proof: unknown[] = []
    const artifacts = join(tmpdir(), 'advjs-game-reading-artifacts')
    await mkdir(artifacts, { recursive: true })
    const screenFont = (element: Locator) => element.evaluate((el) => {
      const stage = el.closest<HTMLElement>('#adv-content')!
      return Number.parseFloat(getComputedStyle(el).fontSize) * stage.getBoundingClientRect().width / stage.offsetWidth
    })
    const setPresentation = async (text: string, kind: 'dialog' | 'narration' = 'dialog') => {
      await page.evaluate(({ words, kind }) => {
        const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
        const adv = app._context.provides['$advjs-context']
        // Exercise the real dialogue component and shared host layout through its
        // existing presentation store, without replacing styles or templates.
        adv.store.$syncRuntime(adv.store.state, {
          id: `reading-${kind}-${words.length}`,
          kind,
          data: { text: words, character: '向导' },
        }, adv.store.program!)
      }, { words: text, kind })
      const words = kind === 'dialog' ? body.locator('.print-words') : page.locator('.adv-black .print-words')
      await expect(words).toHaveText(text)
      await expect(words.locator('.invisible')).toHaveCount(0)
      if (kind === 'dialog')
        await expect(name).toHaveText('向导')
    }
    const chooseSize = async (label: string) => {
      await page.getByRole('button', { name: '设置', exact: true }).click()
      const settings = page.getByRole('dialog', { name: '设置', exact: true })
      await settings.getByRole('tab', { name: '对白', exact: true }).click()
      const choice = settings.getByRole('group', { name: '字体大小', exact: true }).getByRole('button', { name: label, exact: true })
      await choice.click()
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
      return settings
    }
    const closeSettings = async (settings: Locator) => {
      await settings.getByRole('button', { name: '关闭', exact: true }).first().click()
      await expect(settings).toBeHidden()
    }
    const tiers = [
      { label: '小', logical: 20, floor: 16 },
      { label: '中', logical: 22, floor: 18 },
      { label: '大', logical: 30, floor: 26 },
      { label: '超大', logical: 36, floor: 32 },
    ]

    if (surface === 'dialogue') {
      await setPresentation('清晨的光照进房间。')
      for (const tier of tiers) {
        const settings = await chooseSize(tier.label)
        await expect(settings.locator('.adv-dialog-reading')).toHaveCSS('font-size', `${tier.logical}px`)
        await closeSettings(settings)
        await expect(body).toHaveCSS('font-size', `${tier.logical}px`)
        await expect.poll(() => screenFont(name)).toBeCloseTo(tier.logical * 10 / 11, 1)
      }
      await page.screenshot({ path: join(artifacts, `dialogue-normal-${info.project.name}.png`) })

      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => page.locator('#adv-content').evaluate(el => el.clientWidth)).toBe(fixedCanvas ? 1920 : 390)
      for (const tier of tiers) {
        const settings = await chooseSize(tier.label)
        await expect(settings.locator('.adv-dialog-reading')).toHaveCSS('--adv-reading-size', `${tier.logical}px`)
        await closeSettings(settings)
        const expected = fixedCanvas ? tier.floor : tier.logical - 2
        await expect.poll(() => screenFont(body)).toBeCloseTo(expected, 1)
        await expect.poll(() => screenFont(name)).toBeCloseTo(expected * 10 / 11, 1)
        proof.push({ tier: tier.label, body: await screenFont(body), name: await screenFont(name) })
      }
      const settings = await chooseSize('中')
      await closeSettings(settings)
      for (const [key, text] of [
        ['short', '清晨的光照进房间。'],
        ['multiline', '窗边的来信带着清晨的光。我们沿着房间里的线索寻找答案。'],
      ]) {
        await setPresentation(text)
        await expect.poll(() => screenFont(body)).toBeGreaterThanOrEqual(17.9)
        const geometry = await body.evaluate((el) => {
          const stage = el.closest('#adv-content')!.getBoundingClientRect()
          const body = el.getBoundingClientRect()
          const words = el.querySelector('.print-words')!.getBoundingClientRect()
          const name = document.querySelector('.dialog-name')!.getBoundingClientRect()
          const controls = document.querySelector('.dialog-controls-shell')!.getBoundingClientRect()
          const scale = Number(getComputedStyle(el).getPropertyValue('--adv-screen-scale'))
          return { stage: stage.toJSON(), body: body.toJSON(), name: name.toJSON(), controls: controls.toJSON(), lines: words.height / (Number.parseFloat(getComputedStyle(el).lineHeight) * scale) }
        })
        expect(geometry.body.y).toBeGreaterThanOrEqual(geometry.stage.y - 1)
        expect(geometry.name.y).toBeGreaterThanOrEqual(geometry.stage.y - 1)
        expect(geometry.body.y + geometry.body.height).toBeLessThanOrEqual(geometry.controls.y - 1)
        expect(geometry.name.y + geometry.name.height).toBeLessThanOrEqual(geometry.controls.y - 1)
        if (key === 'multiline')
          expect(geometry.lines).toBeGreaterThanOrEqual(1.9)
        proof.push({ key, ...geometry })
        await page.screenshot({ path: join(artifacts, `dialogue-${key}-390-${info.project.name}.png`) })
      }
    }

    if (surface === 'narration') {
      const narration = page.locator('.adv-black .words-wrapper')
      for (const viewport of [{ width: 1920, height: 1080 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport)
        await setPresentation('窗边的来信带着清晨的光。我们沿着房间里的线索寻找答案。', 'narration')
        for (const tier of tiers) {
          const settings = await chooseSize(tier.label)
          await closeSettings(settings)
          const expected = viewport.width === 1920 ? tier.logical : fixedCanvas ? tier.floor : tier.logical - 2
          await expect.poll(() => screenFont(narration)).toBeCloseTo(expected, 1)
          proof.push({ surface: 'narration', width: viewport.width, tier: tier.label, font: await screenFont(narration) })
        }
        const settings = await chooseSize('中')
        await closeSettings(settings)
        const bounds = await narration.boundingBox()
        const controls = await page.locator('.dialog-controls-shell').boundingBox()
        const stage = await page.locator('#adv-content').boundingBox()
        expect(bounds!.y).toBeGreaterThanOrEqual(stage!.y - 1)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(controls!.y - 1)
        proof.push({ surface: 'narration', width: viewport.width, bounds, controls })
        await page.screenshot({ path: join(artifacts, `narration-${viewport.width}-${info.project.name}.png`) })
        if (viewport.width === 390) {
          await setPresentation('清晨的光照进房间。', 'narration')
          const short = await narration.boundingBox()
          expect(short!.y).toBeGreaterThanOrEqual(stage!.y - 1)
          expect(short!.y + short!.height).toBeLessThanOrEqual(controls!.y - 1)
          proof.push({ surface: 'narration', width: 390, key: 'short', bounds: short, controls })
          await page.screenshot({ path: join(artifacts, `narration-short-390-${info.project.name}.png`) })
        }
      }
    }
    await writeFile(join(artifacts, `reading-proof-${surface}-${info.project.name}.json`), JSON.stringify(proof, null, 2))
  })
}

test('keeps portrait choices between the toolbars as the phone resizes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '开始游戏', exact: true }).click()
  await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible()
  await page.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
    const adv = app._context.provides['$advjs-context']
    const options = Array.from({ length: 18 }, (_, i) => ({ id: String(i), label: `选项 ${i + 1} 去车站寻找丢失的信封` }))
    adv.store.$syncRuntime(adv.store.state, { id: 'portrait', kind: 'choices', data: { options } }, adv.store.program!)
  })

  const choices = page.locator('.adv-option')
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await expect(choices.first()).toHaveCSS('font-size', '17px')
    for (const choice of [choices.first(), choices.last()]) {
      await choice.scrollIntoViewIfNeeded()
      await expect(choice).toBeInViewport({ ratio: 1 })
      const rect = (await choice.boundingBox())!
      const toolbar = (await page.locator('.game-toolbar-actions').boundingBox())!
      const controls = (await page.locator('.dialog-controls-shell').boundingBox())!
      expect(rect.height).toBeGreaterThanOrEqual(48)
      expect(rect.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height)
      expect(rect.y + rect.height).toBeLessThanOrEqual(controls.y)
    }
  }
  for (const viewport of [{ width: 568, height: 320 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await choices.first().scrollIntoViewIfNeeded()
    await expect.poll(() => choices.first().evaluate((el) => {
      const toolbar = document.querySelector('.game-toolbar-actions')!.getBoundingClientRect()
      return el.getBoundingClientRect().top >= toolbar.bottom
    })).toBe(true)
    if (viewport.width === 568)
      await expect(choices.first()).toHaveCSS('font-size', '14px')
  }
})

test('pages long portrait dialogue below the character and keeps short choices within reach', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(`${gameUrl}/#/start`)
  await page.getByRole('button', { name: '开始游戏', exact: true }).click()
  await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible()
  await page.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
    const adv = app._context.provides['$advjs-context']
    const guide = adv.resources.charactersMap.get('guide')!
    adv.resources.charactersMap.set('guide', { ...guide, tachies: { default: { src: '/img/characters/xiaoyun.webp' } } })
    adv.resources.tachiesMapRef.value = new Map([['guide', { status: 'default' }]])
    adv.store.$syncRuntime(adv.store.state, {
      id: 'portrait-long',
      kind: 'dialog',
      data: { character: 'guide', text: '风从车站的另一端吹来。我看见一封信，信封上写着你的名字。'.repeat(10) },
    }, adv.store.program!)
  })
  const body = page.locator('.dialog-content')
  const character = page.locator('.tachie-character')
  await expect(character).toBeVisible()
  await body.click()
  await expect(body.locator('.invisible')).toHaveCount(0)
  await expect.poll(async () => {
    const art = (await character.boundingBox())!
    const toolbar = (await page.locator('.game-toolbar-actions').boundingBox())!
    const name = (await page.locator('.dialog-name').boundingBox())!
    return art.height > 100 && art.y >= toolbar.y + toolbar.height && art.y + art.height <= name.y
  }).toBe(true)
  await body.click()
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const settingsButton = page.getByRole('button', { name: '设置', exact: true })
  await settingsButton.click()
  const settings = page.getByRole('dialog', { name: '设置', exact: true })
  await settings.getByRole('tab', { name: '对白', exact: true }).click()
  await settings.getByRole('button', { name: '超大', exact: true }).click()
  await settings.getByRole('button', { name: '关闭', exact: true }).first().click()
  await expect(body).toHaveCSS('font-size', '34px')
  const text = (await body.boundingBox())!
  const controls = (await page.locator('.dialog-controls-shell').boundingBox())!
  expect(text.height).toBeGreaterThanOrEqual(102)
  expect(text.y + text.height).toBeLessThan(controls.y)
  await page.evaluate(() => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
    const adv = app._context.provides['$advjs-context']
    adv.store.$syncRuntime(adv.store.state, {
      id: 'portrait-short',
      kind: 'choices',
      data: { options: [{ id: 'one', label: '打开信封' }, { id: 'two', label: '离开车站' }] },
    }, adv.store.program!)
  })
  const first = page.locator('.adv-option').first()
  await expect(first).toBeVisible()
  const firstTop = (await first.boundingBox())!.y
  expect(firstTop).toBeGreaterThan(568 / 2)
  await expect.poll(async () => {
    const art = (await character.boundingBox())!
    return art.y + art.height
  }).toBeLessThanOrEqual(firstTop)
})

test.describe('phone touch controls', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } })

  test('keeps system and dialogue actions separate through four turns and restores a quick save', async ({ page }) => {
    await page.goto(`${gameUrl}/#/start`)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('开始游戏').tap()
    await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible()
    const opening = page.locator('.adv-black')
    await expect(opening).toBeVisible()
    await button('快速存档').tap()
    await expect(page.getByRole('status')).toHaveText('已快速存档')
    // Reveal and then advance the opening before restoring it in landscape.
    await opening.tap()
    if (await opening.isVisible())
      await opening.tap()
    await expect(page.locator('.adv-dialog-box')).toBeVisible()
    const toolbar = page.locator('.game-toolbar-actions')
    const footer = page.locator('.dialog-controls-shell')
    for (const turn of [1, 2, 3, 4]) {
      await button('旋转画面').tap()
      await expect.poll(async () => {
        const top = (await toolbar.boundingBox())!
        const bottom = (await footer.boundingBox())!
        return [
          top.x > bottom.x + bottom.width,
          top.y > bottom.y + bottom.height,
          bottom.x > top.x + top.width,
          bottom.y > top.y + top.height,
        ][turn - 1]
      }).toBe(true)
      await expect(button('设置')).toBeInViewport({ ratio: 1 })
    }
    await page.setViewportSize({ width: 568, height: 320 })
    await button('设置').tap()
    const dialog = page.getByRole('dialog', { name: '设置' })
    await dialog.getByRole('tab', { name: '音频' }).tap()
    await expect(dialog.getByRole('tabpanel', { name: '音频' })).toBeVisible()
    await dialog.getByRole('button', { name: '关闭', exact: true }).first().tap()
    await expect(dialog).toBeHidden()
    await button('快速读档').tap()
    await expect(page.getByRole('status')).toHaveText('已加载快速存档')
    await expect(opening).toBeVisible()
  })

  test('pages long dialogue and narration between the toolbars after changing orientation', async ({ page }) => {
    await page.goto(`${gameUrl}/#/start`)
    await page.getByRole('button', { name: '开始游戏', exact: true }).tap()
    await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible()
    for (const kind of ['dialog', 'narration'] as const) {
      await page.evaluate((kind) => {
        const app = (document.querySelector('#app') as unknown as { __vue_app__: { _context: { provides: Record<string, AdvContext> } } }).__vue_app__
        const adv = app._context.provides['$advjs-context']
        adv.store.$syncRuntime(adv.store.state, {
          id: `long-${kind}`,
          kind,
          data: { character: 'guide', text: '风从车站的另一端吹来，信封上写着你的名字。'.repeat(22) },
        }, adv.store.program!)
      }, kind)
      const body = page.locator(kind === 'dialog' ? '.dialog-content' : '.adv-black .words-wrapper')
      await body.tap()
      await expect(body.locator('.invisible')).toHaveCount(0)
      for (const viewport of [{ width: 568, height: 320 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport)
        await expect.poll(() => body.evaluate((el) => {
          const toolbar = document.querySelector('.game-toolbar-actions')!.getBoundingClientRect()
          const controls = document.querySelector('.dialog-controls-shell')!.getBoundingClientRect()
          const text = el.getBoundingClientRect()
          const name = el.closest('.adv-dialog-box')?.querySelector('.dialog-name')?.getBoundingClientRect()
          return (!name || (name.top >= toolbar.bottom && name.bottom <= controls.top))
            && text.top >= toolbar.bottom && text.bottom <= controls.top && el.scrollHeight > el.clientHeight
        })).toBe(true)
        await body.evaluate(el => el.scrollTop = 0)
        await body.tap()
        await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      }
    }
  })
})
