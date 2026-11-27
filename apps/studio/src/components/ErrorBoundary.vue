<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { track } from '../utils/telemetry'

const { t } = useI18n()

const hasError = ref(false)
const errorMessage = ref('')

onErrorCaptured((err: Error) => {
  hasError.value = true
  errorMessage.value = err.message || 'Unknown error'
  console.error('[ErrorBoundary]', err)
  track('error.boundary', {
    msg: err.message,
    stack: (err.stack || '').slice(0, 800),
  })
  return false
})

function handleRetry() {
  hasError.value = false
  errorMessage.value = ''
}

function handleGoHome() {
  hasError.value = false
  errorMessage.value = ''
  window.location.href = '/'
}
</script>

<template>
  <div v-if="hasError" class="error-boundary">
    <div class="error-boundary__card">
      <div class="error-boundary__icon">
        ⚠️
      </div>
      <h2 class="error-boundary__title">
        {{ t('errorBoundary.title') }}
      </h2>
      <p class="error-boundary__message">
        {{ t('errorBoundary.message') }}
      </p>
      <details v-if="errorMessage" class="error-boundary__details">
        <summary>{{ t('errorBoundary.details') }}</summary>
        <code>{{ errorMessage }}</code>
      </details>
      <div class="error-boundary__actions">
        <button type="button" class="error-boundary__btn error-boundary__btn--primary" @click="handleRetry">
          {{ t('errorBoundary.retry') }}
        </button>
        <button type="button" class="error-boundary__btn error-boundary__btn--secondary" @click="handleGoHome">
          {{ t('errorBoundary.goHome') }}
        </button>
      </div>
    </div>
  </div>
  <slot v-else />
</template>

<style scoped>
.error-boundary {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 24px;
  background: var(--adv-surface-page);
}

.error-boundary__card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  max-width: 400px;
  padding: 40px 32px;
  background: var(--adv-surface-card);
  border: 1px solid var(--adv-border-subtle);
  border-radius: var(--adv-radius-lg, 16px);
  box-shadow: var(--adv-shadow-medium);
}

.error-boundary__icon {
  font-size: var(--adv-font-display-xl);
  margin-bottom: 16px;
}

.error-boundary__title {
  font-size: var(--adv-font-title);
  font-weight: 700;
  color: var(--adv-text-primary);
  margin: 0 0 8px;
}

.error-boundary__message {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-secondary);
  margin: 0 0 16px;
  line-height: 1.5;
}

.error-boundary__details {
  width: 100%;
  margin-bottom: 24px;
  text-align: left;
}

.error-boundary__details summary {
  font-size: var(--adv-font-body-sm);
  color: var(--adv-text-tertiary);
  cursor: pointer;
  margin-bottom: 8px;
}

.error-boundary__details code {
  display: block;
  font-size: var(--adv-font-caption);
  color: var(--adv-danger);
  background: var(--adv-surface-elevated);
  padding: 8px 12px;
  border-radius: var(--adv-radius-md, 12px);
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}

.error-boundary__actions {
  display: flex;
  gap: 12px;
}

.error-boundary__btn {
  padding: 10px 24px;
  border-radius: var(--adv-radius-lg, 16px);
  font-size: var(--adv-font-body-sm);
  font-weight: 600;
  border: none;
  cursor: pointer;
  transition: background var(--adv-duration-fast, 150ms) var(--adv-ease-default, ease);
}

.error-boundary__btn:focus-visible {
  outline: 2px solid var(--adv-primary);
  outline-offset: 2px;
}

.error-boundary__btn--primary {
  background: var(--adv-primary);
  color: var(--adv-on-primary);
}

.error-boundary__btn--primary:active {
  background: var(--adv-primary-shade);
}

.error-boundary__btn--secondary {
  background: var(--adv-surface-elevated);
  color: var(--adv-text-secondary);
}

.error-boundary__btn--secondary:active {
  background: var(--adv-surface-hover);
}
</style>
