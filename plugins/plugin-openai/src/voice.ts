import type { AdvVoiceCandidate, AdvVoiceSynthesisProvider, AdvVoiceSynthesisRequest, JsonObject } from '@advjs/types'
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { dirname, isAbsolute, relative, resolve } from 'pathe'
import WebSocket from 'ws'

const providerId = 'openai-tts'
const models: readonly string[] = [
  'gpt-realtime-2.1-mini',
  'gpt-realtime-2.1',
  'gpt-realtime-mini',
  'gpt-realtime',
  'gpt-realtime-1.5',
]
const voices: readonly string[] = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar']
const sampleRate = 24_000
const maxSampleBytes = 20 * 1024 * 1024
const defaultRealtimeTimeoutMs = 60_000

/** Minimal server event envelope consumed from OpenAI Realtime API WebSockets. */
export interface OpenAiRealtimeServerEvent {
  type: string
  delta?: string
  response?: {
    status?: string
    status_details?: unknown
  }
  error?: {
    message?: string
    code?: string
  }
}

/** Minimal WebSocket seam for Node Realtime TTS synthesis and contract tests. */
export interface OpenAiRealtimeSocket {
  send: (event: JsonObject) => void
  close: (code?: number, reason?: string) => void
  onOpen: (handler: () => void) => void
  onMessage: (handler: (event: OpenAiRealtimeServerEvent) => void) => void
  onError: (handler: (error: Error) => void) => void
  onClose: (handler: (code?: number, reason?: string) => void) => void
}

/** Factory for opening a Node Realtime WebSocket transport. */
export type OpenAiRealtimeTransport = (params: {
  model: string
  apiKey: string
  baseURL?: string
  signal?: AbortSignal
}) => OpenAiRealtimeSocket | Promise<OpenAiRealtimeSocket>

