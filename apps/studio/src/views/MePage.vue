<script setup lang="ts">
import {
  IonButton,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
  toastController,
} from '@ionic/vue'
import {
  chatbubbleEllipsesOutline,
  chevronForwardOutline,
  codeSlashOutline,
  informationCircleOutline,
  logOutOutline,
  notificationsOutline,
  personCircleOutline,
  ribbonOutline,
  settingsOutline,
} from 'ionicons/icons'
import { storeToRefs } from 'pinia'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import LayoutPage from '../components/common/LayoutPage.vue'
import NotificationCenter from '../components/NotificationCenter.vue'
import NavGroup from '../components/ui/NavGroup.vue'
import NavItem from '../components/ui/NavItem.vue'
import SButton from '../components/ui/SButton.vue'
import { useCloudbase } from '../composables/useCloudbase'
import { useStudioIdentity } from '../composables/useStudioIdentity'
import { useAuthStore } from '../stores/useAuthStore'
import { useNotificationsStore } from '../stores/useNotificationsStore'
import { useSettingsStore } from '../stores/useSettingsStore'

const { t } = useI18n()
const settingsStore = useSettingsStore()
const authStore = useAuthStore()
const notificationsStore = useNotificationsStore()
const { unreadCount } = storeToRefs(notificationsStore)
const router = useRouter()
const identity = useStudioIdentity()

let cloudApp: ReturnType<typeof useCloudbase>['app'] | null = null
try {
  cloudApp = useCloudbase().app
}
catch {
  // CloudBase not configured, auth features unavailable
}

const notificationsOpen = ref(false)

function startNotificationPolling() {
  if (cloudApp && authStore.userId)
    notificationsStore.startPolling(cloudApp)
}

onMounted(async () => {
  await identity?.refresh()
  startNotificationPolling()
})

watch(() => authStore.userId, (uid) => {
  if (uid)
    startNotificationPolling()
  else
    notificationsStore.stopPolling()
})

onBeforeUnmount(() => {
  notificationsStore.stopPolling()
})

function handleLogin() {
  router.push('/login')
}

function handleRegister() {
  router.push('/login')
}

async function handleLogout() {
  if (!identity) {
    authStore.clearSession()
    return
  }
  if (!await identity.logout())
    return

  const toast = await toastController.create({
    message: t('me.loggedOut'),
    duration: 1500,
    position: 'top',
  })
  await toast.present()
}

function navigateTo(path: string) {
  router.push(path)
}

const navItems = [
  {
    key: 'settings',
    icon: settingsOutline,
    color: '--nav-icon-settings',
    route: '/tabs/me/settings',
  },
]

const portfolioItem = {
  key: 'portfolio',
  icon: ribbonOutline,
  color: '--nav-icon-portfolio',
  route: '/tabs/me/portfolio',
}

const analyticsItem = {
  key: 'analytics',
  icon: ribbonOutline,
  color: '--nav-icon-portfolio',
  route: '/tabs/me/analytics',
}

const infoItems = [
  {
    key: 'feedback',
    icon: chatbubbleEllipsesOutline,
    color: '--nav-icon-feedback',
    route: '/tabs/me/feedback',
  },
  {
    key: 'about',
    icon: informationCircleOutline,
    color: '--nav-icon-about',
    route: '/tabs/me/settings/about',
  },
]
</script>

