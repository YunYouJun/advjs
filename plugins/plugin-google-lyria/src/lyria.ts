import type {
  AdvMusicBrief,
  AdvMusicCandidate,
  AdvMusicContext,
  AdvMusicDoctorResult,
  AdvMusicGenerationDispatchResult,
  AdvMusicGenerationFormat,
  AdvMusicGenerationRequest,
  AdvMusicModelCapability,
  AdvMusicProvider,
  AdvMusicProviderQueryResult,
  AdvMusicUsage,
} from '@advjs/types'
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { dirname, isAbsolute, relative, resolve } from 'pathe'

export const GOOGLE_LYRIA_PROVIDER_ID = 'google-lyria'
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com'
const MAX_AUDIO_BYTES = 64 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 300_000

export const GOOGLE_LYRIA_MODELS: readonly AdvMusicModelCapability[] = Object.freeze([
  {
    id: 'lyria-4',
    formats: ['mp3', 'wav'],
    minDurationSeconds: 45,
    maxDurationSeconds: 300,
    supportsInstrumental: true,
    supportsLyrics: true,
    supportsAsyncPolling: true,
    estimatedCost: { currency: 'USD', amountMicros: 100_000 },
  },
  {
    id: 'lyria-3.5',
    formats: ['mp3', 'wav'],
    minDurationSeconds: 30,
    maxDurationSeconds: 180,
    supportsInstrumental: true,
    supportsLyrics: true,
    supportsAsyncPolling: true,
    estimatedCost: { currency: 'USD', amountMicros: 100_000 },
  },
  {
    id: 'lyria-3-clip-preview',
    formats: ['mp3', 'wav'],
    minDurationSeconds: 15,
    maxDurationSeconds: 30,
    supportsInstrumental: true,
    supportsLyrics: true,
    supportsAsyncPolling: true,
    estimatedCost: null,
  },
])

export class GoogleLyriaProviderError extends Error {
  readonly code: string
  readonly dispatched: boolean

  constructor(code: string, dispatched: boolean, message?: string) {
    super(message ? `${code}: ${message}` : code)
    this.name = 'GoogleLyriaProviderError'
    this.code = code
    this.dispatched = dispatched
  }
}

export interface GoogleLyriaProviderOptions {
  /** API key injected by a trusted Node host; defaults to process.env.GEMINI_API_KEY. */
  apiKey?: string
  /** Override Gemini API origin (e.g. for local HTTP contract tests). */
  baseURL?: string
  /** Custom fetch implementation for trusted hosts and unit tests. */
  fetch?: typeof globalThis.fetch
  /** Request timeout in milliseconds (default 300_000 for full songs). */
  timeoutMs?: number
  /** Default to async background interactions mode when supported. */
  background?: boolean
}

function within(root: string, target: string): boolean {
  const local = relative(root, target)
  return local === '' || (!isAbsolute(local) && local !== '..' && !local.startsWith('../'))
}

async function ensureOutputDirectory(root: string): Promise<{ canonicalRoot: string, directory: string }> {
  const canonicalRoot = await realpath(resolve(root))
  const target = resolve(canonicalRoot, '.advjs/music/previews/google-lyria')
  let ancestor = target
  for (;;) {
    try {
      if (!within(canonicalRoot, await realpath(ancestor)))
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_PATH_INVALID', false, 'Output path resolves outside project')
      break
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw error
      ancestor = dirname(ancestor)
    }
  }
  await mkdir(target, { recursive: true })
  const canonical = await realpath(target)
  if (!within(canonicalRoot, canonical))
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_PATH_INVALID', false, 'Output path resolves outside project')
  return { canonicalRoot, directory: canonical }
}

/** Deterministic prompt builder from shared AdvMusicBrief metadata. */
export function buildLyriaPrompt(usage: AdvMusicUsage, brief: AdvMusicBrief): string {
  const parts: string[] = [
    `Game music role: ${usage}.`,
    brief.summary.trim(),
  ]
  if (brief.style?.trim())
    parts.push(`Style: ${brief.style.trim()}.`)
  if (brief.mood?.trim())
    parts.push(`Mood: ${brief.mood.trim()}.`)
  if (brief.tempoBpm !== undefined)
    parts.push(`Tempo: ${Math.round(brief.tempoBpm)} BPM.`)
  if (brief.durationSeconds !== undefined)
    parts.push(`Target duration: ${Math.round(brief.durationSeconds)} seconds.`)
  if (brief.instrumental === true)
    parts.push('Instrumental only, no vocals.')
  else if (brief.instrumental === false)
    parts.push('Include expressive vocals matching the brief.')
  if (brief.loopIntent === true)
    parts.push('Structure for clean seamless looping.')
  if (brief.notes?.trim())
    parts.push(`Additional notes: ${brief.notes.trim()}`)
  return parts.join(' ')
}

