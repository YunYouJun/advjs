<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import LandingHeader from '../components/landing/LandingHeader.vue'
import LandingHeroStage from '../components/landing/LandingHeroStage.vue'
import LandingSections from '../components/landing/LandingSections.vue'
import SContent from '../components/ui/SContent.vue'
import SPage from '../components/ui/SPage.vue'
import { useSettingsStore } from '../stores/useSettingsStore'
import {
  resolveStudioLandingConfig,
  STUDIO_EDITOR_URL,
  STUDIO_GITHUB_URL,
} from '../utils/studioLandingConfig'

const SMART_BANNER_ATTR = 'data-advjs-smart-banner'

const settingsStore = useSettingsStore()
const { locale } = useI18n()

const contentRef = useTemplateRef<InstanceType<typeof SContent>>('contentRef')
const scrolled = shallowRef(false)
const colorSchemeQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null
const prefersDark = shallowRef(colorSchemeQuery?.matches ?? false)
const isDark = computed(() => {
  if (settingsStore.theme === 'dark')
    return true
  if (settingsStore.theme === 'light')
    return false
  return prefersDark.value
})

const config = computed(() =>
  resolveStudioLandingConfig({
    VITE_STUDIO_IOS_DOWNLOAD_URL: import.meta.env.VITE_STUDIO_IOS_DOWNLOAD_URL,
    VITE_STUDIO_IOS_APP_STORE_ID: import.meta.env.VITE_STUDIO_IOS_APP_STORE_ID,
  }),
)

let scrollEl: HTMLElement | null = null
let bannerMeta: HTMLMetaElement | null = null

function handleScroll() {
  scrolled.value = (scrollEl?.scrollTop ?? 0) > 12
}

function handleColorSchemeChange(event: MediaQueryListEvent) {
  prefersDark.value = event.matches
}

function handleToggleTheme() {
  settingsStore.theme = isDark.value ? 'light' : 'dark'
}

function handleToggleLocale() {
  const next = locale.value.startsWith('zh') ? 'en' : 'zh-CN'
  settingsStore.locale = next
  locale.value = next
}

onMounted(() => {
  scrollEl = contentRef.value?.scrollEl ?? null
  scrollEl?.addEventListener('scroll', handleScroll, { passive: true })
  colorSchemeQuery?.addEventListener?.('change', handleColorSchemeChange)
  handleScroll()

  if (config.value.iosAppStoreId) {
    let existing = document.head.querySelector(`meta[name="apple-itunes-app"][${SMART_BANNER_ATTR}]`) as HTMLMetaElement | null
    if (!existing) {
      existing = document.createElement('meta')
      existing.name = 'apple-itunes-app'
      existing.setAttribute(SMART_BANNER_ATTR, 'true')
      document.head.appendChild(existing)
    }
    existing.content = `app-id=${config.value.iosAppStoreId}`
    bannerMeta = existing
  }
})

onBeforeUnmount(() => {
  scrollEl?.removeEventListener('scroll', handleScroll)
  colorSchemeQuery?.removeEventListener?.('change', handleColorSchemeChange)
  bannerMeta?.remove()
  bannerMeta = null
})
</script>

<template>
  <SPage>
    <SContent ref="contentRef" :fullscreen="true">
      <div class="landing-page">
        <LandingHeader
          :scrolled="scrolled"
          :is-dark="isDark"
          :locale="locale"
          @toggle-theme="handleToggleTheme"
          @toggle-locale="handleToggleLocale"
        />
        <main class="landing-main">
          <LandingHeroStage :ios-download-url="config.iosDownloadUrl" />
          <LandingSections
            :editor-url="STUDIO_EDITOR_URL"
            :github-url="STUDIO_GITHUB_URL"
          />
        </main>
      </div>
    </SContent>
  </SPage>
</template>

<style scoped>
.landing-page {
  min-height: 100%;
  background: var(--adv-surface-page);
  color: var(--adv-text-primary);
}

.landing-main {
  width: 100%;
}
</style>