<template>
  <LayoutPage :title="t('me.title')">
    <template v-if="authStore.isLoggedIn" #end>
      <IonButton
        fill="clear"
        :aria-label="t('notifications.title')"
        class="me-bell"
        @click="notificationsOpen = true"
      >
        <!-- eslint-disable-next-line vue/no-deprecated-slot-attribute -- Ionic Web Component requires native slot -->
        <IonIcon slot="icon-only" :icon="notificationsOutline" />
        <span v-if="unreadCount > 0" class="me-bell__dot" aria-hidden="true">
          {{ unreadCount > 99 ? '99+' : unreadCount }}
        </span>
      </IonButton>
    </template>
    <IonHeader collapse="condense">
      <IonToolbar>
        <IonTitle size="large">
          {{ t('me.title') }}
        </IonTitle>
      </IonToolbar>
    </IonHeader>

    <div class="page-container">
      <!-- Account Section -->
      <!-- Restoring auth state — show skeleton -->
      <div v-if="authStore.isRestoring" class="account-skeleton">
        <div class="account-skeleton__avatar" />
        <div class="account-skeleton__lines">
          <div class="account-skeleton__line account-skeleton__line--short" />
          <div class="account-skeleton__line account-skeleton__line--long" />
        </div>
      </div>

      <!-- Logged-in state -->
      <div v-else-if="authStore.isLoggedIn" class="account-card">
        <div class="account-card__user">
          <div class="account-card__avatar">
            <img v-if="settingsStore.account.avatar" :src="settingsStore.account.avatar" alt="avatar">
            <span v-else class="account-card__avatar-fallback">
              {{ authStore.displayName.charAt(0).toUpperCase() }}
            </span>
          </div>
          <div class="account-card__info">
            <span class="account-card__name">{{ authStore.displayName }}</span>
            <span class="account-card__email">{{ authStore.maskedPhone || settingsStore.account.email }}</span>
          </div>
          <IonIcon :icon="chevronForwardOutline" class="account-card__chevron" />
        </div>
      </div>

      <!-- Not logged in — hero card -->
      <div v-else class="account-hero" @click="handleLogin">
        <div class="account-hero__glow" />
        <div class="account-hero__content">
          <div class="account-hero__avatar-ring">
            <IonIcon :icon="personCircleOutline" />
          </div>
          <h3 class="account-hero__title">
            {{ t('me.accountTitle') }}
          </h3>
          <p class="account-hero__desc">
            {{ t('me.accountDesc') }}
          </p>
          <div class="account-hero__actions">
            <button type="button" class="hero-btn hero-btn--primary" @click.stop="handleLogin">
              {{ t('me.login') }}
            </button>
            <button type="button" class="hero-btn hero-btn--ghost" @click.stop="handleRegister">
              {{ t('me.register') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Settings & Features -->
      <NavGroup v-if="authStore.isLoggedIn">
        <NavItem
          :icon="portfolioItem.icon"
          :icon-color="`var(${portfolioItem.color})`"
          :label="t(`me.${portfolioItem.key}`)"
          @click="navigateTo(portfolioItem.route)"
        />
        <NavItem
          :icon="analyticsItem.icon"
          :icon-color="`var(${analyticsItem.color})`"
          :label="t(`me.${analyticsItem.key}`)"
          @click="navigateTo(analyticsItem.route)"
        />
      </NavGroup>

      <NavGroup>
        <NavItem
          v-for="item in navItems"
          :key="item.key"
          :icon="item.icon"
          :icon-color="`var(${item.color})`"
          :label="t(`me.${item.key}`)"
          @click="navigateTo(item.route)"
        />
      </NavGroup>

      <!-- Help & About -->
      <NavGroup>
        <NavItem
          v-for="item in infoItems"
          :key="item.key"
          :icon="item.icon"
          :icon-color="`var(${item.color})`"
          :label="t(`me.${item.key}`)"
          @click="navigateTo(item.route)"
        />
      </NavGroup>

      <!-- Developer Options (conditional) -->
      <NavGroup v-if="settingsStore.developerMode">
        <NavItem
          :icon="codeSlashOutline"
          icon-color="var(--nav-icon-developer)"
          :label="t('me.developer')"
          @click="navigateTo('/tabs/me/developer')"
        />
      </NavGroup>

      <!-- Logout -->
      <div v-if="authStore.isLoggedIn" class="danger-section">
        <SButton variant="danger" block @click="handleLogout">
          <IonIcon :icon="logOutOutline" />
          <span>{{ t('me.logout') }}</span>
        </SButton>
      </div>
    </div>

    <NotificationCenter v-model:open="notificationsOpen" />
  </LayoutPage>
</template>

<style scoped>
.me-bell {
  position: relative;
}

.me-bell__dot {
  position: absolute;
  top: 6px;
  right: 4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--ion-color-danger);
  color: white;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  border: 2px solid var(--ion-background-color, #fff);
}

.page-container {
  padding: var(--adv-space-md);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-md);
  max-width: 560px;
  margin: 0 auto;

  /* Nav icon palette */
  --nav-icon-settings: var(--adv-text-secondary);
  --nav-icon-portfolio: var(--adv-accent);
  --nav-icon-about: var(--adv-success);
  --nav-icon-feedback: var(--adv-accent-orange);
  --nav-icon-developer: var(--adv-primary);
}

/* ── Account Skeleton (Loading) ── */
.account-skeleton {
  padding: var(--adv-space-lg);
  border-radius: var(--adv-radius-lg);
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  display: flex;
  align-items: center;
  gap: var(--adv-space-md);
}

.account-skeleton__avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--adv-border-subtle);
  flex-shrink: 0;
  animation: skeleton-pulse 1.5s ease-in-out infinite;
}

