<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { studioIcons } from '../ui/icons'
import SIcon from '../ui/SIcon.vue'

const props = defineProps<{
  scrolled: boolean
  isDark: boolean
  locale: string
}>()

const emit = defineEmits<{
  toggleTheme: []
  toggleLocale: []
}>()

const { t } = useI18n()

const headerClasses = computed(() => ({
  'landing-header': true,
  'landing-header--scrolled': props.scrolled,
}))

const themeIcon = computed(() => (props.isDark ? studioIcons.sunny : studioIcons.moon))
</script>

<template>
  <header :class="headerClasses">
    <div class="landing-header__inner">
      <RouterLink to="/" class="landing-header__brand">
        <img
          src="/brand/advjs-studio-mark.svg"
          alt=""
          class="landing-header__mark"
          width="28"
          height="28"
        >
        <span class="landing-header__wordmark">ADV.JS Studio</span>
      </RouterLink>

      <nav class="landing-header__nav" aria-label="Landing navigation">
        <a href="#features" class="landing-header__link landing-header__link--desktop">
          {{ t('landing.navFeatures') }}
        </a>
        <a href="#desktop" class="landing-header__link landing-header__link--desktop">
          {{ t('landing.navDesktop') }}
        </a>
        <RouterLink to="/privacy" class="landing-header__link landing-header__link--desktop">
          {{ t('landing.navPrivacy') }}
        </RouterLink>
        <button
          type="button"
          class="landing-header__control"
          :aria-label="t('landing.toggleTheme')"
          @click="emit('toggleTheme')"
        >
          <SIcon :icon="themeIcon" class="landing-header__icon" />
        </button>
        <button
          type="button"
          class="landing-header__lang"
          :aria-label="props.locale.startsWith('zh') ? 'Switch to English' : '切换到中文'"
          @click="emit('toggleLocale')"
        >
          {{ t('landing.toggleLang') }}
        </button>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.landing-header {
  position: sticky;
  top: 0;
  z-index: 40;
  width: 100%;
  border-bottom: 1px solid transparent;
  background: transparent;
  transition: border-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.landing-header--scrolled {
  background: var(--adv-surface-page);
  background: color-mix(in srgb, var(--adv-surface-page) 94%, transparent);
  border-bottom-color: var(--adv-border-subtle);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.landing-header__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  max-width: 1160px;
  height: 64px;
  margin: 0 auto;
  padding: 0 24px;
}

.landing-header__brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--adv-text-primary);
  text-decoration: none;
  flex-shrink: 0;
}

.landing-header__mark {
  width: 28px;
  height: 28px;
  display: block;
}

.landing-header__wordmark {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.025em;
  white-space: nowrap;
}

.landing-header__nav {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.landing-header__link {
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 500;
  color: var(--adv-text-secondary);
  text-decoration: none;
  white-space: nowrap;
  transition:
    color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.landing-header__link:hover {
  color: var(--adv-text-primary);
  background: var(--adv-surface-hover);
}

.landing-header__control,
.landing-header__lang {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  border: 1px solid var(--adv-border-subtle);
  border-radius: 10px;
  background: color-mix(in srgb, var(--adv-surface-card) 72%, transparent);
  color: var(--adv-text-primary);
  cursor: pointer;
  transition:
    border-color 160ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.landing-header__control {
  width: 36px;
  padding: 0;
}

.landing-header__lang {
  min-width: 44px;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 600;
}

.landing-header__control:hover,
.landing-header__lang:hover {
  border-color: var(--adv-border);
  background: var(--adv-surface-card);
}

.landing-header__icon {
  font-size: 17px;
}

@media (max-width: 680px) {
  .landing-header__inner {
    padding: 0 16px;
  }

  .landing-header__link--desktop {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .landing-header,
  .landing-header__link,
  .landing-header__control,
  .landing-header__lang {
    transition: none;
  }
}
</style>
