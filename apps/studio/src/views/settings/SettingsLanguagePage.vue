<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import LayoutPage from '../../components/common/LayoutPage.vue'
import { useSettingsStore } from '../../stores/useSettingsStore'

const { t } = useI18n()
const settingsStore = useSettingsStore()

const localeOptions = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '中文' },
]
</script>

<template>
  <LayoutPage
    :title="t('settings.language')"
    show-back-button
    default-href="/tabs/me/settings"
  >
    <div class="page-container">
      <div class="locale-list">
        <button
          v-for="opt in localeOptions"
          :key="opt.value"
          type="button"
          class="locale-item"
          :class="{ 'locale-item--active': settingsStore.locale === opt.value }"
          @click="settingsStore.locale = opt.value"
        >
          <span class="locale-item__label">{{ opt.label }}</span>
          <span v-if="settingsStore.locale === opt.value" class="locale-item__check">
            &#10003;
          </span>
        </button>
      </div>
    </div>
  </LayoutPage>
</template>

<style scoped>
.page-container {
  padding: var(--adv-space-md);
  max-width: 560px;
  margin: 0 auto;
}

/* ── Locale List ── */
.locale-list {
  display: flex;
  flex-direction: column;
  border-radius: var(--adv-radius-lg);
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  box-shadow: var(--adv-shadow-subtle);
  overflow: hidden;
}

.locale-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--adv-space-sm) var(--adv-space-md);
  min-height: 44px;
  border: none;
  background: transparent;
  cursor: pointer;
  transition: background var(--adv-duration-fast) var(--adv-ease-default);
  -webkit-tap-highlight-color: transparent;
}

.locale-item:hover {
  background: var(--adv-surface-elevated);
}

.locale-item + .locale-item {
  border-top: 1px solid var(--adv-border-subtle);
}

.locale-item__label {
  font-size: var(--adv-font-body);
  font-weight: 500;
  color: var(--adv-text-primary);
}

.locale-item--active .locale-item__label {
  color: var(--adv-primary);
  font-weight: 600;
}

.locale-item__check {
  font-size: var(--adv-font-body);
  color: var(--adv-primary);
  font-weight: 700;
}
</style>
