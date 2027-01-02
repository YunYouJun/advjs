export const STUDIO_EDITOR_URL = 'https://editor.advjs.org'
export const STUDIO_GITHUB_URL = 'https://github.com/YunYouJun/advjs'

export interface StudioLandingEnv {
  VITE_STUDIO_IOS_DOWNLOAD_URL?: string
  VITE_STUDIO_IOS_APP_STORE_ID?: string
}

export interface StudioLandingConfig {
  iosDownloadUrl: string | null
  iosAppStoreId: string | null
}

const APP_STORE_ID_RE = /^\d{6,16}$/

function parseHttpsUrl(raw: string | undefined): string | null {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed || /\s/.test(trimmed))
    return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
      return null
    return parsed.href
  }
  catch {
    return null
  }
}

function parseAppStoreId(raw: string | undefined): string | null {
  const trimmed = String(raw ?? '').trim()
  return APP_STORE_ID_RE.test(trimmed) ? trimmed : null
}

export function resolveStudioLandingConfig(env: StudioLandingEnv = {}): StudioLandingConfig {
  return {
    iosDownloadUrl: parseHttpsUrl(env.VITE_STUDIO_IOS_DOWNLOAD_URL),
    iosAppStoreId: parseAppStoreId(env.VITE_STUDIO_IOS_APP_STORE_ID),
  }
}
