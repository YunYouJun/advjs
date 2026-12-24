import type {
  MusicGenerationJob,
  MusicGenerationReceipt,
  MusicGenerationResolvedInput,
} from '@advjs/audio'
import type {
  AdvAssetEntry,
  AdvConfig,
  AdvMusicBrief,
  AdvMusicProvider,
} from '@advjs/types'
import type {
  EditorMusicJobAction,
  EditorMusicJobsPlanInput,
  EditorMusicJobsPort,
  EditorMusicJobsReviewedPlan,
  EditorMusicJobsSnapshot,
  EditorMusicProviderSummary,
} from '../../shared/editor-audio'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { normalizeAdvAssetManifest } from '@advjs/assets'
import {
  audioFingerprint,
  audioProjectMediaPath,
  canonicalAudioJson,
  createAudioId,
  createMusicGenerationRunner,
  createMusicMetadata,
  MusicGenerationNotDispatchedError,
  MusicProviderUncertainError,
  parseMusicMetadata,
  planMusicGeneration,
} from '@advjs/audio'
import { dirname, isAbsolute, relative, resolve } from 'pathe'
import { createNodeMusicGenerationStore } from '../audio/music-job-store'
import { createNodeVoiceAuthoringService } from '../audio/voice'
import { loadAdvConfig } from '../config'
import { loadProject } from '../project'
import { withProjectWriteLock } from '../project/write-lock'
import { atomicProjectWrite } from './mutations'

export interface EditorMusicJobsHostOptions {
  projectRoot: string
  /** Trusted-host/test configuration only; never accepted in an HTTP body. */
  config?: Partial<AdvConfig>
  storeDirectory?: string
  validateProjectAccess?: () => Promise<void>
  scope?: { accountId: string, projectId: string }
  mediaUrlPrefix?: string
  withProviderPermit?: <T>(providerId: string, signal: AbortSignal, operation: () => Promise<T>) => Promise<T>
}

export class EditorMusicJobsError extends Error {
  readonly statusCode = 400
}

function fail(code: string): never {
  throw new EditorMusicJobsError(code)
}

export function editorMusicJobsErrorCode(error: unknown) {
  const code = error instanceof Error ? error.message.match(/^([A-Z][A-Z0-9_]{0,79})(?::|$)/u)?.[1] : undefined
  return code ?? 'MUSIC_JOBS_FAILED'
}

function inside(root: string, target: string) {
  const local = relative(root, target)
  return !isAbsolute(local) && local !== '..' && !local.startsWith('../')
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key)))
}

function validatePlanInput(input: EditorMusicJobsPlanInput) {
  if (!fields(input, ['providerId', 'model', 'usage', 'format', 'brief', 'rights', 'budget', 'title', 'background']))
    fail('MUSIC_JOB_INPUT_INVALID')
  if (typeof input.providerId !== 'string' || !input.providerId.trim())
    fail('MUSIC_JOB_PROVIDER_INVALID')
  if (typeof input.model !== 'string' || !input.model.trim())
    fail('MUSIC_JOB_MODEL_INVALID')
  if (input.format !== 'mp3' && input.format !== 'wav')
    fail('MUSIC_JOB_FORMAT_INVALID')
  if (!input.brief || typeof input.brief !== 'object' || typeof input.brief.summary !== 'string' || !input.brief.summary.trim())
    fail('MUSIC_JOB_BRIEF_REQUIRED')
  if (!fields(input.budget, ['maxTracks', 'maxCost', 'allowUnknownCost']))
    fail('MUSIC_JOB_BUDGET_INVALID')
}

interface EphemeralMusicInput extends MusicGenerationResolvedInput {
  rights?: EditorMusicJobsPlanInput['rights']
  title?: string
}

interface CachedReview {
  reviewed: EditorMusicJobsReviewedPlan
  input: EphemeralMusicInput
  expiresAt: number
}

const REVIEW_TTL_MS = 15 * 60 * 1000

function mapProviderError(error: unknown): never {
  if (error instanceof MusicGenerationNotDispatchedError || error instanceof MusicProviderUncertainError)
    throw error
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && 'dispatched' in error && typeof error.dispatched === 'boolean') {
    if (error.dispatched === false)
      throw new MusicGenerationNotDispatchedError(error.code)
    throw new MusicProviderUncertainError(error.code)
  }
  const code = editorMusicJobsErrorCode(error)
  throw new MusicProviderUncertainError(code)
}

