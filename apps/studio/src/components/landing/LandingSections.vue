<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { resolveStudioIcon, studioIcons } from '../ui/icons'
import SIcon from '../ui/SIcon.vue'

interface LandingFeature {
  icon: string
  title: string
  description: string
}

const props = defineProps<{
  editorUrl: string
  githubUrl: string
}>()

const { t, tm } = useI18n()

const features = computed<LandingFeature[]>(() => {
  const raw = tm('landing.features')
  return Array.isArray(raw) ? raw as LandingFeature[] : []
})
</script>

<template>
  <div class="landing-sections">
    <section id="features" class="features-section">
      <div class="section-inner">
        <h2 class="section-title">
          {{ t('landing.featuresTitle') }}
        </h2>

        <div class="features-grid">
          <div
            v-for="item in features"
            :key="item.title"
            class="feature-cell"
          >
            <div class="feature-cell__icon-wrap">
              <SIcon :icon="resolveStudioIcon(item.icon)" class="feature-cell__icon" />
            </div>
            <h3 class="feature-cell__title">
              {{ item.title }}
            </h3>
            <p class="feature-cell__desc">
              {{ item.description }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <section id="desktop" class="desktop-section">
      <div class="section-inner desktop-layout">
        <div class="desktop-layout__copy">
          <h2 class="section-title">
            {{ t('landing.desktopTitle') }}
          </h2>
          <p class="desktop-layout__desc">
            {{ t('landing.desktopDescription') }}
          </p>
          <a
            :href="props.editorUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="desktop-layout__cta"
          >
            <SIcon :icon="studioIcons.laptop" class="desktop-layout__cta-icon" />
            <span>{{ t('landing.desktopCta') }}</span>
            <SIcon :icon="studioIcons.arrowForward" class="desktop-layout__cta-arrow" />
          </a>
          <p class="desktop-layout__legacy">
            <RouterLink to="/tabs/workspace" class="desktop-layout__legacy-link">
              {{ t('landing.desktopLegacyLabel') }}
            </RouterLink>
          </p>
        </div>

        <div class="handoff-surface">
          <h3 class="handoff-surface__title">
            {{ t('landing.desktopCardTitle') }}
          </h3>
          <dl class="handoff-list">
            <div class="handoff-list__row">
              <dt class="handoff-list__label">
                {{ t('landing.desktopCardMobileLabel') }}
              </dt>
              <dd class="handoff-list__value">
                {{ t('landing.desktopCardMobileValue') }}
              </dd>
            </div>
            <div class="handoff-list__row">
              <dt class="handoff-list__label">
                {{ t('landing.desktopCardDesktopLabel') }}
              </dt>
              <dd class="handoff-list__value">
                {{ t('landing.desktopCardDesktopValue') }}
              </dd>
            </div>
            <div class="handoff-list__row">
              <dt class="handoff-list__label">
                {{ t('landing.desktopCardFormatLabel') }}
              </dt>
              <dd class="handoff-list__value">
                {{ t('landing.desktopCardFormatValue') }}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>

    <footer class="landing-footer">
      <div class="section-inner landing-footer__inner">
        <div class="landing-footer__brand">
          <img
            src="/brand/advjs-studio-mark.svg"
            alt=""
            class="landing-footer__mark"
            width="22"
            height="22"
          >
          <span class="landing-footer__copy">{{ t('landing.footerCopyright') }}</span>
        </div>

        <nav class="landing-footer__links" aria-label="Footer navigation">
          <a
            :href="props.editorUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="landing-footer__link"
          >
            {{ t('landing.footerEditor') }}
          </a>
          <RouterLink to="/tabs/workspace" class="landing-footer__link">
            {{ t('landing.footerWebLegacy') }}
          </RouterLink>
          <RouterLink to="/privacy" class="landing-footer__link">
            {{ t('landing.footerPrivacy') }}
          </RouterLink>
          <a
            :href="props.githubUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="landing-footer__link"
          >
            {{ t('landing.footerGithub') }}
          </a>
        </nav>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.landing-sections {
  width: 100%;
}

.section-inner {
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 24px;
}

.section-title {
  margin: 0;
  font-size: clamp(1.75rem, 3.2vw, 2.5rem);
  font-weight: 800;
  line-height: 1.16;
  letter-spacing: -0.03em;
  color: var(--adv-text-primary);
}

.features-section {
  padding: 72px 0;
  border-top: 1px solid var(--adv-border-subtle);
}

.features-grid {
  margin-top: 36px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 1px solid var(--adv-border-subtle);
  border-left: 1px solid var(--adv-border-subtle);
}

.feature-cell {
  padding: 32px;
  border-right: 1px solid var(--adv-border-subtle);
  border-bottom: 1px solid var(--adv-border-subtle);
}

.feature-cell__icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--adv-primary-light);
  color: var(--adv-primary);
  margin-bottom: 18px;
}

