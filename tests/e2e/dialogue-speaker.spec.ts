import type { AdvCharacter } from '@advjs/types'
import type { Page } from '@playwright/test'
import type { AdvContext } from '../../packages/client/types/context'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { compileMarkdownProgram } from '@advjs/core/compiler'
import { expect, test } from '@playwright/test'

const gameUrl = process.env.ADV_TEST_GAME_URL || 'http://localhost:3333'
const root = resolve(import.meta.dirname, '../..')
const stage = (operation: object) => ['```advnode', JSON.stringify([operation]), '```'].join('\n')
const background = stage({ type: 'background', url: '/speaker/room.svg' })
const story = [
  background,
  '@小云\n刚才敲窗户的是你吗？',
  '@信使（happy）\n是我！有一封从明天寄来的信。',
  '@广播\n末班船已经靠岸。',
  stage({ type: 'tachie', enter: [{ name: 'guide', position: 'left', scale: 0.95 }, { name: '信使', position: 'right', status: 'default', mirror: true }] }),
  '@向导\n寄件人写的也是我的名字。',
  '@post（happy）\n那就由今天的你来拆吧。',
  '> 窗外的雨停了。',
  stage({ type: 'tachie', exit: ['guide', '信使'] }),
  '@向导\n明天见。',
  '- [开信](#letter)\n- [收好](#keep)',
  '## 开信 {#letter}',
  '读完了。',
  '## 收好 {#keep}',
  '好好收着。',
].join('\n\n')

async function play(page: Page, content: string) {
  const { program, diagnostics } = await compileMarkdownProgram({ id: 'dialogue-speaker', chapters: [{ id: 'intro', content }] })
  expect(diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
  const images = {
    'room.svg': 'demo/starter/public/img/room.svg',
    'guide.webp': 'demo/love/public/img/characters/yun-alpha-compressed.webp',
    'post.webp': 'demo/starter/public/img/characters/xiaoyun.webp',
    'happy.webp': 'demo/love/public/img/characters/yun-good-alpha-compressed.webp',
  }
  for (const [name, file] of Object.entries(images))
    await page.route(`**/speaker/${name}`, route => route.fulfill({ path: resolve(root, file) }))
  // The dev player wraps its initial config in Vue readonly(). Use the actual
  // HMR data ref to install a new fixture without mutating the dev proxy.
  let dataModule = ''
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin === new URL(gameUrl).origin && url.pathname.endsWith('/client/compiler/data.ts'))
      dataModule = url.href
  })
  await page.goto(`${gameUrl}/#/game`)
  await expect(page.locator('.adv-black, .adv-dialog-box')).toBeVisible({ timeout: 15000 })
  await page.evaluate(async ({ compiledProgram, dataModule }) => {
    const adv = (window as unknown as { $adv: AdvContext }).$adv
    const characters: AdvCharacter[] = [
      { id: 'guide', name: '向导', aliases: ['小云'], tachies: { default: { src: '/speaker/guide.webp' }, missing: { src: '/speaker/missing.webp' } } },
      { id: 'post', name: '信使', tachies: { default: { src: '/speaker/post.webp' }, happy: { src: '/speaker/happy.webp' } } },
      { id: 'radio', name: '广播' },
    ]
    if (dataModule) {
      const { advDataRef } = await import(dataModule)
      advDataRef.value = { ...advDataRef.value, gameConfig: { ...adv.gameConfig.value, characters } }
    }
    else {
      adv.gameConfig.value.characters.splice(0, adv.gameConfig.value.characters.length, ...characters)
    }
    await adv.init({ compiledProgram, persistence: false })
    await adv.runtime.start()
  }, { compiledProgram: program!, dataModule })
  await expect(page.locator('.adv-dialog-box')).toHaveAttribute('data-character-id', 'guide')
}

async function capture(page: Page, name: string) {
  const directory = process.env.ADVJS_PLAYER_SCREENSHOTS
  if (!directory)
    return
  await mkdir(directory, { recursive: true })
  await page.screenshot({ path: join(directory, `${name}.png`), animations: 'disabled' })
}

