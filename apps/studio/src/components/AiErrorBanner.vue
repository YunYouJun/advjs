<script setup lang="ts">
import type { AiAuthoringError } from '../utils/aiAuthoring/result'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { studioIcons } from './ui/icons'
import SButton from './ui/SButton.vue'
import SIcon from './ui/SIcon.vue'

const props = defineProps<{
  error: AiAuthoringError
}>()

const emit = defineEmits<{
  retry: []
}>()

const { t } = useI18n()
const router = useRouter()

const colorMap: Record<AiAuthoringError['type'], 'danger' | 'warning' | 'medium'> = {
  auth: 'danger',
  rate_limit: 'warning',
  network: 'warning',
  timeout: 'warning',
  not_found: 'danger',
  aborted: 'medium',
  not_configured: 'warning',
  unknown: 'danger',
}

const color = computed(() => colorMap[props.error.type] || 'danger')

const retryVariant = computed(() => {
  if (color.value === 'danger')
    return 'danger'
  if (color.value === 'warning')
    return 'accent'
  return 'secondary'
})

const label = computed(() => {
  // Map error type → i18n label
  const key = `aiAuthoring.error.${camelCase(props.error.type)}`
  return t(key)
})

function camelCase(s: string): string {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
}

function gotoSettings() {
  router.push('/tabs/me/ai')
}

const showSettings = computed(() =>
  props.error.type === 'auth' || props.error.type === 'not_configured',
)
</script>

<template>
  <div class="ai-error-banner" :class="`ai-error-banner--${color}`">
    <SIcon :icon="studioIcons.alertCircle" class="ai-error-banner__icon" />
    <div class="ai-error-banner__body">
      <p class="ai-error-banner__title">
        <strong>{{ label }}</strong>
      </p>
      <p class="ai-error-banner__detail">
        {{ error.message }}
      </p>
    </div>
    <div class="ai-error-banner__actions">
      <SButton
        v-if="showSettings"
        size="sm"
        variant="ghost"
        @click="gotoSettings"
      >
        <SIcon :icon="studioIcons.settings" />
        {{ t('aiAuthoring.error.gotoSettings') }}
      </SButton>
      <SButton
        v-if="error.retryable"
        size="sm"
        :variant="retryVariant"
        @click="emit('retry')"
      >
        <SIcon :icon="studioIcons.refresh" />
        {{ t('aiAuthoring.error.retry') }}
      </SButton>
    </div>
  </div>
</template>

<style scoped>
.ai-error-banner {
  display: flex;
  align-items: flex-start;
  gap: var(--adv-space-sm);
  margin: 0 var(--adv-space-md) var(--adv-space-sm);
  padding: var(--adv-space-sm) var(--adv-space-md);
  border-radius: var(--adv-radius-md);
  border-left: 3px solid currentColor;
  background: var(--adv-surface-elevated);
}

.ai-error-banner--danger {
  color: var(--adv-danger);
}

.ai-error-banner--warning {
  color: var(--adv-warning);
}

.ai-error-banner--medium {
  color: var(--adv-text-secondary);
}

.ai-error-banner__icon {
  font-size: 1.25rem;
  flex-shrink: 0;
  margin-top: 2px;
}

.ai-error-banner__body {
  flex: 1;
  min-width: 0;
}

.ai-error-banner__title {
  margin: 0 0 4px;
  color: var(--adv-text-primary);
  font-size: var(--adv-font-body-sm);
}

.ai-error-banner__detail {
  display: block;
  margin: 0;
  color: var(--adv-text-secondary);
  font-size: var(--adv-font-caption);
  word-break: break-word;
}

.ai-error-banner__actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
}
</style>
