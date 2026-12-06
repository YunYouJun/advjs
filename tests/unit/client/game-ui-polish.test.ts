// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import AdvHistory from '../../../packages/client/components/adv/AdvHistory.vue'
import AdvProgress from '../../../packages/client/components/adv/AdvProgress.vue'
import AdvGallery from '../../../packages/client/components/gallery/AdvGallery.vue'
import AdvThemeScope from '../../../packages/client/components/internals/AdvThemeScope.vue'
import AdvIconButton from '../../../packages/client/components/ui/AdvIconButton.vue'
import { injectionAdvContext } from '../../../packages/client/constants'

const wrappers: ReturnType<typeof mount>[] = []

function createTestI18n(locale: 'en' | 'zh-CN' = 'zh-CN') {
  return createI18n({
    legacy: false,
    locale,
    messages: {
      'en': {
        settings: { history: { empty: 'No history yet' } },
      },
      'zh-CN': {
        settings: { history: { empty: '暂无历史记录' } },
      },
    },
  })
}

function createMockAdv() {
  return {
    $audio: { playUi: vi.fn() },
    gameConfig: ref({
      gallery: {
        id: 'test-gallery',
        version: 1,
        allowDownload: true,
        items: [
          { id: 'cg-1', title: '恒星在手', src: '/cg/1.png', chapterId: 'ch1' },
          { id: 'cg-2', title: '未知星图', src: '/cg/2.png', chapterId: 'ch2' },
        ],
      },
    }),
    gallery: {
      unlocked: ref(['cg-1']),
    },
    store: {
      program: {
        chapters: {
          ch1: {
            nodes: {
              n1: { id: 'n1', kind: 'dialog', data: { character: '观测者', text: '夏日的午后。' } },
              n2: { id: 'n2', kind: 'narration', data: { text: '风吹过窗帘。' } },
            },
          },
        },
      },
      state: {
        visited: ['ch1#n1', 'ch1#n2'],
      },
    },
  }
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  setActivePinia(undefined)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('game UI polish', () => {
  it('renders AdvHistory with reading typography, dialogue/narration entries, and compact empty state', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const adv = createMockAdv()
    const wrapper = mount(AdvHistory, {
      global: {
        plugins: [pinia, createTestI18n('zh-CN')],
        provide: { [injectionAdvContext as symbol]: adv },
      },
    })
    wrappers.push(wrapper)

    expect(wrapper.find('.adv-history-list.adv-dialog-reading').exists()).toBe(true)
    const entries = wrapper.findAll('.adv-history-entry')
    expect(entries).toHaveLength(2)
    expect(entries[0].find('.adv-history-speaker').text()).toBe('【观测者】')
    expect(entries[0].find('.adv-history-text').text()).toBe('「夏日的午后。」')
    expect(entries[1].classes()).toContain('is-narration')
    expect(entries[1].find('.adv-history-text').text()).toBe('风吹过窗帘。')

    const emptyAdv = createMockAdv()
    emptyAdv.store.state.visited = []
    const emptyWrapper = mount(AdvHistory, {
      global: {
        plugins: [pinia, createTestI18n('zh-CN')],
        provide: { [injectionAdvContext as symbol]: emptyAdv },
      },
    })
    wrappers.push(emptyWrapper)
    expect(emptyWrapper.find('.adv-history-empty').text()).toContain('暂无历史记录')
    expect(emptyWrapper.find('.text-6xl').exists()).toBe(false)
  })

  it('traps/wraps focus in AdvGallery lightbox, restores clicked thumbnail focus even if another control held focus, and maps theme tokens', async () => {
    const advA = createMockAdv()
    const advB = createMockAdv()
    const outsideButton = document.createElement('button')
    outsideButton.textContent = 'Outside'
    document.body.append(outsideButton)

    const wrapperA = mount({
      render: () => h(AdvThemeScope, {
        theme: { ui: { tokens: { '--adv-theme-gallery-accent': '#123456' } } },
      }, () => h(AdvGallery)),
    }, {
      attachTo: document.body,
      global: {
        plugins: [createTestI18n('en')],
        provide: { [injectionAdvContext as symbol]: advA },
      },
    })
    const wrapperB = mount(AdvGallery, {
      attachTo: document.body,
      global: {
        plugins: [createTestI18n('en')],
        provide: { [injectionAdvContext as symbol]: advB },
      },
    })
    wrappers.push(wrapperA, wrapperB)

    const scopeEl = wrapperA.get('[data-adv-ui="game"]').element as HTMLElement
    expect(scopeEl.style.getPropertyValue('--adv-theme-gallery-accent')).toBe('#123456')

    // Distinct heading IDs across instances
    const headingA = wrapperA.get('h1').attributes('id')
    const headingB = wrapperB.get('h1').attributes('id')
    expect(headingA).toBeTruthy()
    expect(headingA).not.toBe(headingB)

    const itemsA = wrapperA.findAll('.adv-gallery__item')
    const itemsB = wrapperB.findAll('.adv-gallery__item')
    expect(itemsA).toHaveLength(2)
    expect(itemsA[1].classes()).toContain('is-locked')
    expect(itemsA[1].find('.adv-gallery__locked-art').text()).toBe('?')
    expect(itemsA[1].find('.adv-gallery__caption').text()).toBe('Memory not yet formed')

    // Click activation without moving focus first: focus should still return to the clicked thumbnail
    outsideButton.focus()
    const openerA = itemsA[0].element as HTMLButtonElement
    await itemsA[0].trigger('click')
    await nextTick()
    const dialogA = wrapperA.get('[role="dialog"]').element as HTMLElement
    await vi.waitFor(() => expect(dialogA.contains(document.activeElement)).toBe(true))

    const closeBtn = wrapperA.get('.adv-gallery__close').element as HTMLButtonElement
    const downloadBtn = wrapperA.get('.adv-gallery__lightbox footer button').element as HTMLButtonElement

    // Reverse Tab wraps from first focusable (closeBtn) to last (downloadBtn)
    closeBtn.focus()
    closeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    await vi.waitFor(() => expect(document.activeElement).toBe(downloadBtn))

    // Forward Tab wraps from last focusable (downloadBtn) to first (closeBtn)
    downloadBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    await vi.waitFor(() => expect(document.activeElement).toBe(closeBtn))

    // Escape closes active lightbox and returns focus to openerA (not outsideButton)
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => expect(wrapperA.find('.adv-gallery__lightbox').exists()).toBe(false))
    await vi.waitFor(() => expect(document.activeElement).toBe(openerA))

    // Keyboard activation path + isolation between two galleries
    openerA.focus()
    await itemsA[0].trigger('click')
    await itemsB[0].trigger('click')
    await nextTick()
    const dialogB = wrapperB.get('[role="dialog"]').element as HTMLElement
    await vi.waitFor(() => expect(dialogB.contains(document.activeElement)).toBe(true))

    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => expect(wrapperB.find('.adv-gallery__lightbox').exists()).toBe(false))
    expect(wrapperA.find('.adv-gallery__lightbox').exists()).toBe(true)

    await wrapperA.get('.adv-gallery__lightbox').trigger('click')
    await vi.waitFor(() => expect(wrapperA.find('.adv-gallery__lightbox').exists()).toBe(false))
  })

  it('exposes accessible progressbar semantics and handles NaN/out-of-range percentages in AdvProgress', () => {
    const wrapper = mount(AdvProgress, { props: { percentage: 1.4 } })
    wrappers.push(wrapper)
    const bar = wrapper.get('[role="progressbar"]')
    expect(bar.attributes('aria-label')).toBe('Loading')
    expect(bar.attributes('aria-valuenow')).toBe('100')
    expect(bar.attributes('aria-valuemin')).toBe('0')
    expect(bar.attributes('aria-valuemax')).toBe('100')

    const invalid = mount(AdvProgress, { props: { percentage: Number.NaN, label: '载入资源' } })
    wrappers.push(invalid)
    const invalidBar = invalid.get('[role="progressbar"]')
    expect(invalidBar.attributes('aria-label')).toBe('载入资源')
    expect(invalidBar.attributes('aria-valuenow')).toBe('0')
    expect(invalid.get('.adv-progress-bar-inner').attributes('style')).toContain('width: 0%')
  })

  it('renders native button semantics and disabled/audio behavior in client AdvIconButton', async () => {
    const adv = createMockAdv()
    const onClick = vi.fn()
    const wrapper = mount({
      render: () => h(AdvIconButton, { title: 'Close dialog', disabled: true, onClick }, () => h('span', 'x')),
    }, {
      global: {
        provide: { [injectionAdvContext as symbol]: adv },
        stubs: { AdvIcon: { template: '<span class="adv-icon"><slot /></span>' } },
      },
    })
    wrappers.push(wrapper)

    const button = wrapper.get('button')
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('aria-label')).toBe('Close dialog')
    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    expect(onClick).not.toHaveBeenCalled()
    expect(adv.$audio.playUi).not.toHaveBeenCalled()
  })
})