export interface EditorMusicJobsHost extends EditorMusicJobsPort {
  validateEnqueue: (input: { planId: string, planHash: string }) => Promise<EditorMusicJobsReviewedPlan>
  receipts: (jobId: string) => Promise<{ job: MusicGenerationJob, receipts: MusicGenerationReceipt[] }>
  readReceiptMedia: (jobId: string, receiptId: string) => Promise<{ bytes: Uint8Array, mimeType: string, sha256: string }>
  close: () => Promise<void>
}

/** One trusted Node host runner for music generation jobs; results always land pending review. */
export async function createEditorMusicJobsHost(options: EditorMusicJobsHostOptions): Promise<EditorMusicJobsHost> {
  const root = await realpath(resolve(options.projectRoot))
  const projectId = options.scope?.projectId ?? createHash('sha256').update(root).digest('hex')
  const accountId = options.scope?.accountId ?? createHash('sha256').update(`advjs-local:${homedir()}`).digest('hex')
  const store = await createNodeMusicGenerationStore({ projectRoot: root, directory: options.storeDirectory })
  const authoring = await createNodeVoiceAuthoringService({ root, config: options.config })
  const reviews = new Map<string, CachedReview>()
  const ephemeralInputs = new Map<string, EphemeralMusicInput>()
  const active = new Map<string, Promise<MusicGenerationJob>>()
  let closed = false

  async function access() {
    if (closed)
      fail('MUSIC_JOB_HOST_CLOSED')
    await options.validateProjectAccess?.()
    const project = await loadProject({ root, allowEmptyAssetManifest: true })
    if (project.result.project.root !== 'adv')
      fail('ADV_AUDIO_CONTENT_ROOT_UNSUPPORTED')
    return project
  }

  async function configured(): Promise<{ defaultProvider?: string, defaultModel?: string, providers: AdvMusicProvider[] }> {
    const { config } = await loadAdvConfig({ userRoot: root, advConfig: options.config })
    const music = config.authoring?.music
    const providers = (music?.providers ?? []).filter(provider => provider?.capabilities?.generation)
    if (!providers.length)
      fail('MUSIC_JOB_PROVIDER_UNCONFIGURED')
    return {
      defaultProvider: music?.defaultProvider ?? providers[0]!.id,
      defaultModel: music?.defaultModel ?? providers[0]!.capabilities.models[0]?.id,
      providers,
    }
  }

  function summarizeProviders(cfg: Awaited<ReturnType<typeof configured>>): EditorMusicProviderSummary[] {
    return cfg.providers.map(provider => ({
      id: provider.id,
      label: provider.label,
      backend: provider.capabilities.backend,
      query: provider.capabilities.query,
      cancel: provider.capabilities.cancel,
      default: provider.id === cfg.defaultProvider,
      models: provider.capabilities.models.map(model => ({ ...model, formats: [...model.formats], ...(model.estimatedCost ? { estimatedCost: { ...model.estimatedCost } } : {}) })),
    }))
  }

  async function getProvider(providerId: string): Promise<AdvMusicProvider> {
    const cfg = await configured()
    const provider = cfg.providers.find(item => item.id === providerId)
    if (!provider)
      fail('MUSIC_JOB_PROVIDER_UNCONFIGURED')
    return provider
  }

  const runner = createMusicGenerationRunner({
    store,
    async resolve(job) {
      const saved = ephemeralInputs.get(job.id)
      if (!saved)
        throw new MusicGenerationNotDispatchedError('MUSIC_JOB_INPUT_EXPIRED')
      return saved
    },
    async verifyInput(input) {
      await access()
      const provider = await getProvider(input.providerId)
      const model = provider.capabilities.models.find(item => item.id === input.model)
      if (!model)
        throw new MusicGenerationNotDispatchedError('MUSIC_PROVIDER_MODEL_UNSUPPORTED')
      if (provider.doctor) {
        const diagnosis = await provider.doctor({ root })
        if (!diagnosis.supported || !diagnosis.ready)
          throw new MusicGenerationNotDispatchedError('MUSIC_PROVIDER_NOT_READY')
      }
    },
    async execute(input, context) {
      const provider = await getProvider(input.providerId)
      const runCall = async () => {
        try {
          return await provider.generate({
            root,
            model: input.model,
            usage: input.usage,
            brief: input.brief,
            format: input.format,
            idempotencyKey: context.idempotencyKey,
            ...(input.background !== undefined ? { background: input.background } : {}),
            signal: context.signal,
          })
        }
        catch (error) {
          mapProviderError(error)
        }
      }
      if (options.withProviderPermit)
        return await options.withProviderPermit(provider.id, context.signal, runCall)
      return await runCall()
    },
    async query(job, remoteJobId, signal) {
      const provider = await getProvider(job.providerId)
      if (!provider.query)
        return { status: 'unknown', errorCode: 'MUSIC_PROVIDER_QUERY_UNSUPPORTED' }
      return await provider.query(remoteJobId, { root, signal })
    },
    async cancelRemote(job, remoteJobId, signal) {
      const provider = await getProvider(job.providerId)
      if (!provider.cancel)
        return { cancelled: false }
      return await provider.cancel(remoteJobId, { root, signal })
    },
    async commitCandidate(job, candidate, context) {
      await access()
      const candidatePath = await realpath(resolve(root, candidate.path))
      if (!inside(root, candidatePath))
        fail('MUSIC_PROVIDER_PATH_INVALID')
      const bytes = new Uint8Array(await readFile(candidatePath))
      const actualSha = createHash('sha256').update(bytes).digest('hex')
      if (actualSha !== candidate.sha256 || bytes.byteLength !== candidate.bytes)
        fail('MUSIC_AUDIO_CHANGED')
      const snapshot = await authoring.read()
      const assetId = createAudioId('audio')
      const ext = candidate.format === 'wav' ? 'wav' : 'mp3'
      const assetPath = `audio/music/${assetId}.${ext}`
      const extra = context.input as EphemeralMusicInput | undefined
      const brief: AdvMusicBrief | undefined = extra?.brief
      const rights = extra?.rights
      const provider = await getProvider(job.providerId).catch(() => undefined)
      const music = createMusicMetadata({
        usage: job.usage,
        source: {
          type: 'provider-ai',
          tool: provider?.label ?? job.providerId,
          providerId: job.providerId,
          model: candidate.model || job.model,
          jobId: job.id,
          receiptId: context.receiptId,
          ...(candidate.interactionId ? { interactionId: candidate.interactionId } : {}),
        },
        ...(brief ? { brief } : {}),
        ...(rights ? { rights } : {}),
      })
      const asset: AdvAssetEntry = {
        id: assetId,
        type: 'audio',
        kind: 'bgm',
        path: assetPath,
        sha256: actualSha,
        bytes: bytes.byteLength,
        mimeType: candidate.mimeType,
        ...(candidate.durationSeconds ? { duration: candidate.durationSeconds } : {}),
        title: extra?.title?.trim() || brief?.summary.trim().slice(0, 80) || assetId,
        ...(rights?.license ? { license: rights.license } : {}),
        state: 'candidate',
        music: parseMusicMetadata(music),
      }
      const destPath = resolve(root, audioProjectMediaPath(snapshot.catalog, asset))
      if (!inside(root, destPath))
        fail('MUSIC_PROVIDER_PATH_INVALID')
      await withProjectWriteLock(root, async () => {
        const fresh = await authoring.read()
        if (fresh.revision !== snapshot.revision)
          fail('MUSIC_JOB_REVIEW_STALE')
        await mkdir(dirname(destPath), { recursive: true })
        await writeFile(destPath, bytes, { flag: 'wx', mode: 0o644 }).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST')
            throw error
        })
        const manifestPath = resolve(root, 'adv/assets.json')
        const rawManifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>
        if (Array.isArray(rawManifest.includes)) {
          if (fresh.catalog.assets.some(item => item.id === assetId))
            return
          const includes = rawManifest.includes.filter((item): item is string => typeof item === 'string')
          const targetInclude = includes.find(item => item === 'assets/audio.json' || item === 'assets/music.json') ?? 'assets/music.json'
          const fragmentPath = resolve(root, 'adv', targetInclude)
          if (!inside(root, fragmentPath))
            fail('MUSIC_PROVIDER_PATH_INVALID')
          let existingFragment: Record<string, unknown> = { schemaVersion: 2, assets: [] }
          try {
            existingFragment = JSON.parse(await readFile(fragmentPath, 'utf8')) as Record<string, unknown>
          }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
              throw error
          }
          const fragmentAssets = Array.isArray(existingFragment.assets) ? existingFragment.assets : []
          if (!fragmentAssets.some(item => item && typeof item === 'object' && (item as { id?: string }).id === assetId)) {
            await atomicProjectWrite(fragmentPath, `${JSON.stringify({ ...existingFragment, schemaVersion: 2, assets: [...fragmentAssets, asset] }, null, 2)}\n`)
          }
          if (!includes.includes(targetInclude)) {
            const updatedRoot = { ...rawManifest, includes: [...includes, targetInclude] }
            normalizeAdvAssetManifest({ ...updatedRoot, assets: [] })
            await atomicProjectWrite(manifestPath, `${JSON.stringify(updatedRoot, null, 2)}\n`)
          }
        }
        else {
          const existingAssets = Array.isArray(rawManifest.assets) ? rawManifest.assets : []
          if (!existingAssets.some(item => item && typeof item === 'object' && (item as { id?: string }).id === assetId)) {
            const updated = normalizeAdvAssetManifest({
              ...rawManifest,
              assets: [...existingAssets, asset],
            })
            await atomicProjectWrite(manifestPath, `${JSON.stringify(updated, null, 2)}\n`)
          }
        }
      })
      const mediaUrl = options.mediaUrlPrefix
        ? `${options.mediaUrlPrefix}/${encodeURIComponent(job.id)}/media/${encodeURIComponent(context.receiptId)}`
        : undefined
      return {
        assetId,
        assetPath,
        sha256: actualSha,
        bytes: bytes.byteLength,
        mimeType: candidate.mimeType,
        ...(candidate.durationSeconds === undefined ? {} : { durationSeconds: candidate.durationSeconds }),
        ...(candidate.sampleRate === undefined ? {} : { sampleRate: candidate.sampleRate }),
        receiptId: context.receiptId,
        ...(mediaUrl ? { mediaUrl } : {}),
      }
    },
  })

  async function read(): Promise<EditorMusicJobsSnapshot> {
    await access()
    const cfg = await configured()
    const doc = await store.read()
    const jobs = Object.values(doc.jobs)
      .filter(job => job.accountId === accountId && job.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const jobIds = new Set(jobs.map(job => job.id))
    const receipts = Object.values(doc.receipts)
      .filter(receipt => jobIds.has(receipt.jobId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return {
      configured: true,
      defaultProvider: cfg.defaultProvider,
      defaultModel: cfg.defaultModel,
      activeJobIds: [...active.keys()],
      providers: summarizeProviders(cfg),
      jobs,
      receipts,
    }
  }

  async function plan(input: EditorMusicJobsPlanInput): Promise<EditorMusicJobsReviewedPlan> {
    await access()
    validatePlanInput(input)
    const provider = await getProvider(input.providerId)
    const model = provider.capabilities.models.find(item => item.id === input.model)
    if (!model)
      fail('MUSIC_PROVIDER_MODEL_UNSUPPORTED')
    if (!model.formats.includes(input.format))
      fail('MUSIC_JOB_FORMAT_INVALID')
    // Validate brief/rights metadata early using shared pure-JS parser.
    const parsedMeta = parseMusicMetadata(createMusicMetadata({
      usage: input.usage,
      source: { type: 'provider-ai', tool: provider.label, providerId: provider.id, model: model.id },
      brief: input.brief,
      ...(input.rights ? { rights: input.rights } : {}),
    }))
    const snapshot = await authoring.read()
    const doc = await store.read()
    const planned = await planMusicGeneration({
      accountId,
      projectId,
      providerId: provider.id,
      model: model.id,
      usage: parsedMeta.usage,
      format: input.format,
      brief: parsedMeta.brief!,
      estimatedCost: model.estimatedCost,
      budget: input.budget,
      store: doc,
    })
    const planHash = await audioFingerprint({
      job: planned.job,
      snapshotRevision: snapshot.revision,
    })
    const reviewed: EditorMusicJobsReviewedPlan = {
      plan: planned.job,
      planHash,
      snapshotRevision: snapshot.revision,
      cacheHit: planned.cacheHit,
      ...(planned.existingAssetId ? { existingAssetId: planned.existingAssetId } : {}),
      ...(planned.existingReceiptId ? { existingReceiptId: planned.existingReceiptId } : {}),
    }
    const ephemeral: EphemeralMusicInput = {
      providerId: provider.id,
      model: model.id,
      usage: parsedMeta.usage,
      format: input.format,
      brief: parsedMeta.brief!,
      estimatedCost: model.estimatedCost,
      ...(input.rights ? { rights: parsedMeta.rights } : {}),
      ...(input.title ? { title: input.title } : {}),
      ...(input.background !== undefined ? { background: input.background } : {}),
    }
    // Prune expired plans
    const now = Date.now()
    for (const [key, item] of reviews) {
      if (item.expiresAt <= now)
        reviews.delete(key)
    }
    reviews.set(planned.job.id, { reviewed, input: ephemeral, expiresAt: now + REVIEW_TTL_MS })
    return reviewed
  }

  async function validateEnqueue(input: { planId: string, planHash: string }): Promise<EditorMusicJobsReviewedPlan> {
    await access()
    if (!fields(input, ['planId', 'planHash']) || typeof input.planId !== 'string' || typeof input.planHash !== 'string')
      fail('MUSIC_JOB_REVIEW_REQUIRED')
    const cached = reviews.get(input.planId)
    if (!cached || cached.expiresAt <= Date.now() || cached.reviewed.planHash !== input.planHash)
      fail('MUSIC_JOB_REVIEW_STALE')
    const snapshot = await authoring.read()
    if (snapshot.revision !== cached.reviewed.snapshotRevision)
      fail('MUSIC_JOB_REVIEW_STALE')
    return cached.reviewed
  }

  async function enqueue(input: { planId: string, planHash: string }): Promise<MusicGenerationJob> {
    const reviewed = await validateEnqueue(input)
    const cached = reviews.get(input.planId)!
    ephemeralInputs.set(reviewed.plan.id, cached.input)
    const stored = await store.mutate((draft) => {
      const existing = draft.jobs[reviewed.plan.id]
      if (existing)
        return existing
      draft.jobs[reviewed.plan.id] = structuredClone(reviewed.plan)
      return draft.jobs[reviewed.plan.id]!
    })
    reviews.delete(input.planId)
    return stored
  }

  async function command(input: { jobId: string, action: EditorMusicJobAction }): Promise<MusicGenerationJob> {
    await access()
    if (!fields(input, ['jobId', 'action']) || typeof input.jobId !== 'string' || !['run', 'cancel', 'resume', 'poll'].includes(input.action))
      fail('MUSIC_JOB_COMMAND_INVALID')
    if (input.action === 'cancel')
      return await runner.cancel(input.jobId)
    const inflight = active.get(input.jobId)
    if (inflight)
      return await inflight
    const operation = (
      input.action === 'run'
        ? runner.run(input.jobId)
        : input.action === 'poll'
          ? runner.poll(input.jobId)
          : runner.resume(input.jobId)
    ).finally(() => {
      active.delete(input.jobId)
    })
    active.set(input.jobId, operation)
    return await operation
  }

  async function receipts(jobId: string): Promise<{ job: MusicGenerationJob, receipts: MusicGenerationReceipt[] }> {
    await access()
    const doc = await store.read()
    const job = doc.jobs[jobId]
    if (!job || job.accountId !== accountId || job.projectId !== projectId)
      fail('MUSIC_JOB_NOT_FOUND')
    const list = Object.values(doc.receipts).filter(receipt => receipt.jobId === job.id)
    return { job, receipts: list }
  }

  async function readReceiptMedia(jobId: string, receiptId: string): Promise<{ bytes: Uint8Array, mimeType: string, sha256: string }> {
    const { receipts: list } = await receipts(jobId)
    const receipt = list.find(item => item.receiptId === receiptId)
    if (!receipt)
      fail('MUSIC_RECEIPT_NOT_FOUND')
    const snapshot = await authoring.read()
    const asset = snapshot.catalog.assets.find(item => item.id === receipt.assetId)
    if (!asset || asset.sha256 !== receipt.sha256)
      fail('MUSIC_AUDIO_CHANGED')
    const resolvedPath = audioProjectMediaPath(snapshot.catalog, asset)
    const absolutePath = await realpath(resolve(root, resolvedPath))
    const info = await stat(absolutePath)
    if (!inside(root, absolutePath) || !info.isFile())
      fail('MUSIC_RECEIPT_MEDIA_INVALID')
    const bytes = new Uint8Array(await readFile(absolutePath))
    const actualSha = createHash('sha256').update(bytes).digest('hex')
    if (actualSha !== receipt.sha256 || bytes.byteLength !== receipt.bytes)
      fail('MUSIC_AUDIO_CHANGED')
    return { bytes, mimeType: receipt.mimeType, sha256: actualSha }
  }

  async function close() {
    closed = true
    await Promise.allSettled([...active.values()])
    reviews.clear()
    ephemeralInputs.clear()
  }

  return {
    read,
    plan,
    enqueue,
    command,
    validateEnqueue,
    receipts,
    readReceiptMedia,
    close,
  }
}

export { canonicalAudioJson }
