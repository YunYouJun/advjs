import type { Page } from '@playwright/test'
import { setTimeout as sleep } from 'node:timers/promises'
import { consola } from 'consola'

interface Action { selector: string, fill?: string }
type Step = { chapter?: string } & ({ choice: string } | { activity: string, actions: Action[] })

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function validAction(action: Action) {
  return nonempty(action?.selector) && (action.fill === undefined || typeof action.fill === 'string')
    && Object.keys(action).every(key => ['selector', 'fill'].includes(key))
}

function validStep(step: Step) {
  if (!step || typeof step !== 'object' || (step.chapter !== undefined && !nonempty(step.chapter)))
    return false
  if ('choice' in step)
    return nonempty(step.choice) && Object.keys(step).every(key => ['chapter', 'choice'].includes(key))
  return nonempty(step.activity) && Object.keys(step).every(key => ['chapter', 'activity', 'actions'].includes(key))
    && Array.isArray(step.actions) && step.actions.length > 0 && step.actions.every(validAction)
}

export function parseRoute(input: unknown): Step[] {
  if (!Array.isArray(input))
    throw new TypeError('Expected a JSON array of route steps')
  const invalid = input.findIndex(step => !validStep(step))
  if (invalid !== -1)
    throw new TypeError(`Invalid route step ${invalid + 1}`)
  return input
}

export function matchStep(step: Step | undefined, chapter: string, choices: string[], activity?: string) {
  if (!step || (step.chapter && step.chapter !== chapter)
    || ('choice' in step ? !choices.includes(step.choice) : step.activity !== activity)) {
    throw new Error(`Route mismatch at ${chapter}, expected ${activity || choices.join(' | ')}`)
  }
  return step
}

// Keep the player adapter here. Auto owns paging, printing and voice completion.
export async function playRoute(page: Page, steps: Step[], delay: number, signal: AbortSignal, until?: string) {
  const wait = (ms: number) => sleep(ms, undefined, { signal })
  const chapters: string[] = []
  let index = 0
  let previous = ''
  let changed = Date.now()
  await page.waitForFunction(() => {
    const state = (window as any).$adv?.store?.state
    return state?.cursor?.nodeId && state.status !== 'idle'
  })
  while (true) {
    const state = await page.evaluate(({ delay, until }) => {
      const { store, $auto, $audio } = (window as any).$adv
      const { status, cursor, pendingActivity } = store.state
      const error = $audio.inspect().errors[0]
      if (error)
        throw new Error(`Audio failed for ${error.assetId}: ${error.message}`)
      if (status === 'error')
        throw new Error(`Runtime error at ${cursor.chapterId}/${cursor.nodeId}`)
      if (until === cursor.chapterId && until) {
        $auto.stop()
      }
      else if (status === 'playing' && !$auto.enabled.value) {
        $auto.delay.value = delay
        $auto.toggle()
      }
      return {
        chapter: cursor.chapterId as string,
        node: cursor.nodeId as string,
        status: status as string,
        speaking: $audio.voicePlaying.value as boolean,
        choices: status === 'waiting-choice' ? store.current.data.options.map((o: { id: string }) => o.id) : [],
        activity: pendingActivity?.type as string | undefined,
      }
    }, { delay, until })
    const { chapter, node, status } = state
    const key = [chapter, node, status].join('/')
    if (key !== previous) {
      previous = key
      changed = Date.now()
    }
    if (Date.now() - changed > Math.max(120000, delay * 2))
      throw new Error(`Playback stalled at ${key}`)
    if (chapters.at(-1) !== chapter) {
      chapters.push(chapter)
      consola.info(chapter)
    }
    if (!state.speaking && (status === 'ended' || (until && chapter === until))) {
      if (until && chapter !== until)
        throw new Error(`Did not reach ${until}`)
      if (index !== steps.length)
        throw new Error(`Unused route steps: ${steps.length - index}`)
      await wait(1200)
      return { chapters, steps: index, status, node }
    }
    if (!state.speaking && (status === 'waiting-choice' || status === 'waiting-activity')) {
      const step = matchStep(steps[index++], chapter, state.choices, state.activity)
      await wait(Math.max(800, delay))
      if ('choice' in step) {
        consola.info(step.choice)
        await page.evaluate(id => (window as any).$adv.runtime.choose(id), step.choice)
      }
      else {
        consola.info(step.activity)
        for (const action of step.actions) {
          const target = page.locator(action.selector)
          if (action.fill === undefined)
            await target.click()
          else
            await target.fill(action.fill)
          await wait(350)
        }
      }
      await page.waitForFunction((key) => {
        const { cursor, status } = (window as any).$adv.store.state
        return [cursor.chapterId, cursor.nodeId, status].join('/') !== key
      }, key)
    }
    await wait(80)
  }
}
