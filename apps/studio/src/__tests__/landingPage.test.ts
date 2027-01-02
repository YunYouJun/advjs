import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import en from '../i18n/locales/en.json'
import zhCN from '../i18n/locales/zh-CN.json'
import { resolveStudioLandingConfig, STUDIO_EDITOR_URL } from '../utils/studioLandingConfig'
import LandingPage from '../views/LandingPage.vue'

function makeTestI18n(locale: 'zh-CN' | 'en' = 'zh-CN') {
  return createI18n({
    legacy: false,
    locale,
    fallbackLocale: 'en',
    messages: { 'zh-CN': zhCN, en },
  })
}

function makeTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: LandingPage },
      { path: '/tabs/workspace', component: { template: '<div />' } },
      { path: '/privacy', component: { template: '<div />' } },
    ],
  })
}

describe('resolveStudioLandingConfig', () => {
  it('defaults to null when env vars are unset', () => {
    expect(resolveStudioLandingConfig({})).toEqual({
      iosDownloadUrl: null,
      iosAppStoreId: null,
    })
  })

  it('accepts valid HTTPS URLs and numeric App Store IDs', () => {
    expect(resolveStudioLandingConfig({
      VITE_STUDIO_IOS_DOWNLOAD_URL: 'https://testflight.apple.com/join/Example1',
      VITE_STUDIO_IOS_APP_STORE_ID: '1234567890',
    })).toEqual({
      iosDownloadUrl: 'https://testflight.apple.com/join/Example1',
      iosAppStoreId: '1234567890',
    })
  })

  it('rejects insecure, malformed, credential-bearing URLs and non-numeric IDs', () => {
    for (const invalidUrl of [
      'http://testflight.apple.com/join/Example1',
      'javascript:alert(1)',
      'https://user:pass@apps.apple.com/app/id123',
      'not a url',
      '',
    ]) {
      expect(resolveStudioLandingConfig({ VITE_STUDIO_IOS_DOWNLOAD_URL: invalidUrl }).iosDownloadUrl).toBeNull()
    }
    for (const invalidId of ['abc', '12345', '12345678901234567', '123456;app']) {
      expect(resolveStudioLandingConfig({ VITE_STUDIO_IOS_APP_STORE_ID: invalidId }).iosAppStoreId).toBeNull()
    }
  })
})

describe('landingPage', () => {
  beforeEach(() => {
    vi.unstubAllEnvs()
    localStorage.clear()
    document.documentElement.classList.remove('dark')
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  it('renders iOS hero, TestFlight status CTA, Editor handoff, and compatibility link', async () => {
    const router = makeTestRouter()
    await router.push('/')
    await router.isReady()

    const wrapper = mount(LandingPage, {
      global: {
        plugins: [createPinia(), makeTestI18n('zh-CN'), router],
      },
    })

    expect(wrapper.find('h1').text()).toBe(zhCN.landing.heroTitle)
    expect(wrapper.find('button.hero-stage__cta--pending').attributes('aria-disabled')).toBe('true')
    expect(wrapper.find(`a[href="${STUDIO_EDITOR_URL}"]`).exists()).toBe(true)
    expect(wrapper.find('a[href="/tabs/workspace"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/privacy"]').exists()).toBe(true)
  })

  it('uses external download link when VITE_STUDIO_IOS_DOWNLOAD_URL is configured', async () => {
    vi.stubEnv('VITE_STUDIO_IOS_DOWNLOAD_URL', 'https://apps.apple.com/app/id1234567890')
    const router = makeTestRouter()
    await router.push('/')
    await router.isReady()

    const wrapper = mount(LandingPage, {
      global: {
        plugins: [createPinia(), makeTestI18n('en'), router],
      },
    })

    const cta = wrapper.find('a.hero-stage__cta')
    expect(cta.exists()).toBe(true)
    expect(cta.attributes('href')).toBe('https://apps.apple.com/app/id1234567890')
    expect(cta.attributes('rel')).toContain('noopener')
  })

  it('switches interactive stage modes and advances live dialogue beats', async () => {
    const router = makeTestRouter()
    await router.push('/')
    await router.isReady()

    const wrapper = mount(LandingPage, {
      global: {
        plugins: [createPinia(), makeTestI18n('zh-CN'), router],
      },
    })

    expect(wrapper.find('.novel-preview__text').text()).toBe(zhCN.landing.script.beats[0]!.text)
    await wrapper.find('.novel-preview').trigger('click')
    expect(wrapper.find('.novel-preview__text').text()).toBe(zhCN.landing.script.beats[1]!.text)

    await wrapper.find('[data-stage-mode="characters"]').trigger('click')
    expect(wrapper.find('.archive-card__name').text()).toBe(zhCN.landing.characters.name)

    await wrapper.find('[data-stage-mode="sync"]').trigger('click')
    expect(wrapper.find('.sync-stage__note').text()).toBe(zhCN.landing.sync.sharedNote)
  })

  it('toggles locale between zh-CN and en', async () => {
    const router = makeTestRouter()
    await router.push('/')
    await router.isReady()

    const i18n = makeTestI18n('zh-CN')
    const wrapper = mount(LandingPage, {
      global: {
        plugins: [createPinia(), i18n, router],
      },
    })

    expect(wrapper.find('h1').text()).toBe(zhCN.landing.heroTitle)
    await wrapper.find('.landing-header__lang').trigger('click')
    expect(wrapper.find('h1').text()).toBe(en.landing.heroTitle)
  })
})
