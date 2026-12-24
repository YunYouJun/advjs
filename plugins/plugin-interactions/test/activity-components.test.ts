// @vitest-environment jsdom
import type { RuntimePendingActivity } from '@advjs/types'
import { createAdvRuntime, linkRuntimeProgram } from '@advjs/core'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import CivilizationActivity from '../client/CivilizationActivity.vue'
import DiceCheckActivity from '../client/DiceCheckActivity.vue'
import RandomEncounterActivity from '../client/RandomEncounterActivity.vue'
import StarMapActivity from '../client/StarMapActivity.vue'
import { dice, randomEncounter } from '../src'

function activity(type: string, input: RuntimePendingActivity['input'], id?: string): RuntimePendingActivity {
  return {
    id: id ?? `${type}-1`,
    type,
    input,
    node: { chapterId: 'chapter-1', nodeId: 'activity' },
  }
}

describe('interaction activity components', () => {
  it('emits a clamped star-map match result', async () => {
    const i18n = createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en' })
    const wrapper = mount(StarMapActivity, {
      props: { activity: activity('star-map/compare', { tolerance: 0.82 }) },
      global: { plugins: [i18n] },
    })

    const rotation = wrapper.get('[data-testid="rotation"]')
    const scale = wrapper.get('[data-testid="scale"]')
    const confirm = wrapper.findAll('button').find(button => button.text() === '确认比对')!
    expect(confirm.attributes()).toHaveProperty('disabled')

    await rotation.setValue('0')
    await scale.setValue('1')
    expect(rotation.attributes('aria-valuetext')).toBe('0°')
    expect((scale.element as HTMLInputElement).value).toBe('1')
    expect(rotation.attributes('style')).toContain('--interaction-range-fill: 50%')
    expect(confirm.attributes()).not.toHaveProperty('disabled')
    i18n.global.locale.value = 'en'
    await nextTick()
    expect(wrapper.get('h2').text()).toBe('Star Map Alignment')
    expect(confirm.text()).toBe('Confirm Alignment')
    expect(rotation.attributes('aria-valuetext')).toBe('0°')
    await confirm.trigger('click')

    expect(wrapper.emitted('complete')).toEqual([[
      { matched: true, score: 1 },
    ]])

    await wrapper.findAll('button').find(button => button.text() === 'Reset Star Map')!.trigger('click')
    expect(rotation.attributes('aria-valuetext')).toBe('-18°')
    expect((scale.element as HTMLInputElement).value).toBe('0.84')
    expect(confirm.attributes()).toHaveProperty('disabled')
  })

  it('allows a story to accept an imperfect alignment with its actual score', async () => {
    const i18n = createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en' })
    const wrapper = mount(StarMapActivity, {
      props: { activity: activity('star-map/compare', { allowImperfect: true }) },
      global: { plugins: [i18n] },
    })
    const submit = wrapper.findAll('button').find(button => button.text() === '保留偏差')!
    expect(submit.attributes()).not.toHaveProperty('disabled')
    await submit.trigger('click')
    expect(wrapper.emitted('complete')).toEqual([[{ matched: false, score: 0.64 }]])
    await wrapper.get('[data-testid="rotation"]').setValue('0')
    await wrapper.get('[data-testid="scale"]').setValue('1')
    expect(submit.text()).toBe('确认比对')
    await submit.trigger('click')
    expect(wrapper.emitted('complete')?.[1]).toEqual([{ matched: true, score: 1 }])
  })

  it('emits civilization name, level, and principle', async () => {
    const i18n = createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en' })
    const wrapper = mount(CivilizationActivity, {
      props: {
        activity: activity('civilization/initialize', {
          suggestedName: '种子',
          principles: ['curiosity', 'memory'],
          defaultLevel: 1,
        }),
      },
      global: { plugins: [i18n] },
    })

    const nameInput = wrapper.get('input[type="text"]')
    await nameInput.setValue('')
    expect(wrapper.get('aside h3').text()).toBe('种子')
    await nameInput.setValue('仓生')
    await wrapper.get('input[type="number"]').setValue('2')
    const memory = wrapper.findAll('button').find(button => button.text() === '记忆')
    expect(memory?.attributes('aria-pressed')).toBe('false')
    await memory!.trigger('click')
    expect(memory?.attributes('aria-pressed')).toBe('true')
    i18n.global.locale.value = 'en'
    await nextTick()
    expect(wrapper.get('h2').text()).toBe('Civilization Seeding Protocol')
    expect(memory?.text()).toBe('Memory')
    expect(memory?.attributes('aria-pressed')).toBe('true')
    await nameInput.setValue('')
    expect(wrapper.get('aside h3').text()).toBe('Seed')
    await nameInput.setValue('仓生')
    await wrapper.get('button[type="submit"]').trigger('submit')

    expect(wrapper.emitted('complete')).toEqual([[
      { name: '仓生', level: 2, principle: 'memory' },
    ]])
  })

  it('rolls a seeded dice check, resets on same-node re-entry, aligns fractional modifiers, and completes Runtime without DataCloneError', async () => {
    const program = (await linkRuntimeProgram({
      id: 'dice-integration',
      entry: { chapterId: 'chapter-1', nodeId: 'activity' },
      requiredPlugins: { dice: '1.0.0' },
      chapters: [{
        id: 'chapter-1',
        entry: 'activity',
        nodes: [
          {
            id: 'activity',
            kind: 'dice/check',
            data: { title: '观测说服检定', notation: '1d20', modifier: 0.6, statLabel: '共情', modifierVariable: 'empathy', dc: 12, seed: 2026 },
            next: { chapterId: 'chapter-1', nodeId: 'end' },
          },
          { id: 'end', kind: 'end' },
        ],
      }],
    })).program!
    const runtime = createAdvRuntime({
      program,
      plugins: [dice()],
      initialVariables: { empathy: 0.6 },
    })
    await runtime.start()

    const i18n = createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en' })
    const wrapper = mount(DiceCheckActivity, {
      props: { activity: runtime.state.pendingActivity! },
      global: { plugins: [i18n] },
    })

    expect(wrapper.get('h2').text()).toBe('观测说服检定')
    await wrapper.get('[data-testid="dice-roll-btn"]').trigger('click')
    const total = Number(wrapper.get('[data-testid="dice-total"]').text())

    i18n.global.locale.value = 'en'
    await nextTick()
    expect(wrapper.get('[data-testid="dice-confirm-btn"]').text()).toBe('Confirm Result')
    await wrapper.get('[data-testid="dice-confirm-btn"]').trigger('click')

    const emitted = wrapper.emitted('complete')?.[0]?.[0] as Record<string, unknown>
    expect(emitted).toMatchObject({
      notation: '1d20+1',
      modifier: 1,
      total,
    })

    // Must clone cleanly inside createAdvRuntime.completeActivity (no Vue Proxy DataCloneError).
    await expect(runtime.completeActivity(emitted as any)).resolves.toMatchObject({
      state: { status: 'ended' },
    })
    expect(runtime.state.variables.diceTotal).toBe(total)

    // Re-entering the same node ID with a new activity object identity resets rolled state.
    await wrapper.setProps({
      activity: { ...activity('dice/check', { notation: '1d20', seed: 99 }, runtime.trace()[0].to.nodeId), id: `${runtime.state.cursor.chapterId}#activity` },
    })
    await nextTick()
    expect(wrapper.find('[data-testid="dice-total"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dice-roll-btn"]').exists()).toBe(true)
  })

  it('supports radio arrow navigation, empty allowlist, resets on re-entry, and completes Runtime cleanly', async () => {
    const program = (await linkRuntimeProgram({
      id: 'encounter-integration',
      entry: { chapterId: 'chapter-1', nodeId: 'activity' },
      requiredPlugins: { encounter: '1.0.0' },
      chapters: [{
        id: 'chapter-1',
        entry: 'activity',
        nodes: [
          {
            id: 'activity',
            kind: 'encounter/random',
            data: {
              title: '午后异象',
              allowedVariables: ['curiosity', 'empathy'],
              maxDelta: 2,
              seed: 101,
              events: [
                {
                  id: 'echo',
                  title: '星光回声',
                  summary: '单向玻璃闪烁了一下。',
                  tone: 'mystery',
                  deltas: { curiosity: 5, blocked: 9 },
                  choices: [
                    { id: 'ignore', label: '忽略它', outcome: 'ignored' },
                    { id: 'record', label: '记录脉冲', outcome: 'recorded', deltas: { empathy: 3 } },
                  ],
                },
              ],
            },
            next: { chapterId: 'chapter-1', nodeId: 'end' },
          },
          { id: 'end', kind: 'end' },
        ],
      }],
    })).program!
    const runtime = createAdvRuntime({
      program,
      plugins: [randomEncounter({ allowedVariables: ['curiosity', 'empathy'], maxDelta: 2 })],
      initialVariables: { curiosity: 0, empathy: 1 },
    })
    await runtime.start()

    const i18n = createI18n({ legacy: false, locale: 'zh-CN', fallbackLocale: 'en' })
    const wrapper = mount(RandomEncounterActivity, {
      props: { activity: runtime.state.pendingActivity! },
      global: { plugins: [i18n] },
    })

    await wrapper.get('[data-testid="encounter-draw-btn"]').trigger('click')
    expect(wrapper.get('[data-testid="encounter-title"]').text()).toBe('星光回声')

    const radios = wrapper.findAll('[role="radio"]')
    expect(radios[0].attributes('aria-checked')).toBe('true')
    await radios[0].trigger('keydown', { key: 'ArrowDown' })
    expect(radios[1].attributes('aria-checked')).toBe('true')
    expect(radios[1].attributes('tabindex')).toBe('0')

    i18n.global.locale.value = 'en'
    await nextTick()
    expect(wrapper.get('[data-testid="encounter-confirm-btn"]').text()).toBe('Resolve Encounter')
    await wrapper.get('[data-testid="encounter-confirm-btn"]').trigger('click')

    const emitted = wrapper.emitted('complete')?.[0]?.[0] as Record<string, unknown>
    expect(emitted).toMatchObject({
      id: 'echo',
      title: '星光回声',
      source: 'deck',
      choiceId: 'record',
      outcome: 'recorded',
      deltas: { curiosity: 2, empathy: 2 },
    })
    await expect(runtime.completeActivity(emitted as any)).resolves.toMatchObject({
      state: { status: 'ended' },
    })
    expect(runtime.state.variables.curiosity).toBe(2)
    expect(runtime.state.variables.empathy).toBe(3)

    // Re-entering with a fresh activity object resets the drawn card.
    await wrapper.setProps({
      activity: activity('encounter/random', { allowedVariables: [], events: [{ id: 'x', title: 'X', summary: 'Y', deltas: { curiosity: 5 } }] }),
    })
    await nextTick()
    expect(wrapper.find('[data-testid="encounter-title"]').exists()).toBe(false)
    await wrapper.get('[data-testid="encounter-draw-btn"]').trigger('click')
    await wrapper.get('[data-testid="encounter-confirm-btn"]').trigger('click')
    expect(wrapper.emitted('complete')?.[1]?.[0]).toMatchObject({ deltas: {} })
  })
})
