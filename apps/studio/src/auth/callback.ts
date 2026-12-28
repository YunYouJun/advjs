import { completeStudioLogin, createStudioBrowserClient, resolveStudioService } from './yunle-studio'

// Pages resolves /auth/callback to this HTML entry before the SPA fallback.
// Legacy native links use a fragment. Never pass those to the Web SDK.
async function handleCallback() {
  const { origin, pathname, search, hash } = location
  const params = new URLSearchParams(search)
  const service = resolveStudioService(origin, import.meta.env.VITE_ADVJS_STUDIO_API_ORIGIN)
  if (!service || pathname !== '/auth/callback' || hash || !(params.has('code') || params.has('error'))) {
    history.replaceState(null, '', '/auth/callback')
    document.querySelector('main')?.removeAttribute('hidden')
    return
  }
  try {
    const client = createStudioBrowserClient(service)
    const path = await completeStudioLogin(client)
    if (path) {
      const destination = new URL(path, origin)
      if (destination.origin === origin) {
        location.replace(destination.href)
        return
      }
    }
    client.clearSession()
  }
  catch {
    // Storage or the identity service may be unavailable. Do not log callback details.
  }
  history.replaceState(null, '', '/auth/callback')
  location.replace('/login?callback=rejected')
}

void handleCallback()
