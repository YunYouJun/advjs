import type { AdvGameAudioAsset } from '@advjs/types'

export interface DownloadAudioSource {
  src: string
  mime?: string
}

export type DownloadAudioResult
  = | { mode: 'blob', filename: string }
    | { mode: 'fallback', url: string, filename: string }

export interface DownloadAudioAssetOptions {
  id: string
  title?: string
  asset: AdvGameAudioAsset
  fetch?: typeof fetch
  revokeDelayMs?: number
}

const KNOWN_AUDIO_EXTENSIONS = new Set([
  'mp3',
  'mp4',
  'ogg',
  'oga',
  'opus',
  'wav',
  'flac',
  'm4a',
  'aac',
  'webm',
  'aiff',
  'aif',
  'mid',
  'midi',
])

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'application/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/x-aac': 'aac',
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/aiff': 'aiff',
  'audio/x-aiff': 'aiff',
  'audio/midi': 'mid',
  'audio/x-midi': 'mid',
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'blob:', 'data:'])

const ALLOWED_DOWNLOAD_MIMES = new Set([
  '',
  'application/ogg',
  'video/webm',
  'video/mp4',
  'application/octet-stream',
  'binary/octet-stream',
])

/** Select the best downloadable source URL for a game audio asset. */
export function resolveDownloadAudioSource(asset: AdvGameAudioAsset | undefined): DownloadAudioSource | undefined {
  if (asset?.src.trim())
    return { src: asset.src, mime: asset.mime }
  if (asset?.variants?.aac?.src.trim())
    return { src: asset.variants.aac.src, mime: asset.variants.aac.mime ?? 'audio/mp4' }
  if (asset?.variants?.opus?.src.trim())
    return { src: asset.variants.opus.src, mime: asset.variants.opus.mime ?? 'audio/webm' }
  return undefined
}

/** Extract a known audio file extension from a non-blob/data URL pathname. */
export function audioExtensionFromUrl(src: string): string | undefined {
  if (/^(?:blob|data):/iu.test(src))
    return undefined
  try {
    const pathname = new URL(src, 'http://localhost').pathname
    const segment = pathname.split('/').pop() ?? ''
    const dot = segment.lastIndexOf('.')
    if (dot <= 0)
      return undefined
    const ext = segment.slice(dot + 1).toLowerCase()
    return KNOWN_AUDIO_EXTENSIONS.has(ext) ? ext : undefined
  }
  catch {
    return undefined
  }
}

/** Map an audio MIME type (ignoring parameters) to a file extension. */
export function audioExtensionFromMime(mime?: string): string | undefined {
  if (!mime)
    return undefined
  const base = mime.split(';')[0]?.trim().toLowerCase()
  return base ? MIME_EXTENSIONS[base] : undefined
}

function sanitizeFilenameBase(value: string): string {
  let result = ''
  let lastWasDash = false
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (code <= 0x1F || code === 0x7F || '\\/:*?"<>|'.includes(ch)) {
      if (!lastWasDash) {
        result += '-'
        lastWasDash = true
      }
    }
    else {
      result += ch
      lastWasDash = false
    }
  }
  return result
    .replace(/\s+/gu, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/gu, '')
}

/** Derive a safe download filename using title/id and URL/MIME extension. */
export function buildAudioDownloadFilename(options: {
  id: string
  title?: string
  src: string
  mime?: string
  blobMime?: string
}): string {
  const ext = audioExtensionFromUrl(options.src)
    ?? audioExtensionFromMime(options.blobMime)
    ?? audioExtensionFromMime(options.mime)
  let base = (options.title ? sanitizeFilenameBase(options.title) : '')
    || sanitizeFilenameBase(options.id)
    || 'bgm'
  if (ext) {
    const suffix = `.${ext}`
    if (base.toLowerCase().endsWith(suffix))
      base = base.slice(0, -suffix.length)
    return `${base}${suffix}`
  }
  return base.includes('.') ? `${base}.audio` : base
}

/** Download an audio asset via Blob anchor, returning a fallback link target on CORS/network failure. */
export async function downloadAudioAsset(options: DownloadAudioAssetOptions): Promise<DownloadAudioResult> {
  const source = resolveDownloadAudioSource(options.asset)
  if (!source)
    throw new Error('No downloadable audio source available')

  const baseUrl = globalThis.location?.href ?? 'http://localhost'
  const protocol = new URL(source.src, baseUrl).protocol
  if (!ALLOWED_PROTOCOLS.has(protocol))
    throw new Error('Unsupported audio download URL protocol')

  const isHttp = protocol === 'http:' || protocol === 'https:'
  const fallbackFilename = buildAudioDownloadFilename({
    id: options.id,
    title: options.title,
    src: source.src,
    mime: source.mime,
  })
  const fetchFn = options.fetch ?? globalThis.fetch
  let response: Response
  try {
    response = await fetchFn(source.src, isHttp ? { mode: 'cors' } : undefined)
  }
  catch (error) {
    if (isHttp)
      return { mode: 'fallback', url: source.src, filename: fallbackFilename }
    throw error
  }

  if (!response.ok)
    throw new Error(`HTTP ${response.status}`)

  const blob = await response.blob()
  if (blob.size === 0)
    throw new Error('Empty audio download response')

  const baseMime = blob.type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (!baseMime.startsWith('audio/') && !ALLOWED_DOWNLOAD_MIMES.has(baseMime))
    throw new Error(`Unexpected content type for audio download: ${baseMime}`)

  const filename = buildAudioDownloadFilename({
    id: options.id,
    title: options.title,
    src: source.src,
    mime: source.mime,
    blobMime: blob.type,
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()

  const revokeDelayMs = options.revokeDelayMs ?? 1000
  if (revokeDelayMs === 0)
    URL.revokeObjectURL(url)
  else
    setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs)

  return { mode: 'blob', filename }
}
