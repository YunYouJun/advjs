import type { Locator } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { offlineArt } from '../story-art'
import { itinerary } from './fixtures'

const oldKey = 'advjs:star-letter:1'
const activeKey = 'advjs:star-letter:active'

test.beforeEach(async ({ context, baseURL }) => {
  await offlineArt(context, baseURL!)
})

for (const { secret, posts } of [
  { secret: false, posts: false },
  { secret: true, posts: false },
  { secret: false, posts: true },
  { secret: true, posts: true },
]) {
  const name = secret ? 'completes the illustrated journey including channel 7 using only the keyboard' : 'delivers the letter without calibration on a phone'
  test(posts ? `${name} and answers all six postcards` : name, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    const scripts: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'script')
        scripts.push(request.url())
    })
    await page.setViewportSize({ width: 390, height: 844 })
    if (!secret) {
      await page.route('**/*.webp', route => route.abort())
    }
    await page.goto('/')
    const button = (name: string | RegExp) => page.getByRole('button', { name })
    async function tabTo(target: Locator) {
      await expect(target).toBeEnabled()
      for (let n = 0; n < 12; n++) {
        if (await target.evaluate(element => element === document.activeElement))
          return
        await page.keyboard.press('Tab')
      }
      throw new Error(`Keyboard cannot reach ${target}`)
    }
    async function play(target: Locator) {
      if (secret) {
        await tabTo(target)
        await page.keyboard.press('Enter')
      }
      else {
        await target.click()
      }
    }
    if (secret) {
      await expect(page.locator('.art')).toBeVisible()
      await expect.poll(() => page.locator('.portrait').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    }
    await play(button('开始旅程'))
    const line = page.locator('.line')
    const option = page.locator('.options button')
    const next = button(/^下一站/)
    const dial = page.getByRole('slider')
    const heading = page.locator('h2')
    async function read() {
      for (let i = 0; i < 24; i++) {
        await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
        await expect(line.or(option.first()).or(next).or(dial).or(heading)).toBeVisible()
        if (!await line.isVisible())
          return
        await play(line)
      }
      throw new Error('Too many lines between decisions')
    }
    async function restore() {
      await page.reload()
      await play(button('继续旅程'))
    }
    const paths = itinerary(secret)
    for (const [station, path] of paths.entries()) {
      for (const pick of path) {
        await read()
        if (station === 0)
          expect(scripts.filter(url => /after-school|observatory|hamster-summer|life-sim|beyond-the-map|\/letter-/.test(url))).toEqual([])
        if (await dial.isVisible()) {
          await restore()
          await tabTo(dial)
          await page.keyboard.press('End')
          await page.keyboard.press('ArrowLeft')
          await page.keyboard.press('ArrowLeft')
          await play(button('发送读数'))
          await expect(line).toContainText('小云的报站声')
          await read()
        }
        await play(option.nth(pick))
      }
      await read()
      await expect(next).toBeVisible()
      if (posts) {
        const card = button(/^票背来信/)
        await play(card)
        await expect(line).toBeVisible()
        await read()
        if (station === 0 || station === 4) {
          await restore()
          await expect(option).toHaveCount(2)
        }
        await play(option.nth(secret ? 0 : 1))
        await read()
        await expect(card).toHaveCount(0)
      }
      await play(next)
      await expect(next).toHaveCount(0)
      if (station === 2) {
        await read()
        await restore()
        await expect(option.first()).toBeVisible()
      }
    }
    await read()
    await expect(option).toHaveCount(secret ? 2 : 1)
    await play(option.last())
    await read()
    await expect(heading).toContainText(secret ? '欢迎回来' : '明日再会')
    await restore()
    await expect(heading).toContainText(secret ? '欢迎回来' : '明日再会')
    const bonus = button(/^终章加笔/)
    if (posts) {
      await play(bonus)
      await expect(line).toContainText('蓝纸')
      await play(line)
      await expect(line).toContainText('ADV.JS')
      await play(line)
      await expect(line).toContainText(secret ? '你签下的名字' : '橘子味')
      await restore()
      await expect(line).toContainText(secret ? '你签下的名字' : '橘子味')
      await read()
      await play(option.nth(secret ? 1 : 0))
      await read()
      await expect(heading).toContainText(secret ? '欢迎回来' : '明日再会')
    }
    else {
      expect(scripts.filter(url => /\/(?:tram|romance|book|life|fantasy|scifi)-\w{5}/.test(url))).toEqual([])
    }
    await expect(bonus).toHaveCount(0)
    await play(button('回到封面'))
    await play(button('开始旅程'))
    await play(button('保留旧档并开始'))
    await expect(line).toContainText('云乐坊')
    expect(errors).toEqual([])
  })
}

