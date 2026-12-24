import { ManagedCreativeTeamClient } from '@advjs/agent/creative-team-compat'
import { inject, onBeforeUnmount, onMounted, watch } from 'vue'
import { createRuntimeAccessTokenGetter, parseAuthenticatedCloudbaseSession } from '../auth/cloudbase-session'
import { useAuthStore } from '../stores/useAuthStore'
import { useCreativeTeamStore } from '../stores/useCreativeTeamStore'
import { useStudioStore } from '../stores/useStudioStore'
import { resolveManagedVoiceServiceUrl } from '../utils/managedVoiceHttp'
import { cloudbaseAuthInjectionKey } from './useCloudbase'
import { useStudioIdentity } from './useStudioIdentity'

/** A visible workspace reads persisted state; only explicit author actions submit work. */
export function useCreativeTeamSession() {
  const sdk = inject(cloudbaseAuthInjectionKey, undefined)
  const auth = useAuthStore()
  const studio = useStudioStore()
  const store = useCreativeTeamStore()
  const identity = useStudioIdentity()
  const endpoint = resolveManagedVoiceServiceUrl(import.meta.env.VITE_ADVJS_AI_RUNTIME_URL)
  const configured = Boolean(endpoint && import.meta.env.VITE_ADVJS_AI_RUNTIME_PROTOCOL === 'v2'
    && import.meta.env.VITE_ADVJS_AI_RUNTIME_APPLICATION_ID === 'advjs-studio-web')
  let timer: ReturnType<typeof setInterval> | undefined
  let generation = 0

  watch([() => auth.userId, () => auth.isLoggedIn, () => studio.currentProject?.projectId], ([accountId, loggedIn, projectId]) => {
    const epoch = ++generation
    store.disconnect()
    if (!configured || !endpoint || !sdk || !loggedIn || !accountId || !projectId)
      return
    const sessionAuth = identity?.sessionAuth() ?? sdk
    const isCurrent = () => epoch === generation && auth.userId === accountId && auth.isLoggedIn && studio.currentProject?.projectId === projectId
    const assertCurrent = (value: unknown) => {
      if (!isCurrent() || parseAuthenticatedCloudbaseSession(value)?.user.id !== accountId)
        throw new Error('Creative session changed')
      return value
    }
    store.configure({
      accountId,
      projectId,
      client: new ManagedCreativeTeamClient({
        baseUrl: endpoint,
        accountId,
        getAccessToken: createRuntimeAccessTokenGetter({
          getSession: async () => assertCurrent(await sessionAuth.getSession()),
          refreshSession: async token => assertCurrent(await sessionAuth.refreshSession(token)),
        }, { onSessionExpired: () => {
          if (isCurrent())
            auth.clearSession()
        } }),
      }),
    })
    void store.refresh()
  }, { immediate: true, flush: 'sync' })

  function recover() {
    if (document.visibilityState === 'visible')
      void store.refresh()
  }
  onMounted(() => {
    window.addEventListener('online', recover)
    document.addEventListener('visibilitychange', recover)
    timer = setInterval(() => {
      if (store.needsPolling && document.visibilityState === 'visible')
        void store.refresh()
    }, 5000)
  })
  onBeforeUnmount(() => {
    generation += 1
    clearInterval(timer)
    window.removeEventListener('online', recover)
    document.removeEventListener('visibilitychange', recover)
    store.disconnect()
  })
  return { configured }
}
