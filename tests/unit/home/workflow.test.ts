// @vitest-environment jsdom
import { existsSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { en, zh } from '../../../docs/.vitepress/theme/components/home/data/copy'
import { clients, skills, workflowSteps } from '../../../docs/.vitepress/theme/components/home/data/workflow'
import HomeWorkflow from '../../../docs/.vitepress/theme/components/home/HomeWorkflow.vue'

function shape(value: unknown): unknown {
  return value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, shape(child)]))
    : typeof value
}

it('keeps onboarding keys and translated content in sync', () => {
  for (const key of ['workflow', 'start', 'demoGuide'] as const) {
    expect(shape(en[key])).toEqual(shape(zh[key]))
    expect(JSON.stringify(en[key])).not.toMatch(/\p{Script=Han}/u)
  }
  expect(clients).toEqual(['codex', 'claude-code', 'cursor', 'context'])
})

it.each(clients)('generates four copyable scenes for %s', (client) => {
  for (const copy of [zh, en]) {
    const steps = workflowSteps(copy.workflow, client)
    expect(steps).toHaveLength(4)
    const [setup, draft, edit, ship] = steps.map(step => step.command)
    expect(setup).toContain('adv init rain-letter --template default --name')
    expect(setup).toContain('cd rain-letter')
    if (client === 'context') {
      expect(setup).toContain('adv context --chapter 1')
      expect(setup).not.toMatch(/--mcp|adv doctor/)
    }
    else {
      expect(setup).toContain(`adv agent install --client ${client} --skills default --mcp`)
      expect(setup).toContain(`adv doctor . --client ${client}`)
    }
    expect(draft).toEqual(copy.workflow.prompt)
    expect(edit).toEqual('adv editor .')
    expect(ship).toEqual('adv check\nadv build\nadv deploy --provider cloudflare-pages --project rain-letter')
    for (const step of steps) {
      expect(step.command.split('\n').length).toBeLessThanOrEqual(4)
      if (copy === en)
        expect(step.command).not.toMatch(/\p{Script=Han}/u)
    }
  }
})

it('links all six skills to existing guide pages', () => {
  expect(skills).toHaveLength(6)
  expect(en.workflow.skills).toHaveLength(skills.length)
  for (const { link } of skills) {
    const file = `docs${link}${link.endsWith('/') ? 'index' : ''}.md`
    expect(existsSync(file), file).toBe(true)
  }
})

vi.mock('vitepress', () => ({ useData: () => ({ localeIndex: { value: 'zh' } }) }))

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  vi.unstubAllGlobals()
})

async function mountWorkflow(reduce = false) {
  let observe!: (entries: Partial<IntersectionObserverEntry>[]) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof observe) {
      observe = callback
    }

    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }))
  const el = document.createElement('div')
  const app = createApp(HomeWorkflow)
  app.mount(el)
  unmount = () => app.unmount()
  const intersect = async (ratio: number) => {
    observe([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
    await nextTick()
  }
  await intersect(1)
  return { el, intersect }
}

it('freezes and resumes the same clock, then stops after four reading intervals', async () => {
  const { el, intersect } = await mountWorkflow()
  const clock = el.querySelector('.progress')
  await intersect(0.3)
  expect(el.querySelector('.layout')?.classList.contains('frozen')).toBe(true)
  await intersect(0.35)
  expect(el.querySelector('.layout')?.classList.contains('frozen')).toBe(false)
  expect(el.querySelector('.progress')).toBe(clock)
  for (let i = 0; i < 4; i++) {
    expect(el.querySelector('.selected strong')?.textContent).toBe(zh.workflow.steps[i].title)
    el.querySelector('.progress')!.dispatchEvent(new Event('animationend'))
    await nextTick()
  }
  await intersect(0)
  await intersect(1)
  expect(el.querySelector('.progress')).toBeNull()
  expect(el.querySelector('[aria-label="重播演示"]')).toBeTruthy()
})

it('keeps reduced-motion commands readable when switching clients and scenes', async () => {
  const { el } = await mountWorkflow(true)
  el.querySelector<HTMLButtonElement>('#workflow-context')!.click()
  await nextTick()
  expect(el.querySelector('.command .is-done')?.textContent).toContain('adv context --chapter 1')
  for (const [i, button] of Array.from(el.querySelectorAll<HTMLButtonElement>('.step')).entries()) {
    button.click()
    await nextTick()
    expect(el.querySelector('.scene')?.getAttribute('data-scene')).toBe(String(i + 1))
    expect(el.querySelector('.progress')).toBeNull()
  }
})

it('pins manual selections and copies only the active command or prompt', async () => {
  const { el } = await mountWorkflow()
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  el.querySelector<HTMLButtonElement>('#workflow-cursor')!.click()
  await nextTick()
  expect(el.querySelector('.progress')).toBeNull()
  el.querySelector<HTMLButtonElement>('.copy')!.click()
  expect(writeText).toHaveBeenLastCalledWith(workflowSteps(zh.workflow, 'cursor')[0].command)
  el.querySelectorAll<HTMLButtonElement>('.step')[1].click()
  await nextTick()
  el.querySelector<HTMLButtonElement>('.copy')!.click()
  expect(writeText).toHaveBeenLastCalledWith(zh.workflow.prompt)
  expect(el.querySelector('.progress')).toBeNull()
})
