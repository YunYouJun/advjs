import process from 'node:process'
import { expect, test } from '@playwright/test'
import { offlineArt } from '../story-art'
import { itinerary } from './fixtures'

interface Probe {
  created: number
  revoked: number
  longTasks: number
  longest: number
}

type InstrumentedWindow = Window & { __advProbe?: Probe }

test('continuously plays both endings in one tab with real image eviction', async ({ page, context, browser, baseURL }) => {
  const minutes = Number(process.env.ADV_SOAK_MINUTES)
  test.skip(!minutes, 'Set ADV_SOAK_MINUTES for an isolated duration run')
  if (!Number.isFinite(minutes) || minutes <= 0)
    throw new Error('Expected a positive duration')
  const postcards = process.env.ADV_SOAK_POSTS === '1'
  const duration = Math.ceil(minutes * 60_000)
  test.setTimeout(duration + 180_000)
  await offlineArt(context, baseURL!, true)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    const stats = { created: 0, revoked: 0, longTasks: 0, longest: 0 }
    const host = window as InstrumentedWindow
    host.__advProbe = stats
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = (value) => {
      stats.created++
      return createObjectURL(value)
    }
    URL.revokeObjectURL = (url) => {
      stats.revoked++
      revokeObjectURL(url)
    }
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver((entries) => {
        for (const task of entries.getEntries()) {
          stats.longTasks++
          stats.longest = Math.max(stats.longest, task.duration)
        }
      }).observe({ type: 'longtask' })
    }
  })
  const client = await context.newCDPSession(page)
  await client.send('Performance.enable')
  const begin = Date.now()
  const button = (name: string | RegExp) => page.getByRole('button', { name })
  const line = page.locator('.line')
  const option = page.locator('.options button')
  const next = button(/^下一站/)
  const dial = page.getByRole('slider')
  const heading = page.locator('h2')
  let actions = 0
  const rests = minutes >= 5 ? 1000 : 0
  async function read() {
    for (let n = 0; n < 32; n++) {
      await expect(page.locator('main')).toHaveAttribute('aria-busy', 'false')
      await expect(line.or(option.first()).or(next).or(dial).or(heading)).toBeVisible()
      if (!await line.isVisible())
        return
      // Pace the duration run like a quick reader without relaxing readiness checks.
      if (rests)
        await page.waitForTimeout(rests)
      await line.click()
      actions++
    }
    throw new Error('Too many uninterrupted lines')
  }

  async function reply(secret: boolean, bonus = false) {
    await button(bonus ? /^终章加笔/ : /^票背来信/).click()
    await expect(line).toBeVisible()
    await read()
    await option.nth(secret ? 0 : 1).click()
    await read()
    actions += 2
  }

  await page.goto('/')
  let trips = 0
  let peakHeap = 0
  let initialNodes: number | undefined
  do {
    const secret = trips % 2 === 1
    await button('开始旅程').click()
    if (trips)
      await button('保留旧档并开始').click()
    for (const path of itinerary(secret)) {
      for (const pick of path) {
        await read()
        if (await dial.isVisible()) {
          await dial.press('End')
          await dial.press('ArrowLeft')
          await dial.press('ArrowLeft')
          await button('发送读数').click()
          await read()
        }
        await option.nth(pick).click()
        actions++
      }
      await read()
      await expect(page.locator('.art')).toBeVisible()
      if (postcards)
        await reply(secret)
      await next.click()
      await expect(next).toHaveCount(0)
      actions++
    }
    await read()
    await option.last().click()
    await read()
    await expect(heading).toContainText(secret ? '欢迎回来' : '明日再会')
    if (postcards) {
      await reply(secret, true)
      await expect(heading).toContainText(secret ? '欢迎回来' : '明日再会')
      await expect(button(/^终章加笔/)).toHaveCount(0)
    }
    await expect(page.getByRole('alert')).toHaveCount(0)
    await button('回到封面').click()
    await expect(page.locator('.portrait')).toBeVisible()
    await expect(page.getByRole('status')).toHaveCount(0)
    if (postcards) {
      await button('旅程册').click()
      await button(/星海观测站/).click()
      await expect(page.getByRole('img', { name: '星海观测站' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    const sample = await page.evaluate(() => {
      const prefix = 'advjs:star-letter:2:'
      const headers = Object.keys(localStorage).filter(key => key.startsWith(prefix) && !key.startsWith(`${prefix}:body:`))
      const bodies = Object.keys(localStorage).filter(key => key.startsWith(`${prefix}:body:`))
      const active = localStorage.getItem('advjs:star-letter:active')
      const latest = JSON.parse(localStorage.getItem(prefix + active)!)
      return {
        ...(window as InstrumentedWindow).__advProbe!,
        tickets: headers.length,
        bodies: bodies.length,
        revision: latest.metadata.revision,
        stop: latest.metadata.stop,
        slots: localStorage.length,
      }
    })
    expect(sample.tickets).toBe(trips + 1)
    expect(sample.bodies).toBe(sample.tickets)
    expect(sample.stop).toBe('letter')
    expect(sample.revision).toBeGreaterThan(1)
    expect(sample.created - sample.revoked).toBeLessThanOrEqual(7)
    expect(sample.revoked).toBeGreaterThan(0)
    expect(errors).toEqual([])
    const metrics = async () => (await client.send('Performance.getMetrics')).metrics.find(item => item.name === 'JSHeapUsedSize')!.value
    const heap = await metrics()
    peakHeap = Math.max(heap, peakHeap)
    trips++
    let retained: number | undefined
    if (trips === 1 || trips % 10 === 0 || Date.now() - begin >= duration) {
      // Let the closed gallery and its focus ring leave the rendered frame.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await client.send('HeapProfiler.collectGarbage')
      retained = await metrics()
    }
    const dom = await client.send('Memory.getDOMCounters')
    if (retained !== undefined) {
      // The two endings have slightly different markup. Previously every
      // round retained six detached image fallback trees (36 more nodes).
      initialNodes ??= dom.nodes
      expect(dom.nodes).toBeLessThanOrEqual(initialNodes + 24)
    }
    const measurement = {
      chrome: browser.version(),
      postcards,
      elapsed: Date.now() - begin,
      trips,
      actions,
      ...sample,
      heap,
      peakHeap,
      retained,
      dom,
    }
    process.stdout.write(`${JSON.stringify(measurement)}\n`)
  } while (trips < 2 || Date.now() - begin < duration)
})
