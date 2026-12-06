import type { StudioIdentityCoordinator } from './auth/identity-coordinator'
import { clearLegacyStudioAiCredentials } from '@advjs/agent'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { createStudioIdentityCoordinator } from './auth/identity-coordinator'
import { resolveStudioSsoConfig } from './auth/sso-config'
/* CloudBase auth restore */
import { useCloudbaseApp, useCloudbaseAuth } from './composables/useCloudbase'
import { studioIdentityInjectionKey } from './composables/useStudioIdentity'
import i18n from './i18n'

import router from './router'

import { useAuthStore } from './stores/useAuthStore'

/* Capacitor native plugin initialization (Android shell) */
import { initCapacitorPlugins } from './utils/capacitor'

/* CloudBase SDK Vue Plugin */
import { cloudbasePlugin } from './utils/cloudbase'

/* Ensure IndexedDB is open (with auto-recovery) before mounting */
import { dbReady } from './utils/db'

/* Telemetry (opt-in, default OFF) */
import { attachCloudbase, startTelemetry, track } from './utils/telemetry'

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
  .use(cloudbasePlugin)
  .use(i18n)
  .use(router)

let hostIdentitySyncRegistered = false
let cloudbaseAuthSyncRegistered = false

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

async function restoreCloudbaseSession(): Promise<void> {
  try {
    const auth = app.runWithContext(() => useCloudbaseAuth())
    const authStore = useAuthStore(pinia)
    const ssoConfig = resolveStudioSsoConfig(window.location.origin)
    const identity = createStudioIdentityCoordinator({ auth, mirror: authStore, config: ssoConfig, navigate: target => router.replace(target) })
    app.provide(studioIdentityInjectionKey, identity)
    registerCloudbaseAuthSync(auth, identity)
    registerHostIdentitySync(identity)
    await identity.initialize()
  }
  catch {
    // CloudBase not configured — skip auth restore
    useAuthStore(pinia).clearSession()
  }
}

function registerCloudbaseAuthSync(
  auth: ReturnType<typeof useCloudbaseAuth>,
  identity: StudioIdentityCoordinator,
): void {
  if (cloudbaseAuthSyncRegistered)
    return
  cloudbaseAuthSyncRegistered = true
  auth.onAuthStateChange(() => {
    void identity.refresh()
  })
}

function registerHostIdentitySync(identity: StudioIdentityCoordinator): void {
  if (hostIdentitySyncRegistered)
    return
  hostIdentitySyncRegistered = true

  window.addEventListener('ylf:identityChanged', () => {
    void identity.synchronizeHost()
  })
}

async function bootstrap(): Promise<void> {
  await Promise.all([router.isReady(), dbReady])
  await restoreCloudbaseSession()
  app.mount('#app')
  initCapacitorPlugins()

  // Wire telemetry — opt-in dialog is shown by `TelemetryOptInPrompt.vue`.
  try {
    const cloudApp = app.runWithContext(() => useCloudbaseApp())
    attachCloudbase(cloudApp)
  }
  catch {
    // CloudBase not configured — telemetry stays in queue-only mode
  }
  startTelemetry()
}

void bootstrap()
