import { clearLegacyStudioAiCredentials } from '@advjs/agent'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import i18n from './i18n'

import router from './router'

import { useAuthStore } from './stores/useAuthStore'

/* Capacitor native plugin initialization (Android shell) */
import { initCapacitorPlugins } from './utils/capacitor'

/* Ensure IndexedDB is open (with auto-recovery) before mounting */
import { dbReady } from './utils/db'

/* Telemetry (opt-in, default OFF) */
import { startTelemetry, track } from './utils/telemetry'

/* Studio design tokens & base styles */
import './theme/variables.css'
import './theme/global.css'
import './theme/shared.css'

/* UnoCSS (icons via @iconify-json/ri and @iconify-json/vscode-icons) */
import 'virtual:uno.css'

/* AGUI Assets Explorer dependency */
import 'splitpanes/dist/splitpanes.css'

// One-way local migration: discard old provider credentials before any app
// service starts. Values are never read, parsed, logged, or uploaded.
clearLegacyStudioAiCredentials()

const pinia = createPinia()

const app = createApp(App)
  .use(pinia)
  .use(i18n)
  .use(router)

/* Global error handler — catches uncaught errors from components */
app.config.errorHandler = (err, _instance, info) => {
  console.error(`[Vue Error] ${info}:`, err)
  track('error.vue', {
    info,
    msg: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? (err.stack || '').slice(0, 800) : undefined,
  })
}

/* Catch unhandled promise rejections globally */
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Unhandled Rejection]', event.reason)
  track('error.promise', {
    msg: event.reason instanceof Error ? event.reason.message : String(event.reason),
    stack: event.reason instanceof Error ? (event.reason.stack || '').slice(0, 800) : undefined,
  })
})

async function bootstrap(): Promise<void> {
  await Promise.all([router.isReady(), dbReady])
  useAuthStore(pinia).clearSession()
  app.mount('#app')
  initCapacitorPlugins()

  startTelemetry()
}

void bootstrap()