.feature-cell__icon {
  font-size: 20px;
}

.feature-cell__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--adv-text-primary);
}

.feature-cell__desc {
  margin: 10px 0 0;
  max-width: 52ch;
  font-size: 15px;
  line-height: 1.65;
  color: var(--adv-text-secondary);
}

.desktop-section {
  padding: 80px 0;
  border-top: 1px solid var(--adv-border-subtle);
  background: color-mix(in srgb, var(--adv-surface-card) 58%, var(--adv-surface-page));
}

.desktop-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 48px;
}

.desktop-layout__desc {
  margin: 16px 0 0;
  max-width: 58ch;
  font-size: 15px;
  line-height: 1.7;
  color: var(--adv-text-secondary);
}

.desktop-layout__cta {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  margin-top: 28px;
  padding: 0 22px;
  border-radius: 12px;
  background: var(--adv-primary);
  color: var(--adv-on-primary);
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  transition:
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.desktop-layout__cta:hover {
  background: var(--adv-primary-shade);
  transform: translateY(-1px);
}

.desktop-layout__cta-icon,
.desktop-layout__cta-arrow {
  font-size: 18px;
}

.desktop-layout__legacy {
  margin: 16px 0 0;
  font-size: 13px;
}

.desktop-layout__legacy-link {
  color: var(--adv-text-secondary);
  text-decoration: underline;
  text-underline-offset: 4px;
  transition: color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.desktop-layout__legacy-link:hover {
  color: var(--adv-primary);
}

.handoff-surface {
  padding: 28px;
  border-radius: 18px;
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-medium);
}

.handoff-surface__title {
  margin: 0 0 18px;
  font-size: 19px;
  font-weight: 700;
  color: var(--adv-text-primary);
}

.handoff-list {
  margin: 0;
  display: flex;
  flex-direction: column;
}

.handoff-list__row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 0;
  border-top: 1px solid var(--adv-border-subtle);
}

.handoff-list__label {
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.handoff-list__value {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--adv-text-primary);
}

.landing-footer {
  padding: 32px 0 40px;
  border-top: 1px solid var(--adv-border-subtle);
}

.landing-footer__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.landing-footer__brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.landing-footer__mark {
  display: block;
  width: 22px;
  height: 22px;
}

.landing-footer__copy {
  font-size: 13px;
  color: var(--adv-text-secondary);
}

.landing-footer__links {
  display: inline-flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
}

.landing-footer__link {
  font-size: 13px;
  font-weight: 500;
  color: var(--adv-text-secondary);
  text-decoration: none;
  transition: color 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.landing-footer__link:hover {
  color: var(--adv-text-primary);
}

@media (max-width: 820px) {
  .section-inner {
    padding: 0 16px;
  }

  .features-section,
  .desktop-section {
    padding: 56px 0;
  }

  .features-grid,
  .desktop-layout {
    grid-template-columns: 1fr;
  }

  .feature-cell {
    padding: 24px 20px;
  }

  .desktop-layout {
    gap: 32px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .desktop-layout__cta,
  .desktop-layout__legacy-link,
  .landing-footer__link {
    transition: none;
  }
}
</style>