test.use({ locale: 'zh-CN' })
test('continue chevron waits for print, respects motion and stays outside scrolling text and choices', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const paragraph = '风从车站吹来，远处的汽笛响了两声。'.repeat(18)
  await play(page, [background, `@小云\n${paragraph}`, '- [读信](#letter)\n- [收好](#keep)', '## 来信 {#letter}', '寄给明天。', '## 收好 {#keep}', '下次再看。'].join('\n\n'))
  const body = page.locator('.dialog-content')
  const cue = page.locator('.typed-cursor')
  await expect(body.locator('.invisible').first()).toBeAttached()
  await expect(cue).toHaveCount(0)
  await body.click()
  await expect(cue).toBeVisible()
  await expect(cue).toHaveAttribute('aria-hidden', 'true')
  await expect(cue).toHaveCSS('animation-name', 'adv-dialog-continue')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(cue).toHaveCSS('animation-name', 'none')
  await body.click()
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  for (const [width, height] of [[320, 568], [844, 390], [1366, 768]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => cue.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const controls = document.querySelector('.dialog-controls')!.getBoundingClientRect()
      const text = document.querySelector('.dialog-content')!
      const line = Number.parseFloat(getComputedStyle(text).lineHeight)
      const range = document.createRange()
      range.selectNodeContents(text)
      return rect.right <= innerWidth && rect.top > 0 && rect.bottom < controls.top
        && Math.abs(text.scrollTop - Math.round(text.scrollTop / line) * line) <= 1
        && !Array.from(range.getClientRects()).some(item => item.right > rect.left && item.top < rect.bottom && item.bottom > rect.top)
    })).toBe(true)
    await capture(page, `dialogue-continue-${width}`)
  }
  await page.evaluate(async () => {
    await (window as unknown as { $adv: AdvContext }).$adv.runtime.next()
  })
  await expect(page.locator('.adv-option').first()).toBeVisible()
  await expect(cue).toHaveCount(0)
})

test('a missing expression falls back once and a missing default never shows a broken image', async ({ page }) => {
  await page.route('**/speaker/missing.webp', route => route.fulfill({ status: 404 }))
  await play(page, '@小云（missing）\n有人吗？')
  const slot = page.locator('.tachie-slot')
  await expect(slot).toHaveAttribute('data-tachie-status', 'default')
  await expect(slot.locator('img')).toHaveAttribute('src', '/speaker/guide.webp')
  await slot.locator('img').dispatchEvent('error')
  await expect(slot.locator('img')).toHaveCount(0)
  await expect(page.locator('.dialog-name')).toHaveText('向导')
})

for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`speaker, portrait and restored stage stay in sync at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await play(page, story)
    const slots = page.locator('.tachie-slot:not(.is-leaving)')
    const active = slots.filter({ has: page.locator('.tachie-character.active') })
    const line = page.locator('.adv-dialog-box')
    const next = () => page.evaluate(async () => {
      await (window as unknown as { $adv: AdvContext }).$adv.runtime.next()
    })
    const ready = async (id: string, name: string) => {
      await expect(line.locator('.dialog-name')).toHaveText(name)
      await expect(active).toHaveAttribute('data-character-id', id)
      await expect.poll(() => active.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
      await expect(line.locator('.print-words .invisible')).toHaveCount(0)
    }
    await ready('guide', '向导')
    await expect(active).toHaveAttribute('data-position', 'center')
    await capture(page, `speaker-auto-${viewport.width}`)
    await next()
    await ready('post', '信使')
    await expect(active).toHaveAttribute('data-tachie-status', 'happy')
    await expect(page.locator('.tachie-slot')).toHaveCount(1)
    const saved = await page.evaluate(() => (window as unknown as { $adv: AdvContext }).$adv.runtime.snapshot())
    expect(saved.state.stage.tachies).toEqual({})
    await next()
    await expect(line.locator('.dialog-name')).toHaveText('广播')
    await expect(slots).toHaveCount(0)
    await next()
    await ready('guide', '向导')
    await expect(slots).toHaveCount(2)
    await expect(active).toHaveAttribute('data-position', 'left')
    await next()
    await ready('post', '信使')
    await expect(active).toHaveAttribute('data-position', 'right')
    await expect(active).toHaveAttribute('data-tachie-status', 'default')
    await expect(active).toHaveCSS('--adv-tachie-mirror', '-1')
    await capture(page, `speaker-pair-${viewport.width}`)
    await next()
    await expect(page.locator('.adv-black')).toBeVisible()
    await expect(active).toHaveCount(0)
    await next()
    await expect(line.locator('.dialog-name')).toHaveText('向导')
    await expect(page.locator('.tachie-slot')).toHaveCount(0)
    await page.evaluate(() => {
      const { runtime } = (window as unknown as { $adv: AdvContext }).$adv
      runtime.back()
      runtime.back()
      runtime.back()
    })
    await ready('guide', '向导')
    await page.evaluate(() => {
      (window as unknown as { $adv: AdvContext }).$adv.runtime.forward()
    })
    await ready('post', '信使')
    await page.evaluate((snapshot) => {
      (window as unknown as { $adv: AdvContext }).$adv.runtime.restore(snapshot)
    }, saved)
    await ready('post', '信使')
    await expect(active).toHaveAttribute('data-tachie-status', 'happy')
    await expect(slots).toHaveCount(1)
  })
}
