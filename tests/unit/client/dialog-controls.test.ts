// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { createI18n } from 'vue-i18n'
import BaseLayer from '../../../packages/client/components/base/BaseLayer.vue'
import DialogControls from '../../../packages/client/components/internals/dialog/DialogControls.vue'
import AdvGameUI from '../../../packages/client/components/ui/AdvGameUI.vue'
import { useAdvKeys } from '../../../packages/client/composables/useAdvKeys'
import { useAppStore } from '../../../packages/client/stores/app'
import { useSettingsStore } from '../../../packages/client/stores/settings'

let app: ReturnType<typeof useAppStore>
const enabled = shallowRef(false)
const skipEnabled = shallowRef(false)
const runtime = { program: shallowRef({ id: 'fixture' }), snapshot: vi.fn(() => ({ cursor: 'opening' })), restore: vi.fn(), next: vi.fn(), back: vi.fn() }
const game = { save: vi.fn(async () => undefined), read: vi.fn(async () => undefined) }
const fullscreen = {
  isSupported: shallowRef(true),
  isFullscreen: shallowRef(false),
  toggle: vi.fn(async () => { fullscreen.isFullscreen.value = !fullscreen.isFullscreen.value }),
}
const adv = {
  runtime,
  store: { current: { id: 'opening', kind: 'text' }, state: { status: 'playing' } },
  $auto: {
    enabled,
    skipEnabled,
    stop: () => {
      enabled.value = false
      skipEnabled.value = false
    },
    toggle: () => { enabled.value = !enabled.value },
    toggleSkip: () => { skipEnabled.value = !skipEnabled.value },
  },
  $audio: { isMuted: shallowRef(false), toggleMute: vi.fn(() => { adv.$audio.isMuted.value = !adv.$audio.isMuted.value }) },
  gameConfig: shallowRef({}),
}

vi.mock('@advjs/client', () => ({
  useAppStore: () => app,
  useAdvContext: () => ({ $adv: adv }),
  useGameStore: () => game,
  QUICK_SAVE_SLOT: { kind: 'quick' },
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@vueuse/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useFullscreen: () => fullscreen,
}))

const wrappers: ReturnType<typeof mount>[] = []
beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  app = useAppStore()
  enabled.value = false
  skipEnabled.value = false
  adv.$audio.isMuted.value = false
  fullscreen.isSupported.value = true
  fullscreen.isFullscreen.value = false
  vi.clearAllMocks()
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
  vi.useRealTimers()
})

function renderControls(withKeys = false) {
  const advance = vi.fn()
  const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: {} })
  const host = defineComponent({
    setup() {
      if (withKeys)
        useAdvKeys(adv as unknown as Parameters<typeof useAdvKeys>[0])
      return () => h('div', { class: 'adv-screen', onClick: advance }, app.showUi ? [h(DialogControls), h(AdvGameUI)] : [h(BaseLayer)])
    },
  })
  const wrapper = mount(host, { attachTo: document.body, global: { plugins: [i18n] } })
  wrappers.push(wrapper)
  const button = (text: string) => wrapper.findAll('button').find(item => item.attributes('aria-label') === text || item.text() === text)!
  return { wrapper, button, advance, i18n }
}

it('operates playback and hides/restores dialogue without advancing the story', async () => {
  const { wrapper, button, advance, i18n } = renderControls()
  await button('自动').trigger('click')
  expect(button('自动').attributes('aria-pressed')).toBe('true')
  await button('快进').trigger('click')
  expect(button('快进').attributes('aria-pressed')).toBe('true')
  await button('存档').trigger('click')
  expect(app.showSaveMenu).toBe(true)
  app.showSaveMenu = false
  await button('读档').trigger('click')
  expect(app.showLoadMenu).toBe(true)
  app.showLoadMenu = false
  await button('隐藏').trigger('click')
  await wrapper.get('button[aria-label="显示对话"]').trigger('click')
  expect(button('回看').isVisible()).toBe(true)
  expect(advance).not.toHaveBeenCalled()
  i18n.global.locale.value = 'en'
  await nextTick()
  expect(button('History').isVisible()).toBe(true)
})