function normalizeMimeAndFormat(mimeType: unknown, fallbackFormat: AdvMusicGenerationFormat): { mimeType: string, format: AdvMusicGenerationFormat } {
  const raw = typeof mimeType === 'string' ? mimeType.split(';')[0]!.trim().toLowerCase() : ''
  if (raw === 'audio/wav' || raw === 'audio/x-wav' || raw === 'audio/wave')
    return { mimeType: 'audio/wav', format: 'wav' }
  if (raw === 'audio/mp3' || raw === 'audio/mpeg')
    return { mimeType: 'audio/mpeg', format: 'mp3' }
  if (fallbackFormat === 'wav')
    return { mimeType: 'audio/wav', format: 'wav' }
  return { mimeType: 'audio/mpeg', format: 'mp3' }
}

/** Lightweight WAV header inspection to populate duration/sampleRate without external ffmpeg. */
export function inspectWavMetadata(bytes: Uint8Array): { durationSeconds?: number, sampleRate?: number } {
  if (bytes.byteLength < 44)
    return {}
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)
  const wave = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!)
  if (riff !== 'RIFF' || wave !== 'WAVE')
    return {}
  let offset = 12
  let sampleRate: number | undefined
  let byteRate: number | undefined
  let dataSize: number | undefined
  while (offset + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!)
    const size = view.getUint32(offset + 4, true)
    if (id === 'fmt ' && size >= 16 && offset + 8 + 16 <= bytes.byteLength) {
      sampleRate = view.getUint32(offset + 12, true)
      byteRate = view.getUint32(offset + 16, true)
    }
    else if (id === 'data') {
      dataSize = size
      break
    }
    offset += 8 + size + (size % 2)
  }
  const durationSeconds = byteRate && byteRate > 0 && dataSize && dataSize > 0
    ? Number((dataSize / byteRate).toFixed(3))
    : undefined
  return {
    ...(sampleRate && sampleRate > 0 ? { sampleRate } : {}),
    ...(durationSeconds && durationSeconds > 0 ? { durationSeconds } : {}),
  }
}

interface ExtractedAudioBlock {
  data: string
  mimeType?: string
}

function extractAudioFromContent(content: unknown): ExtractedAudioBlock | undefined {
  if (!Array.isArray(content))
    return undefined
  for (const item of content) {
    if (!item || typeof item !== 'object')
      continue
    const block = item as Record<string, unknown>
    if (block.type === 'audio' && typeof block.data === 'string' && block.data.trim()) {
      return {
        data: block.data.trim(),
        ...(typeof block.mime_type === 'string' ? { mimeType: block.mime_type } : {}),
      }
    }
  }
  return undefined
}

function extractAudioBlock(payload: Record<string, unknown>): ExtractedAudioBlock | undefined {
  const modelOutput = payload.model_output
  if (modelOutput && typeof modelOutput === 'object') {
    const steps = (modelOutput as Record<string, unknown>).steps
    if (Array.isArray(steps)) {
      for (const step of steps) {
        if (!step || typeof step !== 'object')
          continue
        const found = extractAudioFromContent((step as Record<string, unknown>).content)
        if (found)
          return found
      }
    }
  }
  if (Array.isArray(payload.steps)) {
    for (const step of payload.steps) {
      if (!step || typeof step !== 'object')
        continue
      const found = extractAudioFromContent((step as Record<string, unknown>).content)
      if (found)
        return found
    }
  }
  return extractAudioFromContent(payload.outputs)
}