for (const fault of ['abort', '404', 'reload']) {
  test(`keeps the last stop and retries after a chapter download failure (${fault})`, async ({ page }) => {
    let downloads = 0
    page.on('request', (request) => {
      if (/after-school-.*\.js/.test(request.url()))
        downloads++
    })
    await page.route('**/after-school-*.js', route => fault === '404' ? route.fulfill({ status: 404 }) : route.abort(), { times: fault === 'reload' ? 2 : 1 })
    await page.goto('/')
    await page.getByRole('button', { name: '开始旅程' }).click()
    const line = page.locator('.line')
    await expect(line).toBeVisible()
    while (await line.isVisible()) {
      await line.click()
      await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
    }
    await page.getByRole('button', { name: '在旧书店下车' }).click()
    await expect(line).toBeVisible()
    while (await line.isVisible()) {
      await line.click()
      await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
    }
    const next = page.getByRole('button', { name: /下一站.*放课后/ })
    await next.click()
    await expect(page.getByRole('alert')).toContainText('检查网络')
    await expect(next).toBeEnabled()
    const reload = page.getByRole('button', { name: '刷新后继续' })
    await expect(reload).toHaveCount(0)
    if (fault === 'reload') {
      await next.click()
      await reload.click()
      await page.getByRole('button', { name: '继续旅程' }).click()
    }
    await next.click()
    await expect(line).toContainText('林夏')
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(downloads).toBe(fault === 'reload' ? 3 : 2)
  })
}

test('recovers an illustration independently of the script and retains the good download', async ({ page }) => {
  let portraits = 0
  page.on('request', (request) => {
    if (request.url().includes('xiaoyun-conductor'))
      portraits++
  })
  await page.route('**/midnight-bay*.webp', route => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } }), { times: 1 })
  await page.goto('/')
  await page.getByRole('button', { name: '插画未载入 · 重试' }).click()
  await expect(page.locator('.art')).toBeVisible()
  await expect(page.locator('.portrait')).toBeVisible()
  expect(portraits).toBe(1)
  await page.getByRole('button', { name: '开始旅程' }).click()
  await expect(page.locator('.line')).toBeVisible()
})

test('leaves an unreadable legacy slot untouched', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('advjs:star-letter:1', 'bad json'))
  await page.goto('/')
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.getByRole('alert')).toContainText('保留原档')
  expect(await page.evaluate(() => localStorage.getItem('advjs:star-letter:1'))).toBe('bad json')
})

test('a stale tab keeps a separate branch and cannot roll back the active ticket', async ({ page, context }) => {
  await context.route('**/*.webp', route => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: '开始旅程' }).click()
  await expect(page.locator('.line')).toBeVisible()
  const older = await context.newPage()
  await older.goto('/')
  await older.getByRole('button', { name: '继续旅程' }).click()
  await expect(older.locator('.line')).toBeVisible()
  for (let i = 0; i < 3; i++)
    await page.locator('.line').click()
  const bookshop = page.getByRole('button', { name: '在旧书店下车' })
  await expect(bookshop).toBeVisible()
  await older.locator('.line').click()
  await expect(older.getByRole('alert')).toContainText('另一页')
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(bookshop).toBeVisible()
  const head = await older.evaluate(key => localStorage.getItem(key), activeKey)
  await older.evaluate((key) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (id, value) {
      if (id === key) {
        Storage.prototype.setItem = write
        throw new DOMException('full', 'QuotaExceededError')
      }
      write.call(this, id, value)
    }
  }, activeKey)
  await older.getByRole('button', { name: '另存为分支' }).click()
  await expect(older.locator('footer')).toContainText('两份进度已保留')
  expect(await older.evaluate(key => localStorage.getItem(key), activeKey)).toBe(head)
  await older.getByRole('button', { name: '另存为分支' }).click()
  await expect(older.locator('.line')).toContainText('我是小云')
  await older.reload()
  await older.getByRole('button', { name: '继续旅程' }).click()
  await expect(older.locator('.line')).toContainText('我是小云')
})

async function oldTicket(name: string) {
  return readFile(new URL(`./tickets/${name}.json`, import.meta.url), 'utf8')
}

