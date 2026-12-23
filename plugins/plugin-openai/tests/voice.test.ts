// @vitest-environment node
import type { AdvConfig, JsonObject } from '@advjs/types'
import type { OpenAiRealtimeServerEvent, OpenAiRealtimeSocket, OpenAiRealtimeTransport } from '../src/voice'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { resolve } from 'pathe'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketServer } from 'ws'
import { runVoicePreview } from '../../../packages/advjs/node/commands/voice'
import { createOpenAiTtsProvider } from '../src/voice'

let root: string
const roots: string[] = []
const pcm = Buffer.alloc(48_000)
const connect = vi.fn<OpenAiRealtimeTransport>(() => createMockRealtimeSocket((event, emit) => {
  if (event.type === 'session.update')
    emit({ type: 'session.updated' })
  if (event.type === 'response.create') {
    emit({ type: 'response.output_audio.delta', delta: pcm.toString('base64') })
    emit({ type: 'response.done', response: { status: 'completed' } })
  }
}).socket)
const makeProvider = () => createOpenAiTtsProvider({ realtime: connect })
const source = {
  schemaVersion: 1,
  model: 'gpt-realtime-2.1-mini',
  characters: [{ id: 'hero', name: 'Hero', text: '欢迎回来。', voice: 'echo', instructions: 'Speak calmly.' }],
}