.account-skeleton__lines {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
}

.account-skeleton__line {
  height: 14px;
  border-radius: var(--adv-radius-sm);
  background: var(--adv-border-subtle);
  animation: skeleton-pulse 1.5s ease-in-out infinite;
}

.account-skeleton__line--short {
  width: 40%;
}

.account-skeleton__line--long {
  width: 65%;
}

@keyframes skeleton-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.4;
  }
}

/* ── Logged-in Account Card ── */
.account-card {
  padding: var(--adv-space-lg);
  border-radius: var(--adv-radius-lg);
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
  cursor: pointer;
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
  -webkit-tap-highlight-color: transparent;
}

.account-card:hover {
  background: var(--adv-surface-elevated);
}

.account-card__user {
  display: flex;
  align-items: center;
  gap: var(--adv-space-md);
}

.account-card__avatar {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--adv-gradient-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--adv-shadow-glow);
}

.account-card__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.account-card__avatar-fallback {
  color: #fff;
  font-size: var(--adv-font-title);
  font-weight: 700;
}

.account-card__info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.account-card__name {
  font-size: var(--adv-font-subtitle);
  font-weight: 700;
  color: var(--adv-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-card__email {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-card__chevron {
  font-size: var(--adv-font-body);
  color: var(--adv-text-tertiary);
  flex-shrink: 0;
}

/* ── Account Hero (Not Logged In) ── */
.account-hero {
  padding: var(--adv-space-xl) var(--adv-space-lg);
  border-radius: var(--adv-radius-lg);
  background: var(--adv-gradient-primary);
  color: white;
  position: relative;
  overflow: hidden;
  cursor: pointer;
}

.account-hero__glow {
  position: absolute;
  right: -20%;
  top: -40%;
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  pointer-events: none;
}

.account-hero__glow::after {
  content: '';
  position: absolute;
  left: -60%;
  bottom: -80%;
  width: 120px;
  height: 120px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.06);
}

.account-hero__content {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.account-hero__avatar-ring {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--adv-font-display);
  margin-bottom: var(--adv-space-md);
}

.account-hero__title {
  font-size: var(--adv-font-subtitle);
  font-weight: 700;
  margin: 0 0 var(--adv-space-xs);
}

.account-hero__desc {
  font-size: var(--adv-font-body-sm);
  opacity: 0.8;
  margin: 0 0 var(--adv-space-lg);
  max-width: 240px;
  line-height: 1.4;
}

.account-hero__actions {
  display: flex;
  gap: var(--adv-space-sm);
  width: 100%;
  max-width: 280px;
}

.hero-btn {
  flex: 1;
  height: 44px;
  border-radius: var(--adv-radius-sm);
  font-size: var(--adv-font-body);
  font-weight: 600;
  cursor: pointer;
  transition:
    transform var(--adv-duration-fast) var(--adv-ease-default),
    background var(--adv-duration-fast) var(--adv-ease-default);
  -webkit-tap-highlight-color: transparent;
}

.hero-btn:active {
  transform: scale(0.97);
}

.hero-btn--primary {
  border: none;
  background: rgba(255, 255, 255, 0.95);
  color: var(--ion-color-primary-shade);
}

.hero-btn--primary:hover {
  background: #fff;
}

.hero-btn--ghost {
  border: 1.5px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: white;
}

.hero-btn--ghost:hover {
  background: rgba(255, 255, 255, 0.15);
}

/* ── Danger Section ── */
.danger-section {
  padding-top: var(--adv-space-sm);
}

.danger-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--adv-space-xs);
  width: 100%;
  height: 44px;
  border-radius: var(--adv-radius-md);
  border: 1.5px solid rgba(239, 68, 68, 0.2);
  background: transparent;
  color: var(--ion-color-danger);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  cursor: pointer;
  transition:
    background var(--adv-duration-fast) var(--adv-ease-default),
    transform var(--adv-duration-fast) var(--adv-ease-default);
  -webkit-tap-highlight-color: transparent;
}

.danger-btn:hover {
  background: rgba(239, 68, 68, 0.04);
}

.danger-btn:active {
  transform: scale(0.98);
}
</style>
