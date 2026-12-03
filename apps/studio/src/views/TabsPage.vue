<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterView, useRoute, useRouter } from 'vue-router'
import ManagedAgentProposalReview from '../components/agent/ManagedAgentProposalReview.vue'
import ManagedAgentTaskRail from '../components/agent/ManagedAgentTaskRail.vue'
import { studioIcons } from '../components/ui/icons'
import SIcon from '../components/ui/SIcon.vue'
import SPage from '../components/ui/SPage.vue'
import STabBar from '../components/ui/STabBar.vue'
import { useCreativeTeamSession } from '../composables/useCreativeTeamSession'
import { useResponsive } from '../composables/useResponsive'
import { useStudioStore } from '../stores/useStudioStore'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const studioStore = useStudioStore()
const { isDesktop } = useResponsive()
useCreativeTeamSession()

// Auto-restore last project on page reload (global, runs once for all tabs)
onMounted(() => {
  if (!studioStore.currentProject)
    studioStore.autoRestoreLastProject()
})

const navItems = [
  { tab: 'workspace', href: '/tabs/workspace', icon: studioIcons.layers, label: 'tabs.workspace' },
  { tab: 'world', href: '/tabs/world', icon: studioIcons.globe, label: 'tabs.world' },
  { tab: 'play', href: '/tabs/play', icon: studioIcons.play, label: 'tabs.play' },
  { tab: 'me', href: '/tabs/me', icon: studioIcons.person, label: 'tabs.me' },
]

const activeTab = computed(() => {
  const path = route.path
  if (path.startsWith('/tabs/world'))
    return 'world'
  if (path.startsWith('/tabs/play'))
    return 'play'
  if (path.startsWith('/tabs/me'))
    return 'me'
  return 'workspace'
})

const mobileTabItems = computed(() =>
  navItems.map(item => ({
    key: item.tab,
    label: t(item.label),
    icon: item.icon,
  })),
)

function handleTabChange(tabKey: string) {
  const target = navItems.find(item => item.tab === tabKey)
  if (target && route.path !== target.href)
    void router.push(target.href)
}
</script>

<template>
  <SPage>
    <div class="tabs-layout" :class="[{ 'tabs-layout--desktop': isDesktop }]">
      <!-- Desktop sidebar navigation -->
      <nav v-if="isDesktop" class="sidebar-nav" aria-label="Primary navigation">
        <router-link
          v-for="item in navItems"
          :key="item.tab"
          :to="item.href"
          :data-tab="item.tab"
          class="sidebar-nav__item"
          :class="{ 'sidebar-nav__item--active': activeTab === item.tab }"
        >
          <SIcon :icon="item.icon" class="sidebar-nav__icon" />
          <span class="sidebar-nav__label">{{ t(item.label) }}</span>
        </router-link>
      </nav>

      <!-- Main content area -->
      <div class="tabs-layout__main">
        <div class="tabs-layout__outlet">
          <RouterView />
        </div>

        <!-- Mobile bottom tab bar -->
        <STabBar
          v-if="!isDesktop"
          :model-value="activeTab"
          :items="mobileTabItems"
          class="tabs-layout__tabbar"
          @update:model-value="handleTabChange"
        >
          <template #icon="{ item }">
            <SIcon :icon="item.icon" />
          </template>
        </STabBar>
      </div>

      <ManagedAgentProposalReview />
      <ManagedAgentTaskRail />
    </div>
  </SPage>
</template>

<style scoped>
.tabs-layout {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.tabs-layout--desktop {
  flex-direction: row;
}

.tabs-layout__main {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.tabs-layout__outlet {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.tabs-layout__tabbar {
  flex-shrink: 0;
}

/* ── Desktop Sidebar ── */
.sidebar-nav {
  display: flex;
  flex-direction: column;
  width: 72px;
  background: var(--adv-surface-card);
  border-right: 1px solid var(--adv-border-subtle);
  padding: var(--adv-space-sm) 0;
  gap: 2px;
  flex-shrink: 0;
  overflow-y: auto;
}

.sidebar-nav__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 10px 4px;
  text-decoration: none;
  color: var(--adv-text-secondary);
  border-radius: var(--adv-radius-md, 12px);
  margin: 0 6px;
  transition:
    background var(--adv-duration-fast, 150ms) ease,
    color var(--adv-duration-fast, 150ms) ease;
  -webkit-tap-highlight-color: transparent;
}

.sidebar-nav__item:hover {
  background: var(--adv-surface-elevated);
}

.sidebar-nav__item--active {
  color: var(--adv-primary);
  background: var(--adv-primary-light);
}

.sidebar-nav__icon {
  font-size: var(--adv-font-lg);
}

.sidebar-nav__label {
  font-size: var(--adv-font-caption);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}
</style>
