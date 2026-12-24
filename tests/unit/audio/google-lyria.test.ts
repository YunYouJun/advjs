import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'pathe'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLyriaPrompt, createGoogleLyriaMusicProvider, GoogleLyriaProviderError, inspectWavMetadata } from '../../../plugins/plugin-google-lyria/src'

function makeTestWav(durationSeconds = 0.5, sampleRate = 24000): Buffer {
  const numSamples = Math.floor(durationSeconds * sampleRate)
  const dataSize = numSamples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  return buffer
}

const dirs: string[] = []
async function tempDir() {
  const dir = await mkdtemp(resolve(tmpdir(), 'advjs-lyria-test-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('@advjs/plugin-google-lyria', () => {
  it('builds deterministic prompts and parses WAV headers', () => {
    const prompt = buildLyriaPrompt('background', {
      summary: 'Warm sunset harbor',
      style: 'acoustic folk',
      mood: 'gentle',
      tempoBpm: 92,
      durationSeconds: 90,
      instrumental: true,
      loopIntent: true,
      notes: 'Soft nylon guitar lead.',
    })
    expect(prompt).toContain('Game music role: background.')
    expect(prompt).toContain('Style: acoustic folk.')
    expect(prompt).toContain('Tempo: 92 BPM.')
    expect(prompt).toContain('Instrumental only, no vocals.')
    expect(prompt).toContain('Structure for clean seamless looping.')

    const wav = makeTestWav(0.5, 24000)
    expect(inspectWavMetadata(wav)).toEqual({ sampleRate: 24000, durationSeconds: 0.5 })
  })

  it('reports doctor readiness without exposing the API key', async () => {
    const root = await tempDir()
    const missing = createGoogleLyriaMusicProvider({ apiKey: '' })
    const docMissing = await missing.doctor!({ root })
    expect(docMissing.supported).toBe(true)
    expect(docMissing.ready).toBe(false)

    const ready = createGoogleLyriaMusicProvider({ apiKey: 'AIza-secret-do-not-leak' })
    const docReady = await ready.doctor!({ root })
    expect(docReady.ready).toBe(true)
    expect(JSON.stringify(docReady)).not.toContain('AIza-secret-do-not-leak')
  })

  it('dispatches v1beta/interactions, handles steps & outputs schemas, and verifies SHA-256', async () => {
    const root = await tempDir()
    const wav = makeTestWav(0.25, 24000)
    const sha = createHash('sha256').update(wav).digest('hex')
    let capturedUrl = ''
    let capturedKey = ''
    let capturedBody: Record<string, unknown> = {}

    const provider = createGoogleLyriaMusicProvider({
      apiKey: 'secret-test-key',
      fetch: async (input, init) => {
        capturedUrl = String(input)
        capturedKey = new Headers(init?.headers).get('x-goog-api-key') ?? ''
        capturedBody = JSON.parse(String(init?.body))
        return new Response(JSON.stringify({
          id: 'int_wav_01',
          model_output: {
            steps: [{
              content: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }],
            }],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    })

    const result = await provider.generate({
      root,
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      idempotencyKey: 'a'.repeat(64),
      brief: { summary: 'Harbor twilight theme', instrumental: true },
    })

    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
    expect(capturedKey).toBe('secret-test-key')
    expect(capturedBody.store).toBe(false)
    expect(capturedBody.generation_config).toEqual({ response_format: 'wav' })
    expect(result.status).toBe('completed')
    if (result.status !== 'completed')
      return
    expect(result.candidate.sha256).toBe(sha)
    expect(result.candidate.bytes).toBe(wav.byteLength)
    expect(result.candidate.sampleRate).toBe(24000)
    expect(result.candidate.durationSeconds).toBe(0.25)
    expect(result.candidate.interactionId).toBe('int_wav_01')
    expect(await readFile(resolve(root, result.candidate.path))).toEqual(wav)
  })

  it('supports background mode and query() polling with outputs schema', async () => {
    const root = await tempDir()
    const mp3 = Buffer.from('ID3fake-mp3-data')
    const provider = createGoogleLyriaMusicProvider({
      apiKey: 'secret-test-key',
      background: true,
      fetch: async (input, init) => {
        if (init?.method === 'POST') {
          return new Response(JSON.stringify({ id: 'int_bg_42', status: 'in_progress' }), { status: 200 })
        }
        expect(String(input)).toContain('/v1beta/interactions/int_bg_42')
        return new Response(JSON.stringify({
          id: 'int_bg_42',
          model: 'lyria-3.5',
          status: 'completed',
          outputs: [{ type: 'audio', mime_type: 'audio/mp3', data: mp3.toString('base64') }],
        }), { status: 200 })
      },
    })

    const dispatched = await provider.generate({
      root,
      model: 'lyria-3.5',
      usage: 'theme',
      format: 'mp3',
      idempotencyKey: 'b'.repeat(64),
      brief: { summary: 'Opening fanfare' },
    })
    expect(dispatched).toEqual({ status: 'running', remoteJobId: 'int_bg_42' })

    const polled = await provider.query!('int_bg_42', { root })
    expect(polled.status).toBe('completed')
    if (polled.status === 'completed') {
      expect(polled.candidate.format).toBe('mp3')
      expect(polled.candidate.mimeType).toBe('audio/mpeg')
      expect(polled.candidate.sha256).toBe(createHash('sha256').update(mp3).digest('hex'))
    }
  })

  it('maps auth/rate errors as not dispatched and server errors as uncertain without leaking secrets', async () => {
    const root = await tempDir()
    const secret = 'ULTRA_SECRET_GEMINI_KEY_999'

    for (const [status, expectedCode, expectedDispatched] of [
      [401, 'MUSIC_PROVIDER_AUTH_FAILED', false],
      [429, 'MUSIC_PROVIDER_RATE_LIMITED', false],
      [503, 'MUSIC_PROVIDER_RESULT_UNCERTAIN', true],
    ] as const) {
      const provider = createGoogleLyriaMusicProvider({
        apiKey: secret,
        fetch: async () => new Response(`bad error ${secret}`, { status }),
      })
      try {
        await provider.generate({
          root,
          model: 'lyria-4',
          usage: 'background',
          format: 'wav',
          idempotencyKey: 'c'.repeat(64),
          brief: { summary: 'Private prompt prose' },
        })
        expect.unreachable()
      }
      catch (error) {
        expect(error).toBeInstanceOf(GoogleLyriaProviderError)
        const lyriaErr = error as GoogleLyriaProviderError
        expect(lyriaErr.code).toBe(expectedCode)
        expect(lyriaErr.dispatched).toBe(expectedDispatched)
        expect(lyriaErr.message).not.toContain(secret)
        expect(lyriaErr.message).not.toContain('Private prompt prose')
      }
    }
  })

  it('rejects symlink traversal outside the project root', async () => {
    const root = await tempDir()
    const outside = await tempDir()
    const wav = makeTestWav(0.1, 24000)
    await symlink(outside, resolve(root, '.advjs'))

    const provider = createGoogleLyriaMusicProvider({
      apiKey: 'secret-test-key',
      fetch: async () => new Response(JSON.stringify({
        id: 'int_sym_1',
        outputs: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }],
      }), { status: 200 }),
    })

    await expect(provider.generate({
      root,
      model: 'lyria-4',
      usage: 'background',
      format: 'wav',
      idempotencyKey: 'd'.repeat(64),
      brief: { summary: 'Symlink test' },
    })).rejects.toThrow('MUSIC_PROVIDER_PATH_INVALID')
  })
})
