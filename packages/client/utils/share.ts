export interface AdvShareTextPayload {
  title: string
  subtitle?: string
  endingTitle?: string
  scoreText?: string
  highlight?: string
  playerName?: string
  url: string
  hashtags?: string[]
}

export interface AdvShareUrlOptions {
  playerName?: string
  paramName?: string
}

export interface AdvShareQrOptions {
  x: number
  y: number
  size: number
  dark?: string
  light?: string
  margin?: number
}

const DEFAULT_PLAYER_NAME_STORAGE_KEY = 'advjs:share:player-name'
const MAX_PLAYER_NAME_LENGTH = 20
const SOCIAL_WEBVIEW_RE = /QQ\/|MicroMessenger|Weibo|DingTalk|AlipayClient/i

/** Normalize a user-supplied nickname for share cards and query parameters. */
export function normalizeSharePlayerName(name: string): string {
  return name.trim().slice(0, MAX_PLAYER_NAME_LENGTH)
}

/** Detect embedded social WebViews where `<a download>` is commonly blocked. */
export function isEmbeddedSocialWebView(ua?: string): boolean {
  const agent = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  return SOCIAL_WEBVIEW_RE.test(agent)
}

/** Resolve the canonical share URL without hash-router fragments. */
export function resolveShareUrl(configuredUrl?: string, options: AdvShareUrlOptions = {}): string {
  const base = configuredUrl?.trim()
    || (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '')

  if (!base)
    return ''

  const playerName = normalizeSharePlayerName(options.playerName ?? '')
  const paramName = options.paramName?.trim() || 'name'
  if (!playerName)
    return base

  try {
    const url = new URL(base)
    url.searchParams.set(paramName, playerName)
    return url.href
  }
  catch {
    const separator = base.includes('?') ? '&' : '?'
    return `${base}${separator}${encodeURIComponent(paramName)}=${encodeURIComponent(playerName)}`
  }
}

/** Read an initial nickname from URL search, hash query, or localStorage. */
export function readSharedPlayerName(
  paramName = 'name',
  storageKey = DEFAULT_PLAYER_NAME_STORAGE_KEY,
): string {
  if (typeof window === 'undefined')
    return ''

  const key = paramName.trim() || 'name'
  const searchParams = new URLSearchParams(window.location.search)
  const fromSearch = searchParams.get(key)
  if (fromSearch)
    return normalizeSharePlayerName(fromSearch)

  const hashQueryIndex = window.location.hash.indexOf('?')
  if (hashQueryIndex >= 0) {
    const hashParams = new URLSearchParams(window.location.hash.slice(hashQueryIndex + 1))
    const fromHash = hashParams.get(key)
    if (fromHash)
      return normalizeSharePlayerName(fromHash)
  }

  try {
    const stored = window.localStorage.getItem(storageKey)
    return stored ? normalizeSharePlayerName(stored) : ''
  }
  catch {
    return ''
  }
}

/** Persist a player nickname for subsequent share cards. */
export function saveSharedPlayerName(
  name: string,
  storageKey = DEFAULT_PLAYER_NAME_STORAGE_KEY,
): void {
  if (typeof window === 'undefined')
    return
  const normalized = normalizeSharePlayerName(name)
  try {
    if (normalized)
      window.localStorage.setItem(storageKey, normalized)
    else
      window.localStorage.removeItem(storageKey)
  }
  catch {
    // Ignore storage quota or private-mode errors.
  }
}

/** Format a compact QQ/WeChat-ready share snippet. */
export function formatShareText(payload: AdvShareTextPayload): string {
  const header = `【${payload.subtitle?.trim() || payload.title.trim()}】`
  const parts: string[] = []
  const player = normalizeSharePlayerName(payload.playerName ?? '')
  parts.push(player ? `${player}在《${payload.title}》` : `我在《${payload.title}》`)

  if (payload.scoreText?.trim())
    parts.push(`考了 ${payload.scoreText.trim()}`)
  if (payload.endingTitle?.trim())
    parts.push(`达成结局《${payload.endingTitle.trim()}》`)

  const summary = parts.join('，')
  const detail = payload.highlight?.trim() ? `（${payload.highlight.trim()}）` : ''
  const tags = (payload.hashtags ?? [])
    .map(tag => tag.trim().replace(/^#+/u, ''))
    .filter(Boolean)
    .map(tag => `#${tag}`)
    .join(' ')

  const lines = [
    header,
    `${summary}${detail}`,
    `来试试你能拿什么结局：${payload.url}`,
  ]
  if (tags)
    lines.push(tags)

  return lines.join('\n')
}

/** Copy share text using the Clipboard API with a WebView-compatible fallback. */
export async function copyShareText(text: string): Promise<boolean> {
  if (!text)
    return false

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    }
    catch {
      // Fall through to legacy textarea copy for embedded WebViews.
    }
  }

  if (typeof document === 'undefined' || !document.body)
    return false

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)

  try {
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    return typeof document.execCommand === 'function' ? document.execCommand('copy') : false
  }
  catch {
    return false
  }
  finally {
    textarea.remove()
  }
}

/** Lazy-load `qrcode` and stamp a scannable QR code onto a 2D canvas context. */
export async function renderQrCodeToCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  options: AdvShareQrOptions,
): Promise<boolean> {
  if (!text || typeof document === 'undefined')
    return false

  try {
    const mod = await import('qrcode')
    const qrcode = (mod.default ?? mod) as {
      toCanvas: (
        canvas: HTMLCanvasElement,
        content: string,
        opts: {
          width: number
          margin: number
          errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'
          color: { dark: string, light: string }
        },
      ) => Promise<void>
    }
    const offscreen = document.createElement('canvas')
    await qrcode.toCanvas(offscreen, text, {
      width: options.size,
      margin: options.margin ?? 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: options.dark ?? '#1e2430',
        light: options.light ?? '#ffffff',
      },
    })
    ctx.drawImage(offscreen, options.x, options.y, options.size, options.size)
    return true
  }
  catch {
    return false
  }
}