async function request() {
  return { root, preset: 'sample', configPath: resolve(root, 'preset.json') }
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubEnv('OPENAI_API_KEY', '')
  root = await realpath(await mkdtemp(resolve(tmpdir(), 'advjs-openai-voice-')))
  roots.push(root)
  await writeFile(resolve(root, 'preset.json'), JSON.stringify(source))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

describe('openAI authoring TTS adapter', () => {
  it('prepares only finite built-in voice designs without invoking synthesis or creating permanent voices', async () => {
    const provider = makeProvider()
    expect(provider.capabilities.designSources).toEqual(['system'])
    const template = { schemaVersion: 1, model: 'gpt-realtime-2.1-mini', speed: 0.9, instructions: 'Private operator direction', characters: [] }
    const preset = await provider.buildDesignPreset!({ template, characterId: 'hero', text: '试听', locale: 'zh-CN', intent: { pace: 'slow' }, definition: { preset: 'approved', source: 'system', providerVoiceId: 'echo' } })
    expect(preset).toMatchObject({ model: template.model, speed: template.speed, instructions: template.instructions, characters: [{ id: 'hero', text: '试听', voice: 'echo' }] })
    await expect(provider.buildDesignPreset!({ template, characterId: 'hero', text: '试听', locale: 'zh-CN', intent: {}, definition: { preset: 'approved', source: 'designed', description: 'A quiet voice' } })).rejects.toThrow('UNSUPPORTED')
    expect(provider.createVoice).toBeUndefined()
    expect(connect).not.toHaveBeenCalled()
  })
  it('imports, diagnoses and lists without credentials, writes, or API requests', async () => {
    const provider = createOpenAiTtsProvider()
    const diagnosis = await provider.doctor!({ root })
    expect(diagnosis.ready).toBe(false)
    expect(diagnosis.checks).toContainEqual(expect.objectContaining({ id: 'runtime', status: 'pass' }))
    const config: Partial<AdvConfig> = { authoring: { voice: { providers: [provider], presets: { sample: 'preset.json' }, defaultPreset: 'sample' } } }
    expect(await runVoicePreview({ root, config, list: true })).toMatchObject({ provider: 'openai-tts', characters: [{ id: 'hero', text: source.characters[0]!.text }] })
    expect(await readdir(root)).toEqual(['preset.json'])
    expect(connect).not.toHaveBeenCalled()
  })

  it('routes through the shared service, writes verifiable WAV candidates and preserves supplier voice identity', async () => {
    const provider = makeProvider()
    const config: Partial<AdvConfig> = { authoring: { voice: { providers: [provider], presets: { sample: 'preset.json' }, defaultPreset: 'sample' } } }
    const result = await runVoicePreview({ root, config, character: 'hero', text: 'New line' })
    if (!('candidates' in result))
      throw new Error('Expected synthesis output')
    const candidate = result.candidates![0]!
    expect(candidate).toMatchObject({ characterId: 'hero', text: 'New line', providerVoiceId: 'echo', sampleRate: 24_000, durationSeconds: 1, mimeType: 'audio/wav' })
    expect(candidate.inputFingerprint).toMatch(/^[a-f0-9]{64}$/u)
    const audio = await readFile(resolve(root, candidate.path))
    expect(audio.subarray(0, 4).toString()).toBe('RIFF')
    expect(audio.subarray(44)).toEqual(pcm)
    expect(candidate.sha256).toBe(createHash('sha256').update(audio).digest('hex'))
    expect(candidate.bytes).toBe(audio.length)
    expect(connect).toHaveBeenCalledWith(expect.objectContaining({ model: source.model, apiKey: '' }))
    const receipt = JSON.parse(await readFile(resolve(root, result.manifestPath), 'utf8'))
    expect(receipt).toMatchObject({ state: 'candidate', samples: [{ providerVoiceId: 'echo' }] })
    expect(receipt.timings).toEqual([{ characterId: 'hero', firstAudioMs: expect.any(Number), completedMs: expect.any(Number) }])
    expect(receipt.timings[0].completedMs).toBeGreaterThanOrEqual(receipt.timings[0].firstAudioMs)
    expect(receipt.inputs).toEqual([{ characterId: 'hero', text: 'New line', providerVoiceId: 'echo', speed: 1, instructions: 'Speak calmly.' }])
    expect(await readdir(root)).not.toContain('assets.json')
    const next = await provider.synthesize(await request())
    expect(next.candidates[0]!.path).not.toBe(candidate.path)
  })

  it('supports cloud text lengths above the local Qwen limit', async () => {
    const inspected = await makeProvider().inspectPreset({ ...await request(), character: 'hero', text: '云'.repeat(1200) })
    expect(inspected).toMatchObject({ presetSha256: expect.stringMatching(/^[a-f0-9]{64}$/u), characters: [{ text: '云'.repeat(1200), generation: { model: source.model, providerVoiceId: 'echo', source: 'system', mimeType: 'audio/wav', parameters: { speed: 1 } } }] })
    expect(JSON.stringify(inspected)).not.toContain('Speak calmly.')
    expect(connect).not.toHaveBeenCalled()
  })

  it.each([
    { seed: 42 },
    { referenceMode: 'icl' },
    { offline: true },
    { character: 'unknown' },
    { text: 'requires a character' },
    { character: 'hero', text: 'x'.repeat(4097) },
  ])('rejects unsupported or invalid request options before any request (case %#)', async (override) => {
    await expect(makeProvider().synthesize({ ...await request(), ...override })).rejects.toThrow()
    expect(connect).not.toHaveBeenCalled()
  })

  it.each([
    { ...source, model: 'unknown' },
    { ...source, speed: 0 },
    { ...source, characters: [{ ...source.characters[0], voice: 'voice_custom' }] },
    { ...source, characters: [{ ...source.characters[0], voice: { id: 'voice_custom' } }] },
    { ...source, characters: [...source.characters, ...source.characters] },
    { ...source, model: 'tts-1' },
    { ...source, apiKey: 'must never enter the preset' },
  ])('validates the entire preset before billing (case %#)', async (invalid) => {
    await writeFile(resolve(root, 'preset.json'), JSON.stringify(invalid))
    await expect(makeProvider().synthesize(await request())).rejects.toThrow()
    expect(connect).not.toHaveBeenCalled()
  })

  it.each(['tts-1', 'tts-1-hd', 'gpt-4o-mini-tts', 'gpt-4o-mini-tts-2025-12-15'])('rejects retired model %s without rewriting the preset', async (model) => {
    const contents = JSON.stringify({ ...source, model })
    const input = await request()
    await writeFile(input.configPath, contents)
    await expect(makeProvider().inspectPreset(input)).rejects.toThrow('gpt-realtime-2.1-mini')
    await expect(makeProvider().synthesize(input)).rejects.toThrow('Speech API support was removed')
    expect(await readFile(input.configPath, 'utf8')).toBe(contents)
    expect(connect).not.toHaveBeenCalled()
  })

  it('does not echo malformed private preset content in errors', async () => {
    await writeFile(resolve(root, 'preset.json'), '{"apiKey": private-credential }')
    await expect(makeProvider().inspectPreset(await request())).rejects.toThrow('must contain valid JSON')
    expect(connect).not.toHaveBeenCalled()
  })

  it('removes a partially generated batch and redacts supplier errors', async () => {
    await writeFile(resolve(root, 'preset.json'), JSON.stringify({ ...source, characters: [...source.characters, { ...source.characters[0], id: 'other' }] }))
    connect.mockImplementationOnce(connect.getMockImplementation()!)
    connect.mockRejectedValueOnce(new Error('Authorization: Bearer private-key; signed-url; private-text'))
    await expect(makeProvider().synthesize(await request())).rejects.toThrow('no automatic retry')
    expect(connect).toHaveBeenCalledTimes(2)
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
  })

  it('rejects input and output symlinks that escape the project before billing', async () => {
    const outside = await realpath(await mkdtemp(resolve(tmpdir(), 'advjs-openai-outside-')))
    roots.push(outside)
    await writeFile(resolve(outside, 'outside.json'), JSON.stringify(source))
    await symlink(resolve(outside, 'outside.json'), resolve(root, 'outside.json'))
    await expect(makeProvider().inspectPreset({ ...await request(), configPath: resolve(root, 'outside.json') })).rejects.toThrow('outside the project')
    await symlink(outside, resolve(root, '.advjs'))
    await expect(makeProvider().synthesize(await request())).rejects.toThrow('outside the project')
    expect(await readdir(outside)).toEqual(['outside.json'])
    expect(connect).not.toHaveBeenCalled()
  })
})

function createMockRealtimeSocket(
  onClientEvent?: (
    event: JsonObject,
    emit: (serverEvent: OpenAiRealtimeServerEvent) => void,
    controls: {
      triggerError: (error: Error) => void
      triggerClose: (code?: number, reason?: string) => void
    },
  ) => void,
): {
  socket: OpenAiRealtimeSocket
  sent: JsonObject[]
  closed: { count: number }
  emit: (event: OpenAiRealtimeServerEvent) => void
  triggerError: (error: Error) => void
  triggerClose: (code?: number, reason?: string) => void
} {
  const sent: JsonObject[] = []
  const closed = { count: 0 }
  let openHandler: (() => void) | undefined
  let messageHandler: ((event: OpenAiRealtimeServerEvent) => void) | undefined
  let errorHandler: ((error: Error) => void) | undefined
  let closeHandler: ((code?: number, reason?: string) => void) | undefined

  const emit = (serverEvent: OpenAiRealtimeServerEvent) => {
    messageHandler?.(serverEvent)
  }
  const triggerError = (error: Error) => {
    errorHandler?.(error)
  }
  const triggerClose = (code?: number, reason?: string) => {
    closeHandler?.(code, reason)
  }

  const socket: OpenAiRealtimeSocket = {
    send(event) {
      sent.push(event)
      onClientEvent?.(event, emit, { triggerError, triggerClose })
    },
    close() {
      closed.count += 1
    },
    onOpen(handler) {
      openHandler = handler
      queueMicrotask(() => {
        openHandler?.()
      })
    },
    onMessage(handler) {
      messageHandler = handler
    },
    onError(handler) {
      errorHandler = handler
    },
    onClose(handler) {
      closeHandler = handler
    },
  }

  return { socket, sent, closed, emit, triggerError, triggerClose }
}

describe('openAI Realtime API authoring TTS', () => {
  const realtimeSource = {
    schemaVersion: 1,
    model: 'gpt-realtime-2.1-mini',
    characters: [{ id: 'hero', name: 'Hero', text: '欢迎回来。', voice: 'marin', instructions: 'Speak calmly.', speed: 1.1 }],
  }

  beforeEach(async () => {
    await writeFile(resolve(root, 'preset.json'), JSON.stringify(realtimeSource))
  })

  it('keeps doctor and --list completely offline without exposing keys or connecting', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-secret-must-not-appear')
    const transport = vi.fn<OpenAiRealtimeTransport>()
    const provider = createOpenAiTtsProvider({ realtime: transport })
    const diagnosis = await provider.doctor!({ root })
    expect(diagnosis.ready).toBe(false)
    expect(diagnosis.checks).toContainEqual(expect.objectContaining({ id: 'runtime', status: 'pass' }))
    expect(provider.capabilities.models.every(model => model.id.startsWith('gpt-realtime'))).toBe(true)
    expect((await provider.listVoices!()).map(voice => voice.id)).toEqual(['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'])
    expect(JSON.stringify(diagnosis)).not.toContain('sk-secret-must-not-appear')

    const config: Partial<AdvConfig> = { authoring: { voice: { providers: [provider], presets: { sample: 'preset.json' }, defaultPreset: 'sample' } } }
    const listed = await runVoicePreview({ root, config, list: true })
    expect(listed).toMatchObject({ provider: 'openai-tts', characters: [{ id: 'hero', text: '欢迎回来。' }] })
    expect(transport).not.toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()
  })

  it('rejects removed SDK injection instead of falling back to environment credentials', () => {
    // @ts-expect-error JavaScript callers can still pass legacy options.
    expect(() => createOpenAiTtsProvider({ client: {} })).toThrow('realtime transport')
  })

  it('cancels pending connections without waiting for a socket', async () => {
    const controller = new AbortController()
    const provider = createOpenAiTtsProvider({
      realtime() {
        controller.abort(new Error('Cancelled while connecting'))
        return new Promise<OpenAiRealtimeSocket>(() => {})
      },
    })
    await expect(provider.synthesize({ ...await request(), signal: controller.signal })).rejects.toThrow('Cancelled while connecting')
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
  })

  it('checks delivery options even for voice design templates', async () => {
    await expect(makeProvider().buildDesignPreset!({
      template: { ...source, speed: 2 },
      characterId: 'hero',
      text: '试听',
      locale: 'zh-CN',
      intent: {},
      definition: { preset: 'approved', source: 'system', providerVoiceId: 'echo' },
    })).rejects.toThrow('0.25 and 1.5')
    expect(connect).not.toHaveBeenCalled()
  })

  it('authenticates the Node WebSocket handshake against a loopback server only', async () => {
    const server = createServer()
    const upgrades: string[][] = []
    server.on('upgrade', (req, socket) => {
      upgrades.push([req.url!, req.headers.authorization!])
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string')
        throw new Error('Missing loopback address')
      vi.stubEnv('OPENAI_BASE_URL', `http://127.0.0.1:${address.port}/v1/`)
      vi.stubEnv('OPENAI_API_KEY', 'test-local-only')
      await expect(createOpenAiTtsProvider().synthesize(await request())).rejects.toThrow('no automatic retry')
      expect(upgrades).toEqual([['/v1/realtime?model=gpt-realtime-2.1-mini', 'Bearer test-local-only']])
    }
    finally {
      server.close()
    }
  })

  it('runs the default WebSocket transport and CLI against a local Realtime server', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await new Promise<void>(resolve => server.once('listening', resolve))
    const sent: string[] = []
    server.on('connection', (socket) => {
      socket.send(JSON.stringify({ type: 'session.created' }))
      socket.on('message', (data) => {
        const event = JSON.parse(data.toString())
        sent.push(event.type)
        if (event.type === 'session.update')
          socket.send(JSON.stringify({ type: 'session.updated' }))
        if (event.type === 'response.create') {
          socket.send(Buffer.from(JSON.stringify({ type: 'response.output_audio.delta', delta: pcm.toString('base64') })))
          socket.send(JSON.stringify({ type: 'response.done', response: { status: 'completed' } }))
        }
      })
    })
    try {
      const address = server.address()
      if (!address || typeof address === 'string')
        throw new Error('Missing loopback address')
      vi.stubEnv('OPENAI_BASE_URL', `http://127.0.0.1:${address.port}/v1`)
      vi.stubEnv('OPENAI_API_KEY', 'test-local-only')
      const config = { authoring: { voice: { providers: [createOpenAiTtsProvider()], presets: { sample: 'preset.json' }, defaultPreset: 'sample' } } }
      const result = await runVoicePreview({ root, config, character: 'hero' })
      expect(sent).toEqual(['session.update', 'response.create'])
      expect(result).toMatchObject({ candidates: [{ sampleRate: 24000, bytes: 48044, durationSeconds: 1 }] })
    }
    finally {
      for (const socket of server.clients)
        socket.terminate()
      server.close()
    }
  })

  it('times out while connecting and closes a late socket without sending', async () => {
    const pending = Promise.withResolvers<OpenAiRealtimeSocket>()
    const mock = createMockRealtimeSocket()
    const provider = createOpenAiTtsProvider({ realtime: () => pending.promise, realtimeTimeoutMs: 30 })
    await expect(provider.synthesize(await request())).rejects.toThrow('timed out')
    pending.resolve(mock.socket)
    await pending.promise
    expect(mock.closed.count).toBe(1)
    expect(mock.sent).toEqual([])
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
  })

  it('rejects corrupt base64 even when the decoded prefix would contain valid PCM', async () => {
    const mock = createMockRealtimeSocket((event, emit) => {
      if (event.type === 'session.update') {
        emit({ type: 'session.updated' })
      }
      else {
        emit({ type: 'response.output_audio.delta', delta: 'AAA=!' })
        emit({ type: 'response.done', response: { status: 'completed' } })
      }
    })
    await expect(createOpenAiTtsProvider({ realtime: () => mock.socket }).synthesize(await request())).rejects.toThrow('PCM audio')
    expect(mock.closed.count).toBe(1)
  })

  it('rejects Speech-API-only voices and out-of-range Realtime speeds with migration messages before connecting', async () => {
    const transport = vi.fn<OpenAiRealtimeTransport>()
    const provider = createOpenAiTtsProvider({ realtime: transport })

    for (const legacyVoice of ['fable', 'onyx', 'nova']) {
      await writeFile(resolve(root, 'preset.json'), JSON.stringify({
        ...realtimeSource,
        characters: [{ ...realtimeSource.characters[0], voice: legacyVoice }],
      }))
      await expect(provider.synthesize(await request())).rejects.toThrow('Unsupported OpenAI Realtime voice')
      await expect(provider.buildDesignPreset!({
        template: { schemaVersion: 1, model: 'gpt-realtime-2.1-mini', characters: [] },
        characterId: 'hero',
        text: '试听',
        locale: 'zh-CN',
        intent: {},
        definition: { preset: 'approved', source: 'system', providerVoiceId: legacyVoice },
      })).rejects.toThrow('VOICE_DESIGN_SOURCE_UNSUPPORTED')
    }

    await writeFile(resolve(root, 'preset.json'), JSON.stringify({
      ...realtimeSource,
      characters: [{ ...realtimeSource.characters[0], speed: 2 }],
    }))
    await expect(provider.synthesize(await request())).rejects.toThrow('0.25 and 1.5')
    expect(transport).not.toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()
  })

  it('synthesizes 24kHz mono WAV via CLI voice preview from response.output_audio.delta chunks', async () => {
    const chunkA = Buffer.alloc(24_000, 1)
    const chunkB = Buffer.alloc(24_000, 2)
    let capturedSent: JsonObject[] = []
    let capturedClosed = { count: 0 }

    const transport = vi.fn<OpenAiRealtimeTransport>(() => {
      const mock = createMockRealtimeSocket((event, emit) => {
        if (event.type === 'session.update') {
          emit({ type: 'session.updated' })
        }
        else if (event.type === 'response.create') {
          emit({ type: 'response.output_audio.delta', delta: chunkA.toString('base64') })
          emit({ type: 'response.output_audio.delta', delta: chunkB.toString('base64') })
          emit({ type: 'response.done', response: { status: 'completed' } })
        }
      })
      capturedSent = mock.sent
      capturedClosed = mock.closed
      return mock.socket
    })

    const provider = createOpenAiTtsProvider({ realtime: transport })
    const config: Partial<AdvConfig> = { authoring: { voice: { providers: [provider], presets: { sample: 'preset.json' }, defaultPreset: 'sample' } } }
    const result = await runVoicePreview({ root, config, character: 'hero', text: '新台词。' })
    if (!('candidates' in result))
      throw new Error('Expected synthesis output')

    expect(connect).not.toHaveBeenCalled()
    expect(transport).toHaveBeenCalledTimes(1)
    expect(capturedSent[0]).toMatchObject({
      type: 'session.update',
      session: {
        type: 'realtime',
        output_modalities: ['audio'],
        instructions: expect.stringMatching(/verbatim[\s\S]*Speak calmly/u),
        audio: {
          output: {
            format: { type: 'audio/pcm', rate: 24_000 },
            voice: 'marin',
            speed: 1.1,
          },
        },
      },
    })
    expect(capturedSent[1]).toMatchObject({
      type: 'response.create',
      response: {
        conversation: 'none',
        output_modalities: ['audio'],
        input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: '新台词。' }] }],
      },
    })
    expect(capturedClosed.count).toBeGreaterThanOrEqual(1)

    const candidate = result.candidates![0]!
    expect(candidate).toMatchObject({
      characterId: 'hero',
      text: '新台词。',
      provider: 'openai-tts',
      model: 'gpt-realtime-2.1-mini',
      providerVoiceId: 'marin',
      sampleRate: 24_000,
      durationSeconds: 1,
      mimeType: 'audio/wav',
    })
    const audio = await readFile(resolve(root, candidate.path))
    expect(audio.subarray(0, 4).toString()).toBe('RIFF')
    expect(audio.subarray(44)).toEqual(Buffer.concat([chunkA, chunkB]))
    expect(candidate.sha256).toBe(createHash('sha256').update(audio).digest('hex'))
    expect(await readdir(root)).not.toContain('assets.json')
  })

  it('cleans up partial files and does not retry on server error or failed/incomplete response.done', async () => {
    for (const serverFailure of [
      { type: 'error', error: { message: 'Authorization: Bearer secret-key; private-text' } },
      { type: 'response.done', response: { status: 'cancelled' } },
      { type: 'response.done', response: { status: 'failed' } },
      { type: 'response.done', response: { status: 'incomplete' } },
    ] satisfies OpenAiRealtimeServerEvent[]) {
      const transport = vi.fn<OpenAiRealtimeTransport>(() => {
        const mock = createMockRealtimeSocket((event, emit) => {
          if (event.type === 'session.update')
            emit({ type: 'session.updated' })
          else if (event.type === 'response.create')
            emit(serverFailure)
        })
        return mock.socket
      })
      const provider = createOpenAiTtsProvider({ realtime: transport })
      await expect(provider.synthesize(await request())).rejects.toThrow('no automatic retry')
      expect(transport).toHaveBeenCalledTimes(1)
      expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
    }
  })

  it('cleans up on unexpected disconnect, timeout, and cancellation without retrying', async () => {
    const disconnectTransport = vi.fn<OpenAiRealtimeTransport>(() => {
      const mock = createMockRealtimeSocket((event, emit, controls) => {
        if (event.type === 'session.update') {
          emit({ type: 'session.updated' })
        }
        else if (event.type === 'response.create') {
          emit({ type: 'response.output_audio.delta', delta: Buffer.alloc(1024).toString('base64') })
          controls.triggerClose(1006, 'abrupt disconnect')
        }
      })
      return mock.socket
    })
    await expect(createOpenAiTtsProvider({ realtime: disconnectTransport }).synthesize(await request())).rejects.toThrow('closed before audio completed')
    expect(disconnectTransport).toHaveBeenCalledTimes(1)
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])

    const timeoutTransport = vi.fn<OpenAiRealtimeTransport>(() => createMockRealtimeSocket().socket)
    await expect(createOpenAiTtsProvider({ realtime: timeoutTransport, realtimeTimeoutMs: 40 }).synthesize(await request())).rejects.toThrow('timed out')
    expect(timeoutTransport).toHaveBeenCalledTimes(1)
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])

    const controller = new AbortController()
    let cancelSent = false
    const abortTransport = vi.fn<OpenAiRealtimeTransport>(() => {
      const mock = createMockRealtimeSocket((event, emit) => {
        if (event.type === 'session.update') {
          emit({ type: 'session.updated' })
        }
        else if (event.type === 'response.create') {
          emit({ type: 'response.output_audio.delta', delta: Buffer.alloc(1024).toString('base64') })
          controller.abort(new Error('Cancelled'))
        }
        else if (event.type === 'response.cancel') {
          cancelSent = true
        }
      })
      return mock.socket
    })
    await expect(createOpenAiTtsProvider({ realtime: abortTransport }).synthesize({ ...await request(), signal: controller.signal })).rejects.toThrow('Cancelled')
    expect(cancelSent).toBe(true)
    expect(abortTransport).toHaveBeenCalledTimes(1)
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
  })

  it('rejects empty, odd-byte, or oversized streaming PCM and preset conflicts', async () => {
    for (const chunk of [Buffer.alloc(0), Buffer.alloc(3), Buffer.alloc(20 * 1024 * 1024)]) {
      const transport = vi.fn<OpenAiRealtimeTransport>(() => {
        const mock = createMockRealtimeSocket((event, emit) => {
          if (event.type === 'session.update') {
            emit({ type: 'session.updated' })
          }
          else if (event.type === 'response.create') {
            if (chunk.length > 0)
              emit({ type: 'response.output_audio.delta', delta: chunk.toString('base64') })
            emit({ type: 'response.done', response: { status: 'completed' } })
          }
        })
        return mock.socket
      })
      await expect(createOpenAiTtsProvider({ realtime: transport }).synthesize(await request())).rejects.toThrow('PCM audio')
      expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
    }

    const conflictTransport = vi.fn<OpenAiRealtimeTransport>(() => {
      const mock = createMockRealtimeSocket((event, emit) => {
        if (event.type === 'session.update') {
          emit({ type: 'session.updated' })
        }
        else if (event.type === 'response.create') {
          void writeFile(resolve(root, 'preset.json'), '{}').then(() => {
            emit({ type: 'response.output_audio.delta', delta: Buffer.alloc(1024).toString('base64') })
            emit({ type: 'response.done', response: { status: 'completed' } })
          })
        }
      })
      return mock.socket
    })
    await expect(createOpenAiTtsProvider({ realtime: conflictTransport }).synthesize(await request())).rejects.toThrow('VOICE_CONFLICT')
    expect(await readdir(resolve(root, '.advjs/voice/previews/openai'))).toEqual([])
  })
})
