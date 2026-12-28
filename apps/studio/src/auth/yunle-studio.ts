import type { BrowserAuthClient } from '@yunlefun/auth/session'
import type { useAuthStore } from '../stores/useAuthStore'
import { createBrowserAuthClient } from '@yunlefun/auth/session'
import { createStudioLibrary, StudioLibraryError } from '../utils/studioLibrary'

/** The local fixture and the Web app must both be running on loopback. */
export function localStudioOrigin(config: string | undefined, host: string) {
  if (!config || !['localhost', '127.0.0.1'].includes(host))
    return
  try {
    const url = new URL(config)
    if (url.origin === config && ['localhost', '127.0.0.1'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol))
      return url.origin
  }
  catch {}
}

export function createStudioSession(origin: string, mirror: ReturnType<typeof useAuthStore>, sdk: BrowserAuthClient = createBrowserAuthClient({
  clientId: 'advjs-studio-web',
  resource: 'https://api.yunle.fun',
  issuer: `${origin}/api/auth`,
  redirectUri: `${location.origin}/auth/callback`,
  scope: ['openid', 'profile', 'offline_access'],
  storage: sessionStorage,
  storageKey: `advjs:studio:session:${origin}`,
  allowLocalhostHttp: true,
})) {
  let generation = 0
  const library = createStudioLibrary(origin, async () => {
    const epoch = generation
    const user = mirror.userId
    function assertCurrent() {
      if (!user || epoch !== generation || !mirror.isLoggedIn || mirror.userId !== user)
        throw new StudioLibraryError(401)
    }
    assertCurrent()
    const token = await sdk.getAccessToken()
    assertCurrent()
    if (!token) {
      clear()
      throw new StudioLibraryError(401)
    }
    return { token, assertCurrent }
  })

  function clear() {
    generation++
    sdk.clearSession()
    mirror.clearSession()
  }

  async function refresh() {
    const epoch = generation
    try {
      const profile = await sdk.fetchUserInfo()
      if (epoch !== generation)
        return false
      if (!profile) {
        clear()
        return false
      }
      if (profile.userId !== mirror.userId)
        generation++
      mirror.setPlatformUser({
        id: profile.userId,
        name: profile.name || profile.nickname || profile.preferredUsername,
        picture: profile.picture,
      })
      return true
    }
    catch {
      if (epoch === generation) {
        generation++
        mirror.clearSession()
      }
      return false
    }
  }

  async function initialize() {
    if (location.pathname !== '/auth/callback') {
      await refresh()
      return
    }
    try {
      const callback = await sdk.completeCallback({ requireIss: true, scrubUrl: true })
      if (callback?.ok && await refresh())
        return callback.returnTo
    }
    catch {}
    clear()
    mirror.setAuthError('login.callbackRejected')
    return '/login'
  }

  return {
    library,
    initialize,
    configured: true,
    refresh,
    async login(returnTo: string) {
      await sdk.login({ returnTo })
      return 'redirecting' as const
    },
    async logout() {
      clear()
      return true
    },
  }
}
