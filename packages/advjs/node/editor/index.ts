import type { AdvAgentIntegrationStatus } from '@advjs/types'
import type { Server, ServerResponse } from 'node:http'
import type { EditorVoiceJobsHostOptions } from './audio-jobs'
import type { EditorMusicJobsHostOptions } from './music-jobs'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'pathe'

import { createVoiceProviderMaintenance } from '../audio/provider-maintenance'
import { createVoiceProviderStatus } from '../audio/provider-status'
import { createNodeVoiceAuthoringService } from '../audio/voice'
import { createNodeVoiceDesignHost } from '../audio/voice-design'
import { AdvCommandError } from '../commands/errors'
import { withProjectWriteLock } from '../project/write-lock'
import { createEditorVoiceJobsHost, editorVoiceJobsErrorCode } from './audio-jobs'
import { createEditorMusicJobsHost, editorMusicJobsErrorCode } from './music-jobs'
import { applyEditorFileChanges, atomicProjectWrite, EditorMutationError, projectWriteTarget } from './mutations'
import { watchEditorProject } from './project-watcher'

export type {
  EditorMusicJobAction,
  EditorMusicJobsPlanInput,
  EditorMusicJobsPort,
  EditorMusicJobsReviewedPlan,
  EditorMusicJobsSnapshot,
  EditorMusicProviderSummary,
  EditorVoiceJobAction,
  EditorVoiceJobsPlanInput,
  EditorVoiceJobsPort,
  EditorVoiceJobsReviewedPlan,
  EditorVoiceJobsSnapshot,
} from '../../shared/editor-audio'
export { createEditorVoiceJobsHost } from './audio-jobs'
export type { EditorVoiceJobsHostOptions } from './audio-jobs'
export { createEditorMusicJobsHost } from './music-jobs'
export type { EditorMusicJobsHostOptions } from './music-jobs'

export type EditorBridgeCommand = 'build' | 'check'

export interface EditorBridgeOptions {
  host?: string
  port?: number
  projectRoot: string
  publicRoot?: string
  runCommand?: (command: EditorBridgeCommand) => Promise<unknown>
  getAgentStatus?: () => Promise<AdvAgentIntegrationStatus>
  validateProjectAccess?: () => Promise<void>
  /** Trusted local host configuration; never comes from the renderer. */
  audioJobs?: Omit<EditorVoiceJobsHostOptions, 'projectRoot' | 'validateProjectAccess'>
  /** Trusted local host configuration for AI music generation; defaults to audioJobs config/store. */
  musicJobs?: Omit<EditorMusicJobsHostOptions, 'projectRoot' | 'validateProjectAccess'>
  /** Finite trusted local host routes; not loaded from project files or the renderer. */
  handleHostRequest?: (request: import('node:http').IncomingMessage, response: ServerResponse) => Promise<boolean>
}

export interface EditorBridgeReadyEvent {
  event: 'ready'
  root: string
  url: string
}

export interface EditorBridgeStoppedEvent {
  event: 'stopped'
}

export interface EditorBridge {
  readonly projectRoot: string
  readonly started: boolean
  readonly token: string
  start: () => Promise<EditorBridgeReadyEvent>
  stop: () => Promise<EditorBridgeStoppedEvent>
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost'])
const API_PREFIX = '/__advjs/api/'
const MAX_WRITE_BYTES = 8 * 1024 * 1024
const SECURITY_HEADERS = {
  'content-security-policy': [
    'default-src \'self\' data: blob:',
    'base-uri \'self\'',
    'connect-src \'self\' data: blob:',
    'font-src \'self\' data:',
    'frame-ancestors \'none\'',
    'img-src \'self\' data: blob: https:',
    'media-src \'self\' data: blob: https:',
    'object-src \'none\'',
    'script-src \'self\' \'unsafe-eval\' \'unsafe-inline\' blob:',
    'style-src \'self\' \'unsafe-inline\'',
    'worker-src \'self\' blob:',
  ].join('; '),
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
} as const
const MIME_TYPES: Record<string, string> = {
  '.aac': 'audio/aac',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
  '.gif': 'image/gif',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
}

class EditorHttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message)
  }
}

export class EditorBridgeError extends Error {
  readonly code = 'ADV_EDITOR'

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'EditorBridgeError'
  }
}

