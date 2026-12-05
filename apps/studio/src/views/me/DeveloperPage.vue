<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import LayoutPage from '../../components/common/LayoutPage.vue'
import { studioIcons } from '../../components/ui/icons'
import NavGroup from '../../components/ui/NavGroup.vue'
import NavItem from '../../components/ui/NavItem.vue'
import SIcon from '../../components/ui/SIcon.vue'
import { useCloudbase } from '../../composables/useCloudbase'
import { showAlert, showToast } from '../../composables/useStudioOverlay'
import { useAuthStore } from '../../stores/useAuthStore'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { clearSeedMarketplace, seedMarketplace } from '../../utils/seedMarketplace'

const { t } = useI18n()
const settingsStore = useSettingsStore()
const authStore = useAuthStore()
const router = useRouter()

const showDebugInfo = ref(false)

// CloudBase may not be configured (no VITE_TCB_ENV_ID); the market tools hide
// when it's unavailable. Same defensive pattern as MarketplacePage.
let cloudApp: ReturnType<typeof useCloudbase>['app'] | null = null
try {
  cloudApp = useCloudbase().app
}
catch {
  // CloudBase not configured
}
const hasCloud = ref(!!cloudApp)
const isSeeding = ref(false)

function presentToast(message: string) {
  showToast({ message, duration: 2000, position: 'top' })
}

async function handleSeedMarket() {
  if (!cloudApp || isSeeding.value)
    return
  if (!authStore.isLoggedIn) {
    presentToast(t('developer.seedNeedsLogin'))
    return
  }
  isSeeding.value = true
  try {
    const { inserted, skipped } = await seedMarketplace(
      cloudApp,
      authStore.userId!,
      authStore.displayName,
    )
    presentToast(t('developer.seedMarketDone', { inserted, skipped }))
  }
  catch (err) {
    presentToast(`${t('developer.seedMarketFailed')}: ${err instanceof Error ? err.message : String(err)}`)
  }
  finally {
    isSeeding.value = false
  }
}

async function handleClearSeed() {
  if (!cloudApp || !authStore.isLoggedIn) {
    presentToast(t('developer.seedNeedsLogin'))
    return
  }
  await showAlert({
    header: t('developer.clearSeed'),
    message: t('developer.clearSeedConfirm'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('developer.clearSeed'),
        role: 'destructive',
        handler: async () => {
          try {
            const { removed } = await clearSeedMarketplace(cloudApp!, authStore.userId!)
            presentToast(t('developer.clearSeedDone', { removed }))
          }
          catch (err) {
            presentToast(`${t('developer.seedMarketFailed')}: ${err instanceof Error ? err.message : String(err)}`)
          }
        },
      },
    ],
  })
}

function toggleDebugInfo() {
  showDebugInfo.value = !showDebugInfo.value
}

async function clearAllData() {
  await showAlert({
    header: t('developer.resetTitle'),
    message: t('developer.resetMessage'),
    buttons: [
      { text: t('common.cancel'), role: 'cancel' },
      {
        text: t('developer.reset'),
        role: 'destructive',
        handler: () => {
          localStorage.clear()
          sessionStorage.clear()
          showToast({
            message: t('developer.resetDone'),
            duration: 2000,
            position: 'top',
          })
          setTimeout(() => window.location.reload(), 1500)
        },
      },
    ],
  })
}

async function copyDebugInfo() {
  const info = {
    userAgent: navigator.userAgent,
    language: navigator.language,
    platform: navigator.platform,
    theme: settingsStore.theme,
    locale: settingsStore.locale,
    storageKeys: Object.keys(localStorage),
    timestamp: new Date().toISOString(),
  }
  try {
    await navigator.clipboard.writeText(JSON.stringify(info, null, 2))
    showToast({
      message: t('developer.copied'),
      duration: 1500,
      position: 'top',
    })
  }
  catch {
    // ignore
  }
}

function reloadApp() {
  window.location.reload()
}

function disableDeveloperMode() {
  settingsStore.developerMode = false
  showToast({
    message: t('developer.disabled'),
    duration: 1500,
    position: 'top',
  })
  router.replace('/tabs/me')
}

const debugInfo = {
  version: '0.0.1',
  userAgent: navigator.userAgent,
  language: navigator.language,
  platform: navigator.platform,
  storageUsed: (() => {
    let total = 0
    for (const key of Object.keys(localStorage)) {
      total += (localStorage.getItem(key) || '').length
    }
    return `${(total / 1024).toFixed(1)} KB`
  })(),
}
</script>