for (const sample of ['early', 'choice', 'night', 'promised', 'activity', 'letter', 'home', 'tomorrow']) {
  test(`restores the original ${sample} ticket, verifies the new slot and keeps the original bytes`, async ({ page }) => {
    const raw = await oldTicket(sample)
    const requests: string[] = []
    page.on('request', (r) => {
      if (r.resourceType() === 'script')
        requests.push(r.url())
    })
    await page.goto('/')
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [oldKey, raw])
    await page.reload()
    const resume = page.getByRole('button', { name: '继续旅程' })
    await resume.click()
    await expect(page.locator('nav')).toBeVisible()
    const changed = ['letter', 'home', 'tomorrow'].includes(sample)
    expect(requests.some(url => url.includes('/upgrades-'))).toBe(changed)
    expect(requests.some(url => url.includes('/letter-v1-'))).toBe(changed)
    expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(raw)
    const active = await page.evaluate(key => localStorage.getItem(key), activeKey)
    expect(active).toBeTruthy()
    await page.reload()
    await resume.click()
    await expect(page.locator('nav')).toBeVisible()
    expect(await page.evaluate(key => localStorage.getItem(key), activeKey)).toBe(active)
    if (sample === 'early') {
      await expect(page.locator('.line')).toContainText('环游票')
    }
    else if (sample === 'choice') {
      await page.getByRole('button', { name: '在旧书店下车' }).click()
      await expect(page.locator('.line')).toContainText('林夏')
    }
    else if (sample === 'night') {
      await expect(page.locator('.art')).toHaveClass(/night/)
      await page.locator('.line').click()
      await expect(page.locator('.panel')).toContainText('敲击声')
    }
    else if (sample === 'promised') {
      await expect(page.locator('.panel')).toContainText('答应明天还来')
    }
    else if (sample === 'activity') {
      const dial = page.getByRole('slider')
      await dial.press('End')
      await dial.press('ArrowLeft')
      await dial.press('ArrowLeft')
      await page.getByRole('button', { name: '发送读数' }).click()
      await expect(page.locator('.line')).toContainText('小云的报站声')
    }
    else if (sample === 'letter') {
      await page.getByRole('button', { name: /邀请小云/ }).click()
      await expect(page.locator('.line')).toContainText('小仓鼠')
    }
    else {
      await expect(page.locator('h2')).toContainText(sample === 'home' ? '欢迎回来' : '明日再会')
    }
  })
}

test('asks before a structural restart, lets the player cancel, then reconstructs the night memory', async ({ page }) => {
  const raw = await oldTicket('before-cg')
  await page.goto('/')
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [oldKey, raw])
  await page.reload()
  const resume = page.getByRole('button', { name: '继续旅程' })
  await resume.click()
  await expect(page.getByRole('alert')).toContainText('敲笼子')
  await page.getByRole('button', { name: '取消' }).click()
  expect(await page.evaluate(key => localStorage.getItem(key), activeKey)).toBeNull()
  await resume.click()
  await page.getByRole('button', { name: '确认重启并另存' }).click()
  await expect(page.locator('.art')).toHaveClass(/night/)
  await page.locator('.line').click()
  await expect(page.locator('.panel')).toContainText('敲击声')
  expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(raw)
})

test('rejects unknown versions, exports the exact original and imports a separate validated ticket', async ({ page }) => {
  const unknown = JSON.parse(await oldTicket('choice'))
  unknown.snapshot.program.hash = 'not-a-shipped-release'
  const raw = JSON.stringify(unknown)
  await page.goto('/')
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [oldKey, raw])
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.getByRole('alert')).toContainText('已保留原档')
  await page.getByRole('button', { name: '我的车票' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出', exact: true }).click()
  expect(await readFile(await (await download).path(), 'utf8')).toBe(raw)
  await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('./tickets/choice.json', import.meta.url)))
  await expect(page.getByRole('button', { name: '在旧书店下车' })).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(raw)
})

test('does not activate a migration when publishing the new slot fails', async ({ page }) => {
  const raw = await oldTicket('letter')
  await page.goto('/')
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [oldKey, raw])
  await page.reload()
  await page.evaluate((key) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (id, value) {
      if (id === key)
        throw new DOMException('full', 'QuotaExceededError')
      write.call(this, id, value)
    }
  }, activeKey)
  const resume = page.getByRole('button', { name: '继续旅程' })
  await resume.click()
  await expect(page.getByRole('alert')).toContainText('原档已保留')
  expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(raw)
  expect(await page.evaluate(key => localStorage.getItem(key), activeKey)).toBeNull()
  await page.reload()
  await resume.click()
  await expect(page.getByRole('button', { name: /邀请小云/ })).toBeVisible()
})