function normalizeBaseURL(raw?: string): string {
  const candidate = (raw ?? DEFAULT_GEMINI_BASE_URL).trim().replace(/\/+$/u, '')
  let parsed: URL
  try {
    parsed = new URL(candidate)
  }
  catch {
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_CONFIG_INVALID', false, 'Invalid Gemini API base URL')
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
  if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:'))
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_CONFIG_INVALID', false, 'Gemini API base URL must use HTTPS')
  if (parsed.username || parsed.password || parsed.search || parsed.hash)
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_CONFIG_INVALID', false, 'Gemini API base URL must not contain credentials or query')
  return candidate
}

async function writeCandidateFile(input: {
  root: string
  providerId: string
  model: string
  interactionId?: string
  audio: ExtractedAudioBlock
  fallbackFormat: AdvMusicGenerationFormat
}): Promise<AdvMusicCandidate> {
  const { canonicalRoot, directory } = await ensureOutputDirectory(input.root)
  const { mimeType, format } = normalizeMimeAndFormat(input.audio.mimeType, input.fallbackFormat)
  const buffer = Buffer.from(input.audio.data, 'base64')
  if (!buffer.byteLength)
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_EMPTY_AUDIO', true)
  if (buffer.byteLength > MAX_AUDIO_BYTES)
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_MEDIA_LIMIT', true)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  const id = `music_${randomUUID()}`
  const filename = `${id}.${format}`
  const absolutePath = resolve(directory, filename)
  if (!within(canonicalRoot, absolutePath))
    throw new GoogleLyriaProviderError('MUSIC_PROVIDER_PATH_INVALID', false)
  await writeFile(absolutePath, buffer, { mode: 0o600 })
  const relativePath = relative(canonicalRoot, absolutePath).replace(/\\/gu, '/')
  const wavMeta = format === 'wav' ? inspectWavMetadata(buffer) : {}
  return {
    id,
    providerId: input.providerId,
    model: input.model,
    format,
    mimeType,
    path: relativePath,
    sha256,
    bytes: buffer.byteLength,
    ...(wavMeta.durationSeconds ? { durationSeconds: wavMeta.durationSeconds } : {}),
    ...(wavMeta.sampleRate ? { sampleRate: wavMeta.sampleRate } : {}),
    ...(input.interactionId ? { interactionId: input.interactionId } : {}),
  }
}

export function createGoogleLyriaMusicProvider(options: GoogleLyriaProviderOptions = {}): AdvMusicProvider {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const getApiKey = () => (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim()

  async function doctor(_context: AdvMusicContext): Promise<AdvMusicDoctorResult> {
    const checks: AdvMusicDoctorResult['checks'] = []
    const hasFetch = typeof fetchImpl === 'function'
    checks.push({
      id: 'runtime-fetch',
      status: hasFetch ? 'pass' : 'fail',
      message: hasFetch ? 'Native fetch is available.' : 'Node.js fetch is unavailable.',
    })
    let validBase = true
    try {
      normalizeBaseURL(options.baseURL)
      checks.push({ id: 'endpoint', status: 'pass', message: 'Gemini Interactions API v1beta endpoint is valid.' })
    }
    catch {
      validBase = false
      checks.push({ id: 'endpoint', status: 'fail', message: 'Gemini API base URL is invalid.' })
    }
    const hasKey = Boolean(getApiKey())
    checks.push({
      id: 'api-key',
      status: hasKey ? 'pass' : 'fail',
      message: hasKey ? 'GEMINI_API_KEY is configured in the host environment.' : 'Set GEMINI_API_KEY in the trusted Node host environment.',
    })
    return {
      provider: GOOGLE_LYRIA_PROVIDER_ID,
      supported: hasFetch && validBase,
      ready: hasFetch && validBase && hasKey,
      checks,
    }
  }

  function combinedSignal(parent?: AbortSignal): { signal: AbortSignal, cleanup: () => void } {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), timeoutMs)
    const onParentAbort = () => controller.abort(parent?.reason)
    if (parent) {
      if (parent.aborted)
        controller.abort(parent.reason)
      else
        parent.addEventListener('abort', onParentAbort, { once: true })
    }
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer)
        parent?.removeEventListener('abort', onParentAbort)
      },
    }
  }

  async function parseResponsePayload(response: Response): Promise<Record<string, unknown>> {
    let text: string
    try {
      text = await response.text()
    }
    catch {
      throw new GoogleLyriaProviderError('MUSIC_PROVIDER_RESULT_UNCERTAIN', true)
    }
    try {
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error('not object')
      return parsed as Record<string, unknown>
    }
    catch {
      throw new GoogleLyriaProviderError('MUSIC_PROVIDER_INVALID_RESPONSE', true)
    }
  }

  async function generate(request: AdvMusicGenerationRequest): Promise<AdvMusicGenerationDispatchResult> {
    if (request.signal?.aborted)
      throw new GoogleLyriaProviderError('MUSIC_JOB_CANCELLED', false)
    const model = GOOGLE_LYRIA_MODELS.find(item => item.id === request.model)
    if (!model)
      throw new GoogleLyriaProviderError('MUSIC_PROVIDER_MODEL_UNSUPPORTED', false)
    if (!model.formats.includes(request.format))
      throw new GoogleLyriaProviderError('MUSIC_JOB_FORMAT_UNSUPPORTED', false)
    if (!request.brief?.summary?.trim())
      throw new GoogleLyriaProviderError('MUSIC_JOB_BRIEF_REQUIRED', false)
    const apiKey = getApiKey()
    if (!apiKey)
      throw new GoogleLyriaProviderError('MUSIC_PROVIDER_AUTH_MISSING', false)
    const baseURL = normalizeBaseURL(options.baseURL)
    const prompt = buildLyriaPrompt(request.usage, request.brief)
    const useBackground = request.background ?? options.background ?? false
    const body = JSON.stringify({
      model: model.id,
      input: prompt,
      store: false,
      ...(useBackground ? { background: true } : {}),
      generation_config: {
        response_format: request.format,
      },
    })

    const { signal, cleanup } = combinedSignal(request.signal)
    let response: Response
    try {
      response = await fetchImpl(`${baseURL}/v1beta/interactions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
          'x-client-request-id': request.idempotencyKey,
        },
        body,
        signal,
        redirect: 'error',
      })
    }
    catch {
      cleanup()
      throw new GoogleLyriaProviderError('MUSIC_PROVIDER_RESULT_UNCERTAIN', true)
    }

    try {
      if (response.status === 401 || response.status === 403)
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_AUTH_FAILED', false)
      if (response.status === 429)
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_RATE_LIMITED', false)
      if (response.status === 400 || response.status === 404)
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_REQUEST_REJECTED', false)
      if (!response.ok)
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_RESULT_UNCERTAIN', true)

      const payload = await parseResponsePayload(response)
      const interactionId = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : undefined
      const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : undefined
      if (status === 'in_progress' || status === 'queued' || status === 'running') {
        if (!interactionId)
          throw new GoogleLyriaProviderError('MUSIC_PROVIDER_RESULT_UNCERTAIN', true)
        return { status: 'running', remoteJobId: interactionId }
      }
      if (status === 'failed' || status === 'cancelled')
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_GENERATION_FAILED', true)

      const audio = extractAudioBlock(payload)
      if (!audio)
        throw new GoogleLyriaProviderError('MUSIC_PROVIDER_EMPTY_AUDIO', true)
      const candidate = await writeCandidateFile({
        root: request.root,
        providerId: GOOGLE_LYRIA_PROVIDER_ID,
        model: model.id,
        interactionId,
        audio,
        fallbackFormat: request.format,
      })
      return {
        status: 'completed',
        candidate,
        ...(interactionId ? { remoteJobId: interactionId } : {}),
      }
    }
    finally {
      cleanup()
    }
  }

  async function query(remoteJobId: string, context: AdvMusicContext): Promise<AdvMusicProviderQueryResult> {
    if (!remoteJobId.trim())
      return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_REMOTE_ID_MISSING' }
    const apiKey = getApiKey()
    if (!apiKey)
      return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_AUTH_MISSING' }
    const baseURL = normalizeBaseURL(options.baseURL)
    const { signal, cleanup } = combinedSignal(context.signal)
    try {
      const response = await fetchImpl(`${baseURL}/v1beta/interactions/${encodeURIComponent(remoteJobId)}`, {
        method: 'GET',
        headers: {
          'x-goog-api-key': apiKey,
        },
        signal,
        redirect: 'error',
      })
      if (response.status === 404)
        return { status: 'not-started', errorCode: 'MUSIC_PROVIDER_JOB_NOT_FOUND' }
      if (!response.ok)
        return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_QUERY_FAILED' }
      const payload = await parseResponsePayload(response)
      const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : undefined
      if (status === 'in_progress' || status === 'queued' || status === 'running')
        return { status: 'running' }
      if (status === 'cancelled')
        return { status: 'cancelled' }
      if (status === 'failed')
        return { status: 'failed', errorCode: 'MUSIC_PROVIDER_GENERATION_FAILED' }
      const audio = extractAudioBlock(payload)
      if (!audio)
        return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_EMPTY_AUDIO' }
      const modelId = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : 'lyria-4'
      const candidate = await writeCandidateFile({
        root: context.root,
        providerId: GOOGLE_LYRIA_PROVIDER_ID,
        model: modelId,
        interactionId: remoteJobId,
        audio,
        fallbackFormat: 'mp3',
      })
      return { status: 'completed', candidate, remoteJobId }
    }
    catch {
      return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_QUERY_FAILED' }
    }
    finally {
      cleanup()
    }
  }

  async function cancel(remoteJobId: string, context: AdvMusicContext): Promise<{ cancelled: boolean }> {
    const apiKey = getApiKey()
    if (!apiKey || !remoteJobId.trim())
      return { cancelled: false }
    const baseURL = normalizeBaseURL(options.baseURL)
    const { signal, cleanup } = combinedSignal(context.signal)
    try {
      const response = await fetchImpl(`${baseURL}/v1beta/interactions/${encodeURIComponent(remoteJobId)}:cancel`, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
        },
        signal,
        redirect: 'error',
      })
      if (response.status === 404 || response.status === 405)
        return { cancelled: false }
      return { cancelled: response.ok }
    }
    catch {
      return { cancelled: false }
    }
    finally {
      cleanup()
    }
  }

  return {
    id: GOOGLE_LYRIA_PROVIDER_ID,
    label: 'Google Lyria',
    capabilities: {
      backend: 'cloud',
      generation: true,
      query: true,
      cancel: true,
      models: GOOGLE_LYRIA_MODELS,
    },
    doctor,
    generate,
    query,
    cancel,
  }
}