<template>
  <LayoutPage :title="t('developer.title')" show-back-button default-href="/tabs/me">
    <div class="page-container">
      <!-- Debug Tools -->
      <div class="section-title">
        {{ t('developer.tools') }}
      </div>
      <NavGroup>
        <NavItem
          :icon="studioIcons.bug"
          icon-variant="blue"
          :label="t('developer.debugInfo')"
          :badge="showDebugInfo ? 'ON' : 'OFF'"
          :chevron="false"
          @click="toggleDebugInfo"
        />
        <NavItem
          :icon="studioIcons.terminal"
          icon-variant="teal"
          :label="t('developer.copyDebug')"
          :chevron="false"
          @click="copyDebugInfo"
        />
        <NavItem
          :icon="studioIcons.refresh"
          icon-variant="green"
          :label="t('developer.reload')"
          :chevron="false"
          @click="reloadApp"
        />
      </NavGroup>

      <!-- Debug Info Panel -->
      <div v-if="showDebugInfo" class="debug-panel">
        <div class="debug-panel__title">
          <SIcon :icon="studioIcons.server" />
          {{ t('developer.systemInfo') }}
        </div>
        <div class="debug-panel__row">
          <span class="debug-panel__key">Version</span>
          <span class="debug-panel__val">{{ debugInfo.version }}</span>
        </div>
        <div class="debug-panel__row">
          <span class="debug-panel__key">Platform</span>
          <span class="debug-panel__val">{{ debugInfo.platform }}</span>
        </div>
        <div class="debug-panel__row">
          <span class="debug-panel__key">Language</span>
          <span class="debug-panel__val">{{ debugInfo.language }}</span>
        </div>
        <div class="debug-panel__row">
          <span class="debug-panel__key">Storage</span>
          <span class="debug-panel__val">{{ debugInfo.storageUsed }}</span>
        </div>
        <div class="debug-panel__row">
          <span class="debug-panel__key">Theme</span>
          <span class="debug-panel__val">{{ settingsStore.theme }}</span>
        </div>
        <div class="debug-panel__row debug-panel__row--ua">
          <span class="debug-panel__key">UA</span>
          <span class="debug-panel__val">{{ debugInfo.userAgent }}</span>
        </div>
      </div>

      <!-- Marketplace Tools -->
      <template v-if="hasCloud">
        <div class="section-title">
          {{ t('developer.marketTools') }}
        </div>
        <NavGroup>
          <NavItem
            :icon="studioIcons.storefront"
            icon-variant="blue"
            :label="t('developer.seedMarket')"
            :desc="t('developer.seedMarketDesc')"
            :badge="isSeeding ? '…' : undefined"
            :chevron="false"
            @click="handleSeedMarket"
          />
          <NavItem
            :icon="studioIcons.trash"
            icon-variant="orange"
            :label="t('developer.clearSeed')"
            :chevron="false"
            @click="handleClearSeed"
          />
        </NavGroup>
      </template>

      <!-- Danger Zone -->
      <div class="section-title section-title--danger">
        {{ t('developer.dangerZone') }}
      </div>
      <NavGroup danger>
        <NavItem
          :icon="studioIcons.closeCircle"
          icon-variant="orange"
          :label="t('developer.disable')"
          danger
          :chevron="false"
          @click="disableDeveloperMode"
        />
        <NavItem
          :icon="studioIcons.trash"
          icon-variant="red"
          :label="t('developer.resetAll')"
          danger
          :chevron="false"
          @click="clearAllData"
        />
      </NavGroup>
    </div>
  </LayoutPage>
</template>

<style scoped>
.page-container {
  padding: var(--adv-space-md);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
  max-width: 560px;
  margin: 0 auto;
}

.section-title {
  font-size: var(--adv-font-caption);
  font-weight: 600;
  color: var(--adv-text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: var(--adv-space-sm) var(--adv-space-sm) 0;
}

.section-title--danger {
  color: var(--adv-danger);
}

/* ── Debug Panel ── */
.debug-panel {
  border-radius: var(--adv-radius-lg);
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
  padding: var(--adv-space-md) var(--adv-space-lg);
  display: flex;
  flex-direction: column;
  gap: var(--adv-space-sm);
}

.debug-panel__title {
  display: flex;
  align-items: center;
  gap: var(--adv-space-xs);
  font-size: var(--adv-font-body-sm);
  font-weight: 700;
  color: var(--adv-text-primary);
  padding-bottom: var(--adv-space-xs);
  border-bottom: 1px solid var(--adv-border-subtle);
}

.debug-panel__row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--adv-space-md);
}

.debug-panel__row--ua {
  flex-direction: column;
  gap: var(--adv-space-xs);
}

.debug-panel__key {
  font-size: var(--adv-font-caption);
  font-weight: 600;
  color: var(--adv-text-tertiary);
  flex-shrink: 0;
}

.debug-panel__val {
  font-size: var(--adv-font-caption);
  color: var(--adv-text-secondary);
  text-align: right;
  word-break: break-all;
}

.debug-panel__row--ua .debug-panel__val {
  text-align: left;
  font-size: var(--adv-font-caption);
  line-height: 1.4;
  opacity: 0.7;
}
</style>