for (const delayed of [false, true]) {
  test(delayed ? 'a stale storage cache after Web Lock handoff cannot replace an issued revision' : 'simultaneous choices keep both paths and explicitly resolve the conflict', async ({ page, context }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '开始旅程' }).click()
    for (let i = 0; i < 3; i++)
      await page.locator('.line').click()
    await expect(page.locator('.options')).toBeVisible()
    const second = await context.newPage()
    await second.goto('/')
    await second.getByRole('button', { name: '继续旅程' }).click()
    await expect(second.locator('.options')).toBeVisible()
    if (delayed) {
    // A process can acquire the Web Lock before the preceding storage event arrives.
      await second.evaluate((active) => {
        const slot = `advjs:star-letter:2:${localStorage.getItem(active)}`
        const header = localStorage.getItem(slot)
        const read = Storage.prototype.getItem
        Storage.prototype.getItem = function (key) {
          return key === slot ? header : read.call(this, key)
        }
        Object.assign(window, {
          publishStorage() {
            Storage.prototype.getItem = read
          },
        })
      }, activeKey)
      await page.locator('.options button').first().click()
      await expect(page.locator('.line')).toContainText('书店老板')
      await second.locator('.options button').last().click()
    }
    else {
      await Promise.all([page.locator('.options button').first().click(), second.locator('.options button').last().click()])
    }
    await Promise.all([page, second].map(p => expect(p.locator('main')).toHaveAttribute('aria-busy', 'false')))
    if (delayed)
      await second.evaluate(() => (window as unknown as { publishStorage: () => void }).publishStorage())
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage)
      .filter(name => /^advjs:star-letter:2:\d/.test(name))
      .map(name => JSON.parse(localStorage.getItem(name)!).cursor)
      .map(({ chapterId, nodeId }) => `${chapterId}#${nodeId}`)
      .sort())).toEqual(['clock#node-1', 'tram#node-7'])
    await expect.poll(async () => (await Promise.all([page, second].map(p => p.getByRole('alert').count()))).reduce((a, b) => a + b)).toBe(1)
    const older = await second.getByRole('alert').isVisible() ? second : page
    const latest = older === page ? second : page
    await expect(older.getByRole('alert')).toContainText('另一页')
    await older.getByRole('button', { name: '载入最新进度' }).click()
    await expect(older.locator('.line')).toHaveText((await latest.locator('.line').textContent())!)
    await older.getByRole('button', { name: '返回封面' }).click()
    await older.getByRole('button', { name: '我的车票' }).click()
    await expect(older.getByRole('listitem')).toHaveCount(2)
  })
}

for (const feature of ['Web Locks', 'IndexedDB']) {
  test(`a browser without ${feature} forks the first write from a shared slot`, async ({ page, context }) => {
    await context.addInitScript((feature) => {
      if (feature === 'Web Locks') {
        Object.defineProperty(navigator, 'locks', { value: undefined })
      }
      else {
        Object.defineProperty(window, 'indexedDB', {
          get() {
            throw new DOMException('blocked', 'SecurityError')
          },
        })
      }
    }, feature)
    await page.goto('/')
    await page.getByRole('button', { name: '开始旅程' }).click()
    await expect(page.locator('.line')).toBeVisible()
    const id = await page.evaluate(key => localStorage.getItem(key), activeKey)
    const other = await context.newPage()
    await other.goto('/')
    await other.getByRole('button', { name: '继续旅程' }).click()
    await other.locator('.line').click()
    await expect(other.locator('.line')).toContainText('我是小云')
    expect(await page.evaluate(key => localStorage.getItem(key), activeKey)).not.toEqual(id)
    await other.getByRole('button', { name: '返回封面' }).click()
    await other.getByRole('button', { name: '我的车票' }).click()
    await expect(other.getByRole('listitem')).toHaveCount(2)
    await other.getByRole('listitem').last().getByRole('button', { name: '读取' }).click()
    await expect(other.locator('.line')).toContainText('环游票')
  })
}

test('releases the reserved revision after a failed publication so a retry uses the same slot', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '开始旅程' }).click()
  await expect(page.locator('.line')).toBeVisible()
  const slot = await page.evaluate((key) => {
    const slot = `advjs:star-letter:2:${localStorage.getItem(key)}`
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === slot) {
        Storage.prototype.setItem = write
        throw new DOMException('full', 'QuotaExceededError')
      }
      write.call(this, key, value)
    }
    return slot
  }, activeKey)
  await page.locator('.line').click()
  await expect(page.getByRole('alert')).toContainText('原档已保留')
  const summary = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), slot)
  expect((await summary()).metadata.revision).toBe(1)
  await page.getByRole('button', { name: '重试存档' }).click()
  await expect(page.locator('footer')).toContainText('已自动存档')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(await summary()).toMatchObject({ metadata: { revision: 2 }, cursor: { nodeId: 'node-3' } })
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.locator('.line')).toContainText('我是小云')
})