function object(value: unknown, allowed: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be a JSON object`)
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      throw new Error(`${label} contains an unsupported field`)
  }
  return value as Record<string, unknown>
}

function nonempty(value: unknown, label: string, maximum?: number): string {
  if (typeof value !== 'string' || !value.trim() || (maximum && Array.from(value).length > maximum))
    throw new Error(`${label} must be nonempty${maximum ? ` and at most ${maximum} characters` : ''}`)
  return value
}

function within(root: string, path: string): boolean {
  const name = relative(root, path)
  return name === '' || (!isAbsolute(name) && name !== '..' && !name.startsWith('../'))
}

async function projectFile(root: string, path: string): Promise<string> {
  const file = await realpath(resolve(root, path))
  if (!within(root, file))
    throw new Error('OpenAI voice input resolves outside the project')
  return file
}

async function outputDirectory(root: string): Promise<string> {
  const target = resolve(root, '.advjs/voice/previews/openai')
  // Check existing ancestors before mkdir can follow a project symlink.
  let ancestor = target
  for (;;) {
    try {
      if (!within(root, await realpath(ancestor)))
        throw new Error('OpenAI voice output resolves outside the project')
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
  if (!within(root, canonical))
    throw new Error('OpenAI voice output resolves outside the project')
  return canonical
}

function validateDelivery(speed: unknown, instructions: unknown) {
  if (speed !== undefined && (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0.25 || speed > 1.5))
    throw new Error('OpenAI Realtime speed must be between 0.25 and 1.5')
  if (instructions !== undefined)
    nonempty(instructions, 'Voice instructions', 4096)
}

async function preset(request: AdvVoiceSynthesisRequest) {
  request.signal?.throwIfAborted()
  if (request.offline)
    throw new Error('OpenAI TTS does not support offline synthesis')
  if (request.seed !== undefined || request.referenceMode !== undefined)
    throw new Error('OpenAI TTS does not support seed or reference-mode options')
  if (request.text !== undefined && !request.character)
    throw new Error('A text override requires one character')
  const root = await realpath(request.root)
  const configPath = await projectFile(root, request.configPath)
  const source = await readFile(configPath, 'utf8')
  let value: unknown
  try {
    value = JSON.parse(source)
  }
  catch {
    throw new Error('OpenAI voice preset must contain valid JSON')
  }
  const config = object(value, ['schemaVersion', 'model', 'instructions', 'speed', 'characters'], 'OpenAI voice preset')
  if (config.schemaVersion !== 1 || typeof config.model !== 'string' || !models.includes(config.model))
    throw new Error('OpenAI voice preset requires schemaVersion 1 and a Realtime model. Speech API support was removed. Set model to gpt-realtime-2.1-mini and review voice and speed.')
  if (!Array.isArray(config.characters) || !config.characters.length)
    throw new Error('OpenAI voice preset requires characters')
  validateDelivery(config.speed, config.instructions)
  const ids = new Set<string>()
  const characters = config.characters.map((value) => {
    const item = object(value, ['id', 'name', 'card', 'text', 'voice', 'speed', 'instructions'], 'OpenAI voice character')
    const id = nonempty(item.id, 'Character ID')
    if (!/^[a-z0-9][\w-]*$/iu.test(id) || ids.has(id))
      throw new Error('OpenAI voice character IDs must be unique safe identifiers')
    ids.add(id)
    const voice = nonempty(item.voice, 'Built-in voice')
    if (!voices.includes(voice))
      throw new Error(`Unsupported OpenAI Realtime voice. Replace fable, onyx, nova or custom voices with one of: ${voices.join(', ')}`)
    validateDelivery(item.speed, item.instructions)
    const speed = (item.speed ?? config.speed ?? 1) as number
    const instructions = item.instructions ?? config.instructions
    return {
      id,
      name: item.name === undefined ? id : nonempty(item.name, 'Character name'),
      text: nonempty(request.character === id ? request.text ?? item.text : item.text, 'Target text', 4096),
      voice,
      speed,
      ...(item.card === undefined ? {} : { card: nonempty(item.card, 'Character card') }),
      ...(instructions === undefined ? {} : { instructions: instructions as string }),
    }
  }).filter(item => !request.character || item.id === request.character)
  if (!characters.length)
    throw new Error('Unknown OpenAI voice character')
  for (const character of characters) {
    if (character.card)
      await projectFile(root, character.card)
  }
  request.signal?.throwIfAborted()
  return { root, configPath, source, model: config.model, characters }
}

/** Wrap the API's 24kHz mono signed 16-bit PCM in a lossless WAV container. */
function wave(pcm: Buffer): Buffer {
  if (!pcm.length || pcm.length % 2 || pcm.length + 44 > maxSampleBytes)
    throw new Error('OpenAI TTS returned empty, incomplete, or oversized PCM audio')
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(pcm.length + 36, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

function buildRealtimeSocketUrl(model: string, baseURL?: string): string {
  const url = new URL(baseURL || 'https://api.openai.com/v1')
  if (url.protocol === 'https:')
    url.protocol = 'wss:'
  else if (url.protocol === 'http:')
    url.protocol = 'ws:'
  else if (url.protocol !== 'wss:' && url.protocol !== 'ws:')
    throw new Error('OpenAI Realtime base URL must use https, http, wss, or ws')
  const basePath = url.pathname.replace(/\/+$/u, '')
  url.pathname = `${basePath}/realtime`
  url.search = ''
  url.searchParams.set('model', model)
  return url.toString()
}

const createDefaultRealtimeTransport: OpenAiRealtimeTransport = ({ model, apiKey, baseURL }) => {
  // A rejected handshake must not be retried with the author's credentials.
  const socket = new WebSocket(buildRealtimeSocketUrl(model, baseURL), {
    headers: { Authorization: `Bearer ${apiKey}` },
    followRedirects: false,
    maxPayload: 2 * maxSampleBytes,
  })
  socket.binaryType = 'arraybuffer'
  let onError: ((error: Error) => void) | undefined
  return {
    send: event => socket.send(JSON.stringify(event)),
    close: (code, reason) => socket.close(code, reason),
    onOpen: handler => socket.once('open', handler),
    onMessage(handler) {
      socket.on('message', (data) => {
        try {
          const raw = data instanceof ArrayBuffer ? Buffer.from(data) : data
          handler(JSON.parse(raw.toString()) as OpenAiRealtimeServerEvent)
        }
        catch {
          onError?.(new Error('Invalid Realtime WebSocket message'))
        }
      })
    },
    onError(handler) {
      onError = handler
      socket.on('error', () => handler(new Error('OpenAI Realtime WebSocket connection error')))
    },
    onClose: handler => socket.once('close', code => handler(code)),
  }
}

function buildRealtimeInstructions(authorInstructions?: string): string {
  const verbatimGuard = 'You are a voice synthesizer. Read the exact input text verbatim in its original language, without adding, omitting, translating, paraphrasing, or replying conversationally.'
  return authorInstructions ? `${verbatimGuard}\n\nDelivery instructions: ${authorInstructions}` : verbatimGuard
}

async function synthesizeRealtimeCharacter(params: {
  transport: OpenAiRealtimeTransport
  model: string
  apiKey: string
  baseURL?: string
  character: {
    text: string
    voice: string
    speed: number
    instructions?: string
  }
  timeoutMs: number
  signal?: AbortSignal
}) {
  params.signal?.throwIfAborted()
  const started = performance.now()
  return new Promise<{ pcm: Buffer, firstAudioMs: number, completedMs: number }>((resolvePcm, rejectPcm) => {
    let firstAudioMs: number | undefined
    let socket: OpenAiRealtimeSocket | undefined
    const transportError = () => new Error('OpenAI Realtime TTS request failed; no automatic retry was attempted. Check credentials, quota, and connectivity before retrying')
    let settled = false
    let sessionUpdateSent = false
    let responseCreateSent = false
    let totalBytes = 0
    const chunks: Buffer[] = []
    let timer: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      params.signal?.removeEventListener('abort', onAbort)
      try {
        socket?.close()
      }
      catch {}
    }

    const fail = (error: unknown) => {
      if (settled)
        return
      settled = true
      cleanup()
      rejectPcm(error instanceof Error ? error : new Error('OpenAI Realtime TTS request failed; no automatic retry was attempted'))
    }

    const succeed = (pcm: Buffer, firstAudioMs: number) => {
      if (settled)
        return
      settled = true
      cleanup()
      resolvePcm({ pcm, firstAudioMs, completedMs: Math.round(performance.now() - started) })
    }

    const resetTimer = () => {
      if (timer !== undefined)
        clearTimeout(timer)
      timer = setTimeout(() => {
        fail(new Error('OpenAI Realtime TTS request timed out; no automatic retry was attempted'))
      }, params.timeoutMs)
    }

    const send = (event: JsonObject) => {
      try {
        socket?.send(event)
      }
      catch {
        fail(transportError())
      }
    }

    const sendSessionUpdate = () => {
      if (settled || sessionUpdateSent)
        return
      sessionUpdateSent = true
      send({
        type: 'session.update',
        session: {
          type: 'realtime',
          output_modalities: ['audio'],
          instructions: buildRealtimeInstructions(params.character.instructions),
          audio: {
            output: {
              format: { type: 'audio/pcm', rate: sampleRate },
              voice: params.character.voice,
              speed: params.character.speed,
            },
          },
        },
      })
    }

    function onAbort() {
      try {
        if (responseCreateSent)
          socket?.send({ type: 'response.cancel' })
      }
      catch {}
      const reason = params.signal?.reason
      fail(reason instanceof Error ? reason : new Error('Cancelled'))
    }

    if (params.signal?.aborted) {
      onAbort()
      return
    }
    params.signal?.addEventListener('abort', onAbort, { once: true })
    resetTimer()

    // Include asynchronous connection setup in cancellation and timeout handling.
    async function connect() {
      const pending = params.transport({
        model: params.model,
        apiKey: params.apiKey,
        baseURL: params.baseURL,
        signal: params.signal,
      })
      socket = 'then' in pending ? await pending : pending
      if (settled) {
        socket.close()
        return
      }
      socket.onError(() => fail(transportError()))
      socket.onClose((code) => {
        const detail = Number.isInteger(code) ? ` (code ${code})` : ''
        fail(new Error(`OpenAI Realtime TTS connection closed before audio completed${detail}; no automatic retry was attempted`))
      })
      socket.onMessage((event) => {
        if (settled)
          return
        if (params.signal?.aborted) {
          onAbort()
          return
        }
        switch (event.type) {
          case 'session.created': {
            sendSessionUpdate()
            break
          }
          case 'session.updated': {
            if (sessionUpdateSent && !responseCreateSent) {
              resetTimer()
              responseCreateSent = true
              send({
                type: 'response.create',
                response: {
                  conversation: 'none',
                  output_modalities: ['audio'],
                  input: [
                    {
                      type: 'message',
                      role: 'user',
                      content: [{ type: 'input_text', text: params.character.text }],
                    },
                  ],
                },
              })
            }
            break
          }
          case 'response.output_audio.delta': {
            const remaining = maxSampleBytes - 44 - totalBytes
            if (!responseCreateSent || typeof event.delta !== 'string' || !event.delta || event.delta.length > Math.ceil(remaining / 3) * 4) {
              fail(new Error('OpenAI Realtime returned unexpected, empty, or oversized PCM audio'))
              return
            }
            const chunk = Buffer.from(event.delta, 'base64')
            if (chunk.length > remaining || chunk.toString('base64') !== event.delta) {
              fail(new Error('OpenAI Realtime returned invalid or oversized PCM audio'))
              return
            }
            resetTimer()
            firstAudioMs ??= Math.round(performance.now() - started)
            totalBytes += chunk.length
            chunks.push(chunk)
            break
          }
          case 'response.done': {
            const status = event.response?.status
            if (!responseCreateSent || status !== 'completed') {
              const detail = status === 'failed' || status === 'cancelled' || status === 'incomplete' ? status : 'unexpected status'
              fail(new Error(`OpenAI Realtime TTS response did not complete (${detail}); no automatic retry was attempted`))
              return
            }
            if (firstAudioMs === undefined) {
              fail(new Error('OpenAI Realtime returned empty PCM audio'))
              return
            }
            succeed(Buffer.concat(chunks), firstAudioMs)
            break
          }
          case 'error': {
            fail(transportError())
            break
          }
        }
      })
      socket.onOpen(sendSessionUpdate)
    }
    void connect().catch(() => fail(transportError()))
  })
}

/** Node-only cloud adapter. Importing and inspecting it never require a key. */
export function createOpenAiTtsProvider(options: {
  realtime?: OpenAiRealtimeTransport
  realtimeTimeoutMs?: number
} = {}): AdvVoiceSynthesisProvider {
  if ('client' in options)
    throw new Error('Speech API client injection was removed. Provide a realtime transport instead.')
  const realtimeTransport = options.realtime
  const realtimeTimeoutMs = options.realtimeTimeoutMs ?? defaultRealtimeTimeoutMs
  return {
    id: providerId,
    capabilities: {
      backend: 'cloud',
      synthesis: true,
      voiceCreation: false,
      offline: false,
      designSources: ['system'],
      models: models.map(id => ({ id, modes: ['built-in'], maxTextCharacters: 4096, formats: ['audio/wav'], streaming: false })),
    },
    async listVoices() {
      return voices.map(id => ({ id, label: id }))
    },
    async buildDesignPreset({ template, characterId, text, definition }) {
      if (
        definition.source !== 'system'
        || !definition.providerVoiceId
        || !voices.includes(definition.providerVoiceId)
        || typeof template.model !== 'string'
        || !models.includes(template.model)
      ) {
        throw new Error('VOICE_DESIGN_SOURCE_UNSUPPORTED')
      }
      validateDelivery(template.speed, template.instructions)
      return { ...template, characters: [{ id: characterId, text, voice: definition.providerVoiceId }] }
    },
    async doctor(context) {
      context.signal?.throwIfAborted()
      const available = Boolean(realtimeTransport || typeof WebSocket === 'function')
      return { provider: providerId, supported: true, ready: false, checks: [
        { id: 'runtime', status: available ? 'pass' : 'fail', message: 'Realtime synthesis requires a Node WebSocket runtime or an injected transport' },
        { id: 'connectivity', status: 'warn', message: 'Offline diagnosis does not check OPENAI_API_KEY, connectivity, account permissions, or quota' },
      ] }
    },
    async inspectPreset(request) {
      const input = await preset(request)
      return { presetSha256: createHash('sha256').update(input.source).digest('hex'), characters: input.characters.map(({ id, name, text, card, voice, speed }) => ({ id, name, text, ...(card ? { card } : {}), generation: { model: input.model, providerVoiceId: voice, source: 'system' as const, mimeType: 'audio/wav', parameters: { speed } } })) }
    },
    async synthesize(request) {
      const input = await preset(request)
      const base = await outputDirectory(input.root)
      const runId = randomUUID()
      const directory = resolve(base, runId)
      await mkdir(directory)
      const candidates: AdvVoiceCandidate[] = []
      const timings: JsonObject[] = []
      try {
        const apiKey = realtimeTransport ? '' : process.env.OPENAI_API_KEY?.trim()
        if (!realtimeTransport && !apiKey)
          throw new Error('OpenAI API key is not configured; set OPENAI_API_KEY before synthesizing')
        const baseURL = realtimeTransport ? undefined : process.env.OPENAI_BASE_URL?.trim()
        for (const character of input.characters) {
          request.signal?.throwIfAborted()
          if (await readFile(input.configPath, 'utf8') !== input.source)
            throw new Error('VOICE_CONFLICT: The OpenAI preset changed during synthesis')
          const { pcm, firstAudioMs, completedMs } = await synthesizeRealtimeCharacter({
            transport: realtimeTransport ?? createDefaultRealtimeTransport,
            model: input.model,
            apiKey: apiKey ?? '',
            baseURL,
            character,
            timeoutMs: realtimeTimeoutMs,
            signal: request.signal,
          })
          request.signal?.throwIfAborted()
          const bytes = wave(pcm)
          timings.push({ characterId: character.id, firstAudioMs, completedMs })
          const file = resolve(directory, `${character.id}.wav`)
          await writeFile(file, bytes, { flag: 'wx' })
          candidates.push({
            id: `${runId}:${character.id}`,
            characterId: character.id,
            text: character.text,
            path: relative(input.root, file),
            sha256: createHash('sha256').update(bytes).digest('hex'),
            bytes: bytes.length,
            mimeType: 'audio/wav',
            durationSeconds: pcm.length / (sampleRate * 2),
            sampleRate,
            provider: providerId,
            model: input.model,
            providerVoiceId: character.voice,
            ...(request.voiceId ? { voiceId: request.voiceId } : {}),
            ...(request.voiceVersion ? { voiceVersion: request.voiceVersion } : {}),
          })
        }
        request.signal?.throwIfAborted()
        if (await readFile(input.configPath, 'utf8') !== input.source)
          throw new Error('VOICE_CONFLICT: The OpenAI preset changed during synthesis')
        const manifest: JsonObject = {
          schemaVersion: 1,
          provider: providerId,
          preset: request.preset,
          model: input.model,
          presetSha256: createHash('sha256').update(input.source).digest('hex'),
          createdAt: new Date().toISOString(),
          inputs: input.characters.map(({ id, text, voice, speed, instructions }) => ({
            characterId: id,
            text,
            providerVoiceId: voice,
            speed,
            ...(instructions ? { instructions } : {}),
          })),
          state: 'candidate',
          timings,
          samples: candidates.map(candidate => ({ ...candidate })),
        }
        const manifestPath = resolve(directory, 'manifest.json')
        await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
        request.signal?.throwIfAborted()
        return { provider: providerId, preset: request.preset, manifestPath: relative(input.root, manifestPath), manifest, candidates }
      }
      catch (error) {
        await rm(directory, { recursive: true, force: true })
        throw error
      }
    },
  }
}
