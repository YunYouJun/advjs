import type { AdvVoiceCandidate, AdvVoiceSynthesisProvider, AdvVoiceSynthesisRequest, JsonObject } from '@advjs/types'
import type { SpeechCreateParams } from 'openai/resources/audio/speech'
import { Buffer } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import process from 'node:process'
import OpenAI from 'openai'
import { dirname, isAbsolute, relative, resolve } from 'pathe'

const providerId = 'openai-tts'
const realtimeModels = [
  'gpt-realtime-2.1-mini',
  'gpt-realtime-2.1',
  'gpt-realtime-mini',
  'gpt-realtime',
  'gpt-realtime-1.5',
] as const
const legacySpeechModels = [
  'gpt-4o-mini-tts',
  'gpt-4o-mini-tts-2025-12-15',
  'tts-1',
  'tts-1-hd',
] as const
const models: readonly string[] = [...realtimeModels, ...legacySpeechModels]
const realtimeVoices = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'] as const
const legacyOnlyVoices = ['fable', 'onyx', 'nova'] as const
const voices: readonly string[] = [...realtimeVoices, ...legacyOnlyVoices]
const sampleRate = 24_000
const maxSampleBytes = 20 * 1024 * 1024
const defaultRealtimeTimeoutMs = 60_000

function isRealtimeModel(model: string): boolean {
  return (realtimeModels as readonly string[]).includes(model)
}

function isLegacyOnlyVoice(voice: string): boolean {
  return (legacyOnlyVoices as readonly string[]).includes(voice)
}