it('places quick saves in the dialogue bar and blocks duplicate writes', async () => {
  const { wrapper, button, advance } = renderControls()
  expect(wrapper.get('.dialog-controls').get('[aria-label="快速存档"]').isVisible()).toBe(true)
  expect(wrapper.find('.game-more-menu').exists()).toBe(false)
  let finish!: () => void
  game.save.mockImplementationOnce(() => new Promise<void>((resolve) => {
    finish = resolve
  }))
  await button('快速存档').trigger('click')
  expect(button('快速存档').attributes('disabled')).toBeDefined()
  expect(button('快速读档').attributes('disabled')).toBeDefined()
  await button('快速存档').trigger('click')
  expect(game.save).toHaveBeenCalledTimes(1)
  finish()
  await flushPromises()
  expect(wrapper.get('[role="status"]').text()).toBe('已快速存档')
  expect(advance).not.toHaveBeenCalled()
})

it('exposes system icons directly and reflects mute/fullscreen state without advancing', async () => {
  const { wrapper, button, advance, i18n } = renderControls()
  expect(wrapper.get('.dialog-controls').find('[aria-label="设置"]').exists()).toBe(false)
  expect(button('设置').isVisible()).toBe(true)
  await button('关闭音乐').trigger('click')
  expect(button('开启音乐').attributes('aria-pressed')).toBe('true')
  await button('开启音乐').trigger('click')
  expect(button('关闭音乐').attributes('aria-pressed')).toBe('false')
  await button('全屏').trigger('click')
  await flushPromises()
  expect(button('退出全屏').attributes('aria-pressed')).toBe('true')
  await button('退出全屏').trigger('click')
  await flushPromises()
  await button('设置').trigger('click')
  expect(app.menus.settings).toBe(true)
  expect(advance).not.toHaveBeenCalled()
  i18n.global.locale.value = 'en'
  await nextTick()
  expect(button('Settings').attributes('aria-label')).toBe('Settings')
})

it('hides unsupported fullscreen controls and reports a rejected request without getting stuck', async () => {
  fullscreen.isSupported.value = false
  const { wrapper, button } = renderControls()
  expect(wrapper.find('button[aria-label="全屏"]').exists()).toBe(false)
  fullscreen.isSupported.value = true
  await nextTick()
  fullscreen.toggle.mockRejectedValueOnce(new Error('Permission denied'))
  await button('全屏').trigger('click')
  await flushPromises()
  expect(wrapper.get('.game-toolbar-feedback').text()).toContain('暂时无法进入全屏')
  expect(button('全屏').attributes('disabled')).toBeUndefined()
  await button('全屏').trigger('click')
  await flushPromises()
  expect(wrapper.find('.game-toolbar-feedback').exists()).toBe(false)
})

it('toggles character sprites and rotates the canvas directly without advancing', async () => {
  const { wrapper, button, advance } = renderControls()
  expect(wrapper.get('.game-toolbar-actions').get('[aria-label="隐藏立绘"]').exists()).toBe(true)
  await button('隐藏立绘').trigger('click')
  expect(app.showTachie).toBe(false)
  expect(button('显示立绘').attributes('aria-pressed')).toBe('true')
  await button('显示立绘').trigger('click')
  expect(app.showTachie).toBe(true)
  for (let i = 1; i <= 4; i++) {
    await button('旋转画面').trigger('click')
    expect(app.rotation).toBe(i * 90)
  }
  expect(app.isHorizontal).toBe(true)
  expect(advance).not.toHaveBeenCalled()
})

it('reports an empty quick slot and restores its snapshot through the bottom controls', async () => {
  const { wrapper, button, advance } = renderControls()
  await button('快速读档').trigger('click')
  await flushPromises()
  expect(wrapper.get('[role="status"]').text()).toBe('暂无快速存档')
  expect(runtime.restore).not.toHaveBeenCalled()
  const snapshot = { cursor: 'saved-position' }
  game.read.mockResolvedValueOnce({ snapshot } as never)
  await button('快速读档').trigger('click')
  await flushPromises()
  expect(runtime.restore).toHaveBeenCalledWith(snapshot)
  expect(wrapper.get('[role="status"]').text()).toBe('已加载快速存档')
  expect(advance).not.toHaveBeenCalled()
})

