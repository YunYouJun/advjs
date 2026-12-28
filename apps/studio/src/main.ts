import { clearLegacyStudioAiCredentials } from '@advjs/agent'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { createStudioSession, resolveStudioService } from './auth/yunle-studio'
import { studioIdentityInjectionKey } from './composables/useStudioIdentity'
import i18n from './i18n'

import router from './router'

import { useAuthStore } from './stores/useAuthStore'

/* Capacitor native plugin initialization (Android shell) */
import { initCapacitorPlugins } from './utils/capacitor'
import { configureStudioCloudFiles } from './utils/cloudSync'

/* Ensure IndexedDB is open (with auto-recovery) before mounting */
import { dbReady } from './utils/db'
import { studioLibraryKey } from './utils/studioLibrary'

/* Telemetry (opt-in, default OFF) */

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
}

/* Catch unhandled promise rejections globally */
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Unhandled Rejection]', event.reason)
})

async function bootstrap(): Promise<void> {
  await Promise.all([router.isReady(), dbReady])
  const auth = useAuthStore(pinia)
  const service = resolveStudioService(location.origin, import.meta.env.VITE_ADVJS_STUDIO_API_ORIGIN)
  if (service && canPersistSignIn()) {
    const identity = createStudioSession(service, auth)
    app.provide(studioIdentityInjectionKey, identity)
    app.provide(studioLibraryKey, identity.library)
    configureStudioCloudFiles(identity.library)
    const redirect = await identity.initialize()
    if (redirect)
      await router.replace(redirect)
  }
  else {
    auth.clearSession()
  }
  app.mount('#app')
  initCapacitorPlugins()
}

function canPersistSignIn() {
  try {
    return Boolean(window.sessionStorage)
  }
  catch {
    // Sandboxed browsers may deny session storage. Local projects still work.
    return false
  }
}

void bootstrap()