/** Injection seam for contract tests and trusted server-owned SDK clients. */
export interface OpenAiTtsClient {
  audio: { speech: { create: (body: SpeechCreateParams, options: { signal?: AbortSignal, maxRetries: number }) => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> }> } }
}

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
    throw new Error('OpenAI voice preset requires schemaVersion 1 and a supported model')
  if (!Array.isArray(config.characters) || !config.characters.length)
    throw new Error('OpenAI voice preset requires characters')
  const realtime = isRealtimeModel(config.model)
  const ids = new Set<string>()
  const characters = config.characters.map((value) => {
    const item = object(value, ['id', 'name', 'card', 'text', 'voice', 'speed', 'instructions'], 'OpenAI voice character')
    const id = nonempty(item.id, 'Character ID')
    if (!/^[a-z0-9][\w-]*$/iu.test(id) || ids.has(id))
      throw new Error('OpenAI voice character IDs must be unique safe identifiers')
    ids.add(id)
    const voice = nonempty(item.voice, 'Built-in voice')
    if (!voices.includes(voice))
      throw new Error('OpenAI TTS requires a supported built-in voice; custom voices are not enabled')
    if (realtime && isLegacyOnlyVoice(voice))
      throw new Error(`OpenAI Realtime model "${config.model}" does not support Speech API voice "${voice}" (deprecated 2027-01-06). Supported Realtime voices: ${realtimeVoices.join(', ')}`)
    const speed = item.speed ?? config.speed ?? 1
    if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < 0.25 || speed > 4)
      throw new Error('OpenAI TTS speed must be between 0.25 and 4')
    if (realtime && speed > 1.5)
      throw new Error(`OpenAI Realtime model "${config.model}" supports speed between 0.25 and 1.5 (Speech API supported 0.25–4). Adjust speed to <= 1.5 or guide pacing via instructions`)
    const instructions = item.instructions ?? config.instructions
    if (instructions !== undefined) {
      nonempty(instructions, 'Voice instructions', 4096)
      if (!realtime && (config.model === 'tts-1' || config.model === 'tts-1-hd'))
        throw new Error('Voice instructions are unsupported by tts-1 and tts-1-hd')
    }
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

type NodeWebSocketConstructor = new (
  url: string,
  options: { headers: Record<string, string> },
) => WebSocket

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
  const WebSocketCtor = (globalThis as unknown as { WebSocket?: NodeWebSocketConstructor }).WebSocket
  if (typeof WebSocketCtor !== 'function')
    throw new Error('Node WebSocket runtime is unavailable for OpenAI Realtime TTS')
  const socket = new WebSocketCtor(buildRealtimeSocketUrl(model, baseURL), {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  return {
    send(event) {
      socket.send(JSON.stringify(event))
    },
    close(code, reason) {
      if (socket.readyState === socket.CLOSED || socket.readyState === socket.CLOSING)
        return
      if (code !== undefined)
        socket.close(code, reason)
      else
        socket.close()
    },
    onOpen(handler) {
      socket.addEventListener('open', () => handler())
    },
    onMessage(handler) {
      socket.addEventListener('message', (message) => {
        try {
          const raw = typeof message.data === 'string'
            ? message.data
            : Buffer.isBuffer(message.data)
              ? message.data.toString('utf8')
              : String(message.data)
          handler(JSON.parse(raw) as OpenAiRealtimeServerEvent)
        }
        catch {
          socket.close()
        }
      })
    },
    onError(handler) {
      socket.addEventListener('error', () => {
        handler(new Error('OpenAI Realtime WebSocket connection error'))
      })
    },
    onClose(handler) {
      socket.addEventListener('close', (event) => {
        handler(event.code, event.reason)
      })
    },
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
}): Promise<Buffer> {
  params.signal?.throwIfAborted()
  const socket = await params.transport({
    model: params.model,
    apiKey: params.apiKey,
    baseURL: params.baseURL,
    signal: params.signal,
  })
  return new Promise<Buffer>((resolvePcm, rejectPcm) => {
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
        socket.close()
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

    const succeed = (pcm: Buffer) => {
      if (settled)
        return
      settled = true
      cleanup()
      resolvePcm(pcm)
    }

    const resetTimer = () => {
      if (timer !== undefined)
        clearTimeout(timer)
      timer = setTimeout(() => {
        fail(new Error('OpenAI Realtime TTS request timed out; no automatic retry was attempted'))
      }, params.timeoutMs)
    }

    const sendSessionUpdate = () => {
      if (settled || sessionUpdateSent)
        return
      sessionUpdateSent = true
      socket.send({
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
        socket.send({ type: 'response.cancel' })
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

    socket.onOpen(() => {
      if (settled)
        return
      resetTimer()
      sendSessionUpdate()
    })

    socket.onError(() => {
      if (params.signal?.aborted) {
        onAbort()
        return
      }
      fail(new Error('OpenAI Realtime TTS request failed; no automatic retry was attempted. Check credentials, quota, and connectivity before retrying'))
    })

    socket.onClose(() => {
      if (params.signal?.aborted) {
        onAbort()
        return
      }
      fail(new Error('OpenAI Realtime TTS connection closed before audio completed; no automatic retry was attempted'))
    })

    socket.onMessage((event) => {
      if (settled)
        return
      if (params.signal?.aborted) {
        onAbort()
        return
      }
      resetTimer()
      switch (event.type) {
        case 'session.created': {
          sendSessionUpdate()
          break
        }
        case 'session.updated': {
          if (!responseCreateSent) {
            responseCreateSent = true
            socket.send({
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
          if (typeof event.delta !== 'string' || !event.delta)
            break
          const chunk = Buffer.from(event.delta, 'base64')
          totalBytes += chunk.length
          if (totalBytes + 44 > maxSampleBytes) {
            fail(new Error('OpenAI TTS returned empty, incomplete, or oversized PCM audio'))
            return
          }
          chunks.push(chunk)
          break
        }
        case 'response.done': {
          if (event.response?.status !== 'completed') {
            fail(new Error('OpenAI Realtime TTS response did not complete; no automatic retry was attempted'))
            return
          }
          succeed(Buffer.concat(chunks))
          break
        }
        case 'error': {
          fail(new Error('OpenAI Realtime TTS request failed; no automatic retry was attempted. Check credentials, quota, and connectivity before retrying'))
          break
        }
      }
    })
  })
}

/** Node-only cloud adapter. Importing and inspecting it never require a key. */
export function createOpenAiTtsProvider(options: {
  client?: OpenAiTtsClient
  realtime?: OpenAiRealtimeTransport
  realtimeTimeoutMs?: number
} = {}): AdvVoiceSynthesisProvider {
  let client = options.client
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
      return voices.map(id => ({
        id,
        label: isLegacyOnlyVoice(id) ? `${id} (legacy Speech API only; deprecated 2027-01-06)` : id,
      }))
    },
    async buildDesignPreset({ template, characterId, text, definition }) {
      if (
        definition.source !== 'system'
        || !definition.providerVoiceId
        || !voices.includes(definition.providerVoiceId)
        || typeof template.model !== 'string'
        || !models.includes(template.model)
        || (isRealtimeModel(template.model) && isLegacyOnlyVoice(definition.providerVoiceId))
      ) {
        throw new Error('VOICE_DESIGN_SOURCE_UNSUPPORTED')
      }
      return { ...template, characters: [{ id: characterId, text, voice: definition.providerVoiceId }] }
    },
    async doctor(context) {
      context.signal?.throwIfAborted()
      const configured = Boolean(client || realtimeTransport || process.env.OPENAI_API_KEY)
      return { provider: providerId, supported: true, ready: false, checks: [
        { id: 'credentials', status: configured ? 'pass' : 'fail', message: configured ? 'A server-owned client or OPENAI_API_KEY is configured' : 'Set OPENAI_API_KEY in the local process or trusted server' },
        { id: 'connectivity', status: 'warn', message: 'Read-only diagnosis does not verify network access, account permissions, or quota' },
        { id: 'deprecation', status: 'warn', message: 'Legacy Speech API models (gpt-4o-mini-tts, gpt-4o-mini-tts-2025-12-15, tts-1, tts-1-hd) are deprecated on 2027-01-06; migrate presets to gpt-realtime-2.1-mini after voice verification' },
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
      const realtime = isRealtimeModel(input.model)
      try {
        let realtimeApiKey = ''
        let realtimeBaseUrl: string | undefined
        if (realtime) {
          if (!realtimeTransport) {
            realtimeApiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
            if (!realtimeApiKey)
              throw new Error('OpenAI API key is not configured; set OPENAI_API_KEY before synthesizing')
            realtimeBaseUrl = process.env.OPENAI_BASE_URL?.trim() || undefined
          }
        }
        else {
          client ??= new OpenAI({ maxRetries: 0 })
        }
        for (const character of input.characters) {
          request.signal?.throwIfAborted()
          if (await readFile(input.configPath, 'utf8') !== input.source)
            throw new Error('VOICE_CONFLICT: The OpenAI preset changed during synthesis')
          let pcm: Buffer
          if (realtime) {
            pcm = await synthesizeRealtimeCharacter({
              transport: realtimeTransport ?? createDefaultRealtimeTransport,
              model: input.model,
              apiKey: realtimeApiKey,
              baseURL: realtimeBaseUrl,
              character,
              timeoutMs: realtimeTimeoutMs,
              signal: request.signal,
            })
          }
          else {
            try {
              const response = await client!.audio.speech.create({
                model: input.model,
                voice: character.voice,
                input: character.text,
                speed: character.speed,
                response_format: 'pcm',
                ...(character.instructions ? { instructions: character.instructions } : {}),
              }, { signal: request.signal, maxRetries: 0 })
              pcm = Buffer.from(await response.arrayBuffer())
            }
            catch {
              request.signal?.throwIfAborted()
              throw new Error('OpenAI TTS request failed; no automatic retry was attempted. Check credentials, quota, and connectivity before retrying')
            }
          }
          request.signal?.throwIfAborted()
          const bytes = wave(pcm)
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