function isWithinRoot(root: string, target: string) {
  const path = relative(root, target)
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
}

function normalizeProjectPath(path: string | null) {
  if (!path || path.includes('\0'))
    throw new EditorHttpError(400, 'A project-relative path is required')
  const slashPath = path.replaceAll('\\', '/')
  if (slashPath.startsWith('/') || /^[a-z]:\//iu.test(slashPath))
    throw new EditorHttpError(400, 'Absolute paths are not allowed')
  const segments = slashPath.split('/').filter(segment => segment && segment !== '.')
  if (segments.length === 0 || segments.includes('..'))
    throw new EditorHttpError(400, 'Path traversal is not allowed')
  return segments.join('/')
}

async function resolveSafeProjectFile(root: string, path: string, forWrite = false) {
  const normalized = normalizeProjectPath(path)
  const logicalPath = resolve(root, normalized)
  if (!isWithinRoot(root, logicalPath))
    throw new EditorHttpError(400, 'Path traversal is not allowed')

  try {
    const target = await realpath(logicalPath)
    if (!isWithinRoot(root, target))
      throw new EditorHttpError(403, 'Project symlink escapes the workspace root')
    if (!(await stat(target)).isFile())
      throw new EditorHttpError(400, 'Project path is not a file')
    return { normalized, target }
  }
  catch (error) {
    if (error instanceof EditorHttpError)
      throw error
    if (!forWrite)
      throw new EditorHttpError(404, `Project file not found: ${normalized}`)
    const parent = await realpath(dirname(logicalPath)).catch(() => undefined)
    if (!parent || !isWithinRoot(root, parent))
      throw new EditorHttpError(403, 'Project file parent escapes the workspace root')
    return { normalized, target: logicalPath }
  }
}

function writeJson(response: ServerResponse, statusCode: number, value: unknown) {
  const body = `${JSON.stringify(value)}\n`
  response.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    'content-type': 'application/json; charset=utf-8',
  })
  response.end(body)
}

async function readRequestBytes(request: import('node:http').IncomingMessage, limit = MAX_WRITE_BYTES) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > limit)
      throw new EditorHttpError(413, 'Editor file write exceeds the size limit')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function tokenMatches(actual: string | undefined, expected: string) {
  if (!actual?.startsWith('Bearer '))
    return false
  const provided = Buffer.from(actual.slice('Bearer '.length))
  const target = Buffer.from(expected)
  return provided.length === target.length && timingSafeEqual(provided, target)
}

export async function resolveEditorArtifactPublicRoot() {
  const require = createRequire(import.meta.url)
  try {
    const packageJson = require.resolve('@advjs/editor/package.json')
    return await realpath(resolve(dirname(packageJson), 'dist'))
  }
  catch (error) {
    throw new EditorBridgeError(
      'The @advjs/editor artifact is unavailable. Reinstall advjs with its runtime dependencies.',
      { cause: error },
    )
  }
}

async function defaultRunCommand(command: EditorBridgeCommand, projectRoot: string) {
  if (command === 'check') {
    const { runCheck } = await import('../commands/check')
    return await runCheck({ cwd: projectRoot })
  }
  const { advBuild } = await import('../commands/build')
  return await advBuild({ userRoot: projectRoot })
}

async function defaultAgentStatus(projectRoot: string): Promise<AdvAgentIntegrationStatus> {
  const { installAgentIntegration } = await import('../agent')
  const result = await installAgentIntegration({
    client: 'codex',
    dryRun: true,
    mcp: true,
    skills: 'default',
  })
  const configOperation = result.diff.find(operation => operation.path === result.configPath)
  const skillOperations = result.diff.filter(operation => operation.path !== result.configPath)
  const skillsReady = skillOperations.every(operation => operation.kind === 'unchanged')
  const mcpReady = configOperation?.kind === 'unchanged'
  return {
    client: 'codex',
    ready: skillsReady && mcpReady,
    checks: [
      {
        id: 'skills',
        status: skillsReady ? 'pass' : 'repair',
        message: skillsReady ? 'ADV.JS default Skills are current.' : 'ADV.JS default Skills need installation or refresh.',
      },
      {
        id: 'mcp',
        status: mcpReady ? 'pass' : 'repair',
        message: mcpReady ? 'The ADV.JS MCP server is configured for Codex.' : 'The ADV.JS MCP configuration needs installation or refresh.',
      },
    ],
    installCommand: 'adv agent install --client codex --skills default --mcp',
    doctorCommand: `adv doctor ${JSON.stringify(projectRoot)} --client codex`,
  }
}