it('keeps auto-hiding controls available while a quick save is pending or reporting its result', async () => {
  vi.useFakeTimers()
  const { wrapper, button } = renderControls()
  useSettingsStore().storage.dialogBar = 'auto'
  let finish!: () => void
  game.save.mockImplementationOnce(() => new Promise<void>((resolve) => {
    finish = resolve
  }))
  await button('快速存档').trigger('click')
  await vi.advanceTimersByTimeAsync(4000)
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeUndefined()
  finish()
  await vi.advanceTimersByTimeAsync(1000)
  expect(wrapper.get('[role="status"]').text()).toBe('已快速存档')
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeUndefined()
  await vi.advanceTimersByTimeAsync(4000)
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeDefined()
})

it('keeps keyboard playback shortcuts separate from focused controls', async () => {
  const { button } = renderControls(true)
  button('自动').element.focus()
  await button('自动').trigger('keydown', { key: ' ', code: 'Space' })
  expect(runtime.next).not.toHaveBeenCalled()
  await button('自动').trigger('keyup', { key: ' ', code: 'Space' })
  button('自动').element.blur()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }))
  await nextTick()
  expect(runtime.next).toHaveBeenCalledOnce()
  window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space' }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true }))
  await nextTick()
  expect(skipEnabled.value).toBe(true)
  button('自动').element.focus()
  await button('自动').trigger('keyup', { key: 'Control', code: 'ControlLeft', ctrlKey: false })
  expect(skipEnabled.value).toBe(false)
})

it('collapses only the controls and keeps playback stoppable without advancing', async () => {
  const { wrapper, button, advance } = renderControls()
  enabled.value = true
  skipEnabled.value = true
  await button('收起操作栏').trigger('click')
  expect(app.showUi).toBe(true)
  expect(useSettingsStore().storage.dialogBar).toBe('collapsed')
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeDefined()
  expect(button('展开操作栏').isVisible()).toBe(true)
  await button('快进中 · 停止').trigger('click')
  expect(skipEnabled.value).toBe(false)
  expect(enabled.value).toBe(false)
  await button('展开操作栏').trigger('click')
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeUndefined()
  expect(document.activeElement).toBe(button('回看').element)
  expect(advance).not.toHaveBeenCalled()
})

it('shows explanatory hints on mouse hover, dismisses with Escape and ignores touch hover', async () => {
  vi.useFakeTimers()
  const { wrapper, button } = renderControls()
  const music = button('关闭音乐')
  await music.trigger('pointermove', { pointerType: 'touch' })
  await vi.advanceTimersByTimeAsync(500)
  expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
  await music.trigger('pointermove', { pointerType: 'mouse' })
  await vi.advanceTimersByTimeAsync(500)
  expect(wrapper.get('[role="tooltip"]').text()).toContain('音效使用独立设置')
  expect(music.attributes('aria-describedby')).toBeTruthy()
  await music.trigger('keydown', { key: 'Escape' })
  await nextTick()
  expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
})

it('keeps the compact reveal button in place while the mouse approaches it', async () => {
  vi.useFakeTimers()
  const { wrapper, button } = renderControls()
  useSettingsStore().storage.dialogBar = 'auto'
  await nextTick()
  await vi.advanceTimersByTimeAsync(3000)
  const reveal = button('展开操作栏')
  await reveal.trigger('pointerover', { pointerType: 'mouse' })
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeDefined()
  await reveal.trigger('click')
  expect(wrapper.get('.dialog-controls').attributes('inert')).toBeUndefined()
})

it('blocks Space, auto and held skip while a glossary modal is open', async () => {
  renderControls(true)
  app.showGlossary = true
  for (const [key, code] of [[' ', 'Space'], ['a', 'KeyA'], ['Control', 'ControlLeft']]) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: key === 'Control' }))
    await nextTick()
    window.dispatchEvent(new KeyboardEvent('keyup', { key, code }))
    await nextTick()
  }
  expect(runtime.next).not.toHaveBeenCalled()
  expect(enabled.value).toBe(false)
  expect(skipEnabled.value).toBe(false)
  app.showGlossary = false
  window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }))
  await nextTick()
  expect(runtime.next).toHaveBeenCalledOnce()
  window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space' }))
})