test('allows reading and exporting the current ticket when browser storage is completely denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '开始旅程' }).click()
  await expect(page.getByRole('alert')).toContainText('无法写入')
  await page.locator('.line').click()
  await expect(page.locator('.line')).toContainText('我是小云')
  await page.getByRole('button', { name: '我的车票' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出未保存的进度' }).click()
  const ticket = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(ticket.snapshot.state.cursor.nodeId).toBe('node-3')
})

test('quota failure during play keeps the prior generation and offers the unsaved ticket', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '开始旅程' }).click()
  await expect(page.locator('.line')).toBeVisible()
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('advjs:star-letter:2:'))
        throw new DOMException('full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await page.locator('.line').click()
  await expect(page.getByRole('alert')).toContainText('原档已保留')
  await page.getByRole('button', { name: '我的车票' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出未保存的进度' }).click()
  const ticket = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(ticket.snapshot.state.cursor.nodeId).toBe('node-3')
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.locator('.line')).toContainText('环游票')
})

test('rebuilds lost cross-station metadata and can import past an unreadable active slot', async ({ page }) => {
  const raw = await oldTicket('activity')
  await page.goto('/')
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [oldKey, raw])
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.getByRole('slider')).toBeVisible()
  const key = await page.evaluate(active => `advjs:star-letter:2:${localStorage.getItem(active)}`, activeKey)
  await page.evaluate(key => localStorage.removeItem(key), key)
  await page.reload()
  await page.getByRole('button', { name: '继续旅程' }).click()
  await expect(page.getByRole('slider')).toBeVisible()
  const future = JSON.stringify({ storageVersion: 99 })
  await page.evaluate(([k, value]) => localStorage.setItem(k, value), [key, future])
  await page.reload()
  await page.getByRole('button', { name: '我的车票' }).click()
  await expect(page.getByText('原版车票')).toBeVisible()
  await expect(page.getByText(/无法读取的车票/)).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出原始档' }).click()
  const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(backup).toMatchObject({ format: 'star-letter-recovery-1', header: future })
  expect(backup.bodies).toHaveLength(1)
  expect(JSON.parse(backup.bodies[0].raw).snapshot.state.pendingActivity).toBeTruthy()
  await expect(page.getByRole('alert')).toContainText('仅供修复')
  await page.getByLabel('备份文件').setInputFiles({ name: 'ticket.json', mimeType: 'application/json', buffer: Buffer.from(raw) })
  await expect(page.getByRole('slider')).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(future)
  expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(raw)
})

for (const retry of ['next line', 'retry button']) {
  test(`keeps the original when a new trip's first save exceeds quota and the ${retry} succeeds`, async ({ page }) => {
    await page.goto('/')
    const button = (name: string) => page.getByRole('button', { name })
    await button('开始旅程').click()
    await page.locator('.line').click()
    await page.locator('.line').click()
    await page.locator('.line').click()
    await button('在旧书店下车').click()
    await expect(page.locator('.line')).toContainText('书店老板')
    const old = await page.evaluate((key) => {
      const id = localStorage.getItem(key)!
      return { id, slot: Object.entries(localStorage).filter(([k]) => k.includes(id)) }
    }, activeKey)
    await button('返回封面').click()
    await button('开始旅程').click()
    await page.evaluate(() => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('advjs:star-letter:2:')) {
          Storage.prototype.setItem = write
          throw new DOMException('full', 'QuotaExceededError')
        }
        write.call(this, key, value)
      }
    })
    await button('保留旧档并开始').click()
    await expect(page.getByRole('alert')).toContainText('原档已保留')
    await expect(page.locator('.line')).toContainText('环游票')
    if (retry === 'next line')
      await page.locator('.line').click()
    else
      await button('重试存档').click()
    await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByText('已自动存档')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(await page.evaluate(key => localStorage.getItem(key), activeKey)).not.toBe(old.id)
    for (const [key, value] of old.slot)
      expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(value)
    await page.reload()
    await button('继续旅程').click()
    await expect(page.locator('.line')).toContainText(retry === 'next line' ? '我是小云' : '环游票')
  })
}