export async function createEditorBridge(options: EditorBridgeOptions): Promise<EditorBridge> {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 3000
  if (!LOOPBACK_HOSTS.has(host))
    throw new EditorBridgeError(`Editor host must be loopback-only: ${host}`)
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new EditorBridgeError(`Invalid Editor port: ${port}`)

  const projectRoot = await realpath(resolve(options.projectRoot)).catch((error) => {
    throw new EditorBridgeError(`Invalid Editor project root: ${options.projectRoot}`, { cause: error })
  })
  if (!(await stat(projectRoot)).isDirectory())
    throw new EditorBridgeError(`Editor project root is not a directory: ${projectRoot}`)
  const publicRoot = options.publicRoot
    ? await realpath(resolve(options.publicRoot))
    : await resolveEditorArtifactPublicRoot()
  const indexFile = resolve(publicRoot, 'index.html')
  if (!(await stat(indexFile).catch(() => undefined))?.isFile())
    throw new EditorBridgeError(`Editor artifact is missing index.html: ${publicRoot}`)

  let token = randomBytes(32).toString('base64url')
  let server: Server | undefined
  let watcher: Awaited<ReturnType<typeof watchEditorProject>> | undefined
  let editorOrigin = ''
  let mutations: Promise<unknown> = Promise.resolve()
  function mutate<T>(operation: () => Promise<T>) {
    const result = mutations.then(() => withProjectWriteLock(projectRoot, operation))
    mutations = result.catch(() => {})
    return result
  }
  const eventResponses = new Set<ServerResponse>()
  let voiceJobs: Promise<Awaited<ReturnType<typeof createEditorVoiceJobsHost>>> | undefined
  let musicJobsHost: Promise<Awaited<ReturnType<typeof createEditorMusicJobsHost>>> | undefined
  let voiceDesign: Promise<Awaited<ReturnType<typeof createNodeVoiceDesignHost>>> | undefined
  let providerMaintenance: ReturnType<typeof createVoiceProviderMaintenance> | undefined
  async function audioVoiceDesign() {
    await options.validateProjectAccess?.()
    voiceDesign ??= createNodeVoiceDesignHost({ root: projectRoot, config: options.audioJobs?.config, ...(options.audioJobs?.storeDirectory ? { stateDirectory: resolve(options.audioJobs.storeDirectory, 'voice-design') } : {}), validateProjectAccess: options.validateProjectAccess, verifyProvider: options.audioJobs?.verifyProvider, withProviderPermit: options.audioJobs?.withProviderPermit, mediaPrefix: `${API_PREFIX}audio/voice-design/previews` }).catch((error) => {
      voiceDesign = undefined
      throw error
    })
    return await voiceDesign
  }
  async function audioJobs() {
    await options.validateProjectAccess?.()
    if (!voiceJobs) {
      voiceJobs = createEditorVoiceJobsHost({ ...options.audioJobs, projectRoot, validateProjectAccess: options.validateProjectAccess }).catch((error) => {
        voiceJobs = undefined
        throw error
      })
    }
    return await voiceJobs
  }
  async function musicJobs() {
    await options.validateProjectAccess?.()
    if (!musicJobsHost) {
      musicJobsHost = createEditorMusicJobsHost({
        config: options.musicJobs?.config ?? options.audioJobs?.config,
        storeDirectory: options.musicJobs?.storeDirectory ?? options.audioJobs?.storeDirectory,
        withProviderPermit: options.musicJobs?.withProviderPermit ?? options.audioJobs?.withProviderPermit,
        projectRoot,
        validateProjectAccess: options.validateProjectAccess,
      }).catch((error) => {
        musicJobsHost = undefined
        throw error
      })
    }
    return await musicJobsHost
  }

  async function runCommand(command: EditorBridgeCommand) {
    await options.validateProjectAccess?.()
    return options.runCommand
      ? await options.runCommand(command)
      : await defaultRunCommand(command, projectRoot)
  }

  function authenticate(request: import('node:http').IncomingMessage) {
    if (request.headers.host !== new URL(editorOrigin).host)
      throw new EditorHttpError(403, 'Editor request host is not allowed')
    if (request.headers.origin && request.headers.origin !== editorOrigin)
      throw new EditorHttpError(403, 'Editor request origin is not allowed')
    if (!tokenMatches(request.headers.authorization, token))
      throw new EditorHttpError(401, 'Editor session token is required')
  }

  async function handleApi(
    request: import('node:http').IncomingMessage,
    response: ServerResponse,
    url: URL,
  ) {
    authenticate(request)
    if (url.pathname === `${API_PREFIX}audio/provider-status` || url.pathname === `${API_PREFIX}audio/provider-status/doctor`) {
      await options.validateProjectAccess?.()
      const controller = new AbortController()
      const cancel = () => controller.abort()
      response.once('close', cancel)
      try {
        if (url.search)
          throw new Error('VOICE_PROVIDER_STATUS_INPUT_INVALID')
        const service = createVoiceProviderStatus({ root: projectRoot, config: options.audioJobs?.config })
        if (request.method === 'GET' && url.pathname.endsWith('/provider-status')) {
          writeJson(response, 200, await service.read(controller.signal))
          return
        }
        if (request.method !== 'POST' || !url.pathname.endsWith('/doctor'))
          throw new Error('VOICE_PROVIDER_STATUS_INPUT_INVALID')
        const input = JSON.parse((await readRequestBytes(request, 1024)).toString())
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof input.providerId !== 'string')
          throw new Error('VOICE_PROVIDER_STATUS_INPUT_INVALID')
        writeJson(response, 200, await service.doctor(input.providerId, controller.signal))
        return
      }
      catch (error) {
        const code = error instanceof Error && /^VOICE_PROVIDER_(?:STATUS_INPUT_INVALID|DIAGNOSTICS_FAILED)$/u.test(error.message) ? error.message : 'VOICE_PROVIDER_STATUS_FAILED'
        throw new EditorHttpError(409, code)
      }
      finally {
        response.removeListener('close', cancel)
      }
    }
    if (url.pathname === `${API_PREFIX}audio/alignment`) {
      await options.validateProjectAccess?.()
      if (request.method !== 'POST' || url.search)
        throw new EditorHttpError(400, 'VOICE_ALIGNMENT_INPUT_INVALID')
      const controller = new AbortController()
      const cancel = () => controller.abort()
      response.once('close', cancel)
      try {
        const input = JSON.parse((await readRequestBytes(request, 16 * 1024)).toString())
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 4 || !['lineId', 'locale', 'takeId', 'expectedRevision'].every(key => typeof input[key] === 'string'))
          throw new Error('VOICE_ALIGNMENT_INPUT_INVALID')
        const service = await createNodeVoiceAuthoringService({ root: projectRoot, config: options.audioJobs?.config })
        writeJson(response, 200, await service.alignTake(input, controller.signal))
        return
      }
      catch (error) {
        const code = error instanceof Error && /VOICE_[A-Z_]+/u.exec(error.message)?.[0]
        throw new EditorHttpError(409, code || 'VOICE_ALIGNMENT_FAILED')
      }
      finally {
        response.removeListener('close', cancel)
      }
    }
    if (url.pathname.startsWith(`${API_PREFIX}audio/providers`)) {
      await options.validateProjectAccess?.()
      providerMaintenance ??= createVoiceProviderMaintenance({ root: projectRoot, config: options.audioJobs?.config })
      const service = await providerMaintenance
      const action = url.pathname.slice(`${API_PREFIX}audio/providers`.length)
      try {
        if (request.method === 'GET' && !action) {
          writeJson(response, 200, await service.read())
          return
        }
        if (request.method !== 'POST')
          throw new Error('VOICE_MAINTENANCE_METHOD_INVALID')
        const input = JSON.parse((await readRequestBytes(request, 16 * 1024)).toString())
        if (!input || typeof input !== 'object' || Array.isArray(input))
          throw new Error('VOICE_CLEANUP_INPUT_INVALID')
        let result: unknown
        if (action === '/plan') {
          result = await service.plan(input)
        }
        else if (action === '/execute' && typeof input.id === 'string' && typeof input.hash === 'string' && Object.keys(input).every(key => ['id', 'hash'].includes(key))) {
          result = await service.execute(input)
        }
        else if (['/enable', '/stop'].includes(action) && typeof input.providerId === 'string' && Object.keys(input).length === 1) {
          await service[action === '/enable' ? 'enable' : 'stop'](input.providerId)
          result = { ok: true }
        }
        else {
          throw new Error('VOICE_CLEANUP_INPUT_INVALID')
        }
        writeJson(response, 200, result)
        return
      }
      catch (error) {
        const code = error instanceof Error && /^VOICE_[A-Z_]+/u.exec(error.message)?.[0]
        throw new EditorHttpError(409, code || 'VOICE_MAINTENANCE_FAILED')
      }
    }

    const apiPath = decodeURIComponent(url.pathname.slice(API_PREFIX.length))
    if (/^audio\/voice-design(?:\/(?:save|plan|execute|register|select|apply|previews\/[\w-]+(?:\/(?:media|cancel))?))?$/u.test(apiPath)) {
      try {
        if (url.search)
          throw new EditorHttpError(400, 'VOICE_DESIGN_QUERY_UNSUPPORTED')
        const service = await audioVoiceDesign()
        const suffix = apiPath.slice('audio/voice-design'.length)
        let result: unknown
        if (!suffix && request.method === 'GET') {
          result = await service.read()
        }
        else if (suffix.startsWith('/previews/')) {
          const [, , id, action] = suffix.split('/')
          if (request.method === 'GET' && action === 'media') {
            const media = await service.readPreviewAudio(id!)
            response.writeHead(200, { ...SECURITY_HEADERS, 'cache-control': 'no-store', 'content-type': media.mimeType, 'content-length': media.bytes.byteLength, 'x-advjs-sha256': media.sha256 }).end(media.bytes)
            return
          }
          if (request.method === 'GET' && !action)
            result = await service.readPreview(id!)
          else if (request.method === 'POST' && action === 'cancel')
            result = await service.cancelPreview(id!)
          else throw new EditorHttpError(405, 'VOICE_DESIGN_METHOD_INVALID')
        }
        else if (request.method === 'POST') {
          const input = JSON.parse((await readRequestBytes(request, 128 * 1024)).toString('utf8'))
          const methods = { '/save': service.saveVersion, '/plan': service.planPreview, '/execute': service.executePreview, '/register': service.registerSample, '/select': service.selectSample, '/apply': service.applyProfile }
          const method = methods[suffix as keyof typeof methods]
          if (!method)
            throw new EditorHttpError(405, 'VOICE_DESIGN_METHOD_INVALID')
          result = await method(input)
        }
        else { throw new EditorHttpError(405, 'VOICE_DESIGN_METHOD_INVALID') }
        writeJson(response, 200, result)
      }
      catch (error) { writeJson(response, error instanceof EditorHttpError ? error.statusCode : 400, { error: editorVoiceJobsErrorCode(error) }) }
      return
    }
    if (apiPath === 'audio/music-jobs' || ['audio/music-jobs/plan', 'audio/music-jobs/enqueue', 'audio/music-jobs/command'].includes(apiPath)) {
      try {
        const service = await musicJobs()
        if (apiPath === 'audio/music-jobs' && request.method === 'GET') {
          writeJson(response, 200, await service.read())
          return
        }
        if (request.method !== 'POST' || apiPath === 'audio/music-jobs')
          throw new EditorHttpError(405, 'MUSIC_JOB_METHOD_INVALID')
        const input = JSON.parse((await readRequestBytes(request, 128 * 1024)).toString('utf8'))
        const result = apiPath === 'audio/music-jobs/plan' ? await service.plan(input) : apiPath === 'audio/music-jobs/enqueue' ? await service.enqueue(input) : await service.command(input)
        writeJson(response, 200, result)
      }
      catch (error) {
        const code = editorMusicJobsErrorCode(error)
        if (apiPath === 'audio/music-jobs' && request.method === 'GET' && code === 'MUSIC_JOB_PROVIDER_UNCONFIGURED')
          writeJson(response, 200, { configured: false, unavailableCode: code, providers: [], jobs: [], receipts: [] })
        else
          writeJson(response, error instanceof EditorHttpError ? error.statusCode : 400, { error: code })
      }
      return
    }
    if (apiPath === 'audio/jobs' || ['audio/jobs/plan', 'audio/jobs/enqueue', 'audio/jobs/command'].includes(apiPath)) {
      try {
        const service = await audioJobs()
        if (apiPath === 'audio/jobs' && request.method === 'GET') {
          writeJson(response, 200, await service.read())
          return
        }
        if (request.method !== 'POST' || apiPath === 'audio/jobs')
          throw new EditorHttpError(405, 'ADV_AUDIO_JOB_METHOD_INVALID')
        const input = JSON.parse((await readRequestBytes(request, apiPath === 'audio/jobs/plan' ? 512 * 1024 : 64 * 1024)).toString('utf8'))
        const result = apiPath === 'audio/jobs/plan' ? await service.plan(input) : apiPath === 'audio/jobs/enqueue' ? await service.enqueue(input) : await service.command(input)
        writeJson(response, 200, result)
      }
      catch (error) {
        const code = editorVoiceJobsErrorCode(error)
        if (apiPath === 'audio/jobs' && request.method === 'GET' && code === 'ADV_AUDIO_JOB_PROVIDER_UNCONFIGURED')
          writeJson(response, 200, { configured: false, unavailableCode: code, providers: [], jobs: [] })
        else
          writeJson(response, error instanceof EditorHttpError ? error.statusCode : 400, { error: code })
      }
      return
    }
    if (apiPath === 'voice-library' && request.method === 'GET') {
      const { runVoiceSamples } = await import('../commands/voice-library')
      writeJson(response, 200, await runVoiceSamples({ root: projectRoot }))
      return
    }
    if (apiPath === 'voice-selection' && request.method === 'POST') {
      const { runVoiceSelect } = await import('../commands/voice-library')
      const input = JSON.parse((await readRequestBytes(request)).toString('utf8'))
      if (!input || typeof input.voiceId !== 'string' || typeof input.assetId !== 'string' || typeof input.expectedRevision !== 'string'
        || (input.replaceSelected !== undefined && typeof input.replaceSelected !== 'boolean')) {
        throw new EditorHttpError(400, 'Invalid voice sample selection')
      }
      writeJson(response, 200, await runVoiceSelect({ root: projectRoot, voiceId: input.voiceId, assetId: input.assetId, expectedRevision: input.expectedRevision, replaceSelected: input.replaceSelected }))
      return
    }
    if (apiPath === 'voice-audio' && request.method === 'GET') {
      const { readVoiceSample } = await import('../commands/voice-library')
      const sample = await readVoiceSample({ root: projectRoot }, url.searchParams.get('assetId') ?? '')
      response.writeHead(200, { ...SECURITY_HEADERS, 'cache-control': 'no-store', 'content-length': sample.bytes.byteLength, 'content-type': sample.mimeType })
      response.end(sample.bytes)
      return
    }
    if (apiPath === 'highlight/json' && request.method === 'POST') {
      const body = await readRequestBytes(request, 256 * 1024)
      let input: unknown
      try {
        input = JSON.parse(body.toString('utf8'))
      }
      catch {
        throw new EditorHttpError(400, 'JSON highlighting requires a JSON request body')
      }
      if (!input || typeof input !== 'object' || !('code' in input) || typeof input.code !== 'string')
        throw new EditorHttpError(400, 'JSON highlighting requires a code string')
      const { highlightEditorJson } = await import('./highlight')
      writeJson(response, 200, { tokens: await highlightEditorJson(input.code) })
      return
    }
    if (apiPath === 'asset' && request.method === 'DELETE') {
      const { target } = await resolveSafeProjectFile(projectRoot, url.searchParams.get('path') ?? '')
      if (!/^(?:image|audio)\//u.test(MIME_TYPES[extname(target).toLowerCase()] ?? ''))
        throw new EditorHttpError(415, 'Cleanup requires an image or audio file')
      await mutate(async () => {
        const original = await readFile(target)
        if (request.headers['if-match'] !== createHash('sha256').update(original).digest('hex'))
          throw new EditorHttpError(409, 'Asset changed externally; cleanup refused')
        await rm(target)
      })
      writeJson(response, 200, { removed: true })
      return
    }
    if (apiPath === 'changes' && request.method === 'POST') {
      const changes = JSON.parse((await readRequestBytes(request)).toString('utf8'))
      writeJson(response, 200, await mutate(() => applyEditorFileChanges(projectRoot, changes)))
      return
    }
    if (apiPath === 'asset' && request.method === 'PUT') {
      const path = url.searchParams.get('path') ?? ''
      const contentType = MIME_TYPES[extname(path).toLowerCase()]
      if (!contentType || !/^(?:image|audio)\//u.test(contentType))
        throw new EditorHttpError(415, 'Import requires a supported image or audio file')
      const body = await readRequestBytes(request, 128 * 1024 * 1024)
      const result = await mutate(async () => {
        const target = await projectWriteTarget(projectRoot, path)
        const existing = await readFile(target).catch(error => error.code === 'ENOENT' ? undefined : Promise.reject(error))
        const expected = request.headers['if-match']
        if (existing && expected !== createHash('sha256').update(existing).digest('hex'))
          throw new EditorHttpError(409, 'Asset already exists or changed externally; choose a new name or reload')
        await atomicProjectWrite(target, body)
        return { path, bytes: body.byteLength, sha256: createHash('sha256').update(body).digest('hex'), mimeType: contentType }
      })
      writeJson(response, 200, result)
      return
    }
    if (apiPath === 'file' && request.method === 'GET') {
      const { normalized, target } = await resolveSafeProjectFile(projectRoot, url.searchParams.get('path') ?? '')
      const body = await readFile(target)
      response.writeHead(200, {
        ...SECURITY_HEADERS,
        'cache-control': 'no-store',
        'content-length': body.byteLength,
        'content-type': 'text/plain; charset=utf-8',
        'x-advjs-project-path': encodeURIComponent(normalized),
      })
      response.end(body)
      return
    }
    if (apiPath === 'asset' && request.method === 'GET') {
      const { normalized, target } = await resolveSafeProjectFile(projectRoot, url.searchParams.get('path') ?? '')
      const body = await readFile(target)
      const contentType = MIME_TYPES[extname(target).toLowerCase()]
      if (!contentType || !/^(?:image|audio|video)\//u.test(contentType))
        throw new EditorHttpError(415, `Editor preview does not support this asset type: ${normalized}`)
      response.writeHead(200, {
        ...SECURITY_HEADERS,
        'cache-control': 'no-store',
        'content-length': body.byteLength,
        'content-type': contentType,
        'x-advjs-sha256': createHash('sha256').update(body).digest('hex'),
        'x-advjs-project-path': encodeURIComponent(normalized),
      })
      response.end(body)
      return
    }
    if (apiPath === 'file' && request.method === 'PUT') {
      await mutate(async () => {
        const { normalized, target } = await resolveSafeProjectFile(projectRoot, url.searchParams.get('path') ?? '', true)
        const body = (await readRequestBytes(request)).toString('utf8')
        const temporaryFile = resolve(dirname(target), `.advjs-write-${randomUUID()}`)
        await writeFile(temporaryFile, body, { encoding: 'utf8', flag: 'wx' })
        await rename(temporaryFile, target)
        writeJson(response, 200, {
          bytes: Buffer.byteLength(body),
          path: normalized,
          sha256: createHash('sha256').update(body).digest('hex'),
        })
      })
      return
    }
    if (apiPath === 'project' && request.method === 'GET') {
      await options.validateProjectAccess?.()
      const { loadProject } = await import('../project')
      const project = await loadProject({ root: projectRoot, allowEmptyAssetManifest: true })
      writeJson(response, 200, {
        config: project.config,
        files: project.files,
        filePaths: project.filePaths,
        virtualFiles: project.virtualFiles,
        result: project.result,
        root: project.root,
      })
      return
    }
    if (apiPath === 'agent/codex' && request.method === 'GET') {
      writeJson(response, 200, await (options.getAgentStatus
        ? options.getAgentStatus()
        : defaultAgentStatus(projectRoot)))
      return
    }
    if (apiPath === 'events' && request.method === 'GET') {
      response.writeHead(200, {
        ...SECURITY_HEADERS,
        'cache-control': 'no-store',
        'connection': 'keep-alive',
        'content-type': 'text/event-stream; charset=utf-8',
      })
      response.write(': connected\n\n')
      eventResponses.add(response)
      request.once('close', () => eventResponses.delete(response))
      return
    }
    const command = apiPath.startsWith('commands/') ? apiPath.slice('commands/'.length) : ''
    if (request.method === 'POST' && (command === 'check' || command === 'build')) {
      writeJson(response, 200, await runCommand(command))
      return
    }
    throw new EditorHttpError(404, 'Editor API endpoint not found')
  }

  async function serveStatic(request: import('node:http').IncomingMessage, response: ServerResponse, url: URL) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      throw new EditorHttpError(405, 'Method not allowed')
    const pathname = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
    const logicalPath = resolve(publicRoot, pathname)
    let target = indexFile
    if (isWithinRoot(publicRoot, logicalPath)) {
      const candidate = await realpath(logicalPath).catch(() => undefined)
      if (candidate && isWithinRoot(publicRoot, candidate) && (await stat(candidate)).isFile())
        target = candidate
    }
    const body = await readFile(target)
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'cache-control': target === indexFile ? 'no-cache' : 'public, max-age=31536000, immutable',
      'content-length': body.byteLength,
      'content-type': MIME_TYPES[extname(target)] ?? 'application/octet-stream',
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  }

  return {
    projectRoot,
    get started() {
      return Boolean(server?.listening)
    },
    get token() {
      return token
    },
    async start() {
      if (server?.listening)
        throw new EditorBridgeError('Editor bridge is already started')

      token = randomBytes(32).toString('base64url')
      const nextServer = createServer(async (request, response) => {
        try {
          const url = new URL(request.url ?? '/', editorOrigin || `http://${host}`)
          if (url.pathname.startsWith(API_PREFIX)) {
            await handleApi(request, response, url)
          }
          else {
            if (options.handleHostRequest && url.pathname.startsWith('/api/')) {
              authenticate(request)
              if (await options.handleHostRequest(request, response))
                return
            }
            await serveStatic(request, response, url)
          }
        }
        catch (error) {
          const statusCode = error instanceof EditorHttpError || error instanceof EditorMutationError ? error.statusCode : error instanceof AdvCommandError ? error.message.startsWith('VOICE_CONFLICT:') ? 409 : 400 : 500
          writeJson(response, statusCode, {
            error: error instanceof Error ? error.message : String(error),
          })
        }
      })

      try {
        await new Promise<void>((resolveListen, reject) => {
          nextServer.once('error', reject)
          nextServer.listen(port, host, resolveListen)
        })
        const address = nextServer.address()
        const actualPort = address && typeof address !== 'string' ? address.port : port
        const urlHost = host === '::1' ? '[::1]' : host
        editorOrigin = `http://${urlHost}:${actualPort}`
        watcher = await watchEditorProject(projectRoot, (change) => {
          const data = JSON.stringify(change)
          for (const eventResponse of eventResponses)
            eventResponse.write(`event: change\ndata: ${data}\n\n`)
        })
        server = nextServer
        return {
          event: 'ready',
          root: projectRoot,
          url: `${editorOrigin}/#advjs-token=${encodeURIComponent(token)}`,
        }
      }
      catch (error) {
        nextServer.close()
        throw new EditorBridgeError(
          `Editor bridge failed to listen on ${host}:${port}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        )
      }
    },
    async stop() {
      await (await voiceJobs?.catch(() => undefined))?.close()
      await (await musicJobsHost?.catch(() => undefined))?.close()
      await (await voiceDesign?.catch(() => undefined))?.close()
      voiceDesign = undefined
      voiceJobs = undefined
      musicJobsHost = undefined
      await watcher?.close()
      watcher = undefined
      for (const response of eventResponses)
        response.end()
      eventResponses.clear()
      const activeServer = server
      server = undefined
      if (activeServer) {
        await new Promise<void>((resolveClose, reject) => {
          activeServer.close(error => error ? reject(error) : resolveClose())
          activeServer.closeIdleConnections()
        }).catch((error) => {
          throw new EditorBridgeError('Editor bridge failed to stop', { cause: error })
        })
      }
      editorOrigin = ''
      return { event: 'stopped' }
    },
  }
}
