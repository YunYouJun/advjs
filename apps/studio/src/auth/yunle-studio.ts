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

const production = {
  origin: 'https://api.yunle.fun',
  issuer: 'https://auth.yunle.fun/api/auth',
  resource: 'https://advjs-api.yunle.fun',
  redirectUri: 'https://studio.advjs.org/auth/callback',
  allowLocalhostHttp: false,
}

/** Preview hosts cannot receive a production callback or choose an issuer. */
export function resolveStudioService(appOrigin: string, localOverride?: string) {
  if (appOrigin === 'https://studio.advjs.org')
    return production
  try {
    const app = new URL(appOrigin)
    if (app.origin !== appOrigin || !['http:', 'https:'].includes(app.protocol))
      return
    const origin = localStudioOrigin(localOverride, app.hostname)
    if (origin) {
      return {
        origin,
        issuer: `${origin}/api/auth`,
        resource: 'https://api.yunle.fun',
        redirectUri: `${appOrigin}/auth/callback`,
        allowLocalhostHttp: true,
      }
    }
  }
  catch {}
}

export function createStudioBrowserClient(service: typeof production) {
  return createBrowserAuthClient({
    clientId: 'advjs-studio-web',
    resource: service.resource,
    issuer: service.issuer,
    redirectUri: service.redirectUri,
    scope: ['openid', 'profile', 'offline_access'],
    storage: sessionStorage,
    storageKey: `advjs:studio:session:${service.origin}`,
    allowLocalhostHttp: service.allowLocalhostHttp,
  })
}

export async function completeStudioLogin(sdk: Pick<BrowserAuthClient, 'completeCallback'>) {
  const result = await sdk.completeCallback({ requireIss: true, scrubUrl: true })
  if (result?.ok)
    return result.returnTo
}

export function createStudioSession(service: typeof production, mirror: ReturnType<typeof useAuthStore>, sdk: BrowserAuthClient = createStudioBrowserClient(service)) {
  let generation = 0
  const library = createStudioLibrary(service.origin, async () => {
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
      const destination = await completeStudioLogin(sdk)
      if (destination && await refresh())
        return destination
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
