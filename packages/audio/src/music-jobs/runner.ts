import type { AdvMusicCandidate } from '@advjs/types'
import type {
  MusicGenerationJob,
  MusicGenerationReceipt,
  MusicGenerationResolvedInput,
  MusicGenerationRunnerOptions,
  StoredMusicCandidate,
} from './contracts'
import { createAudioId } from '../ids'
import { MusicGenerationNotDispatchedError, MusicProviderUncertainError } from './contracts'
import { musicGenerationInputFingerprint } from './planner'

function safeErrorCode(error: unknown, fallback = 'MUSIC_JOB_FAILED'): string {
  if (error instanceof MusicGenerationNotDispatchedError || error instanceof MusicProviderUncertainError)
    return /^[A-Z][A-Z0-9_]{0,79}$/u.test(error.code) ? error.code : fallback
  const match = error instanceof Error ? error.message.match(/^([A-Z][A-Z0-9_]{0,79})(?::|$)/u)?.[1] : undefined
  return match ?? fallback
}

function toStoredCandidate(candidate: AdvMusicCandidate): StoredMusicCandidate {
  const { inputFingerprint: _fp, ...stored } = candidate
  return stored
}

/**
 * Coordinates durable music job transitions with strict billing safety:
 * - Reservations are made before dispatch.
 * - Pre-dispatch errors release reservations and mark `failed`.
 * - Post-dispatch uncertain errors mark `unknown`, retain reservations, and refuse silent retry.
 * - Explicit `poll`/`resume` may reconcile an `unknown` or `running` job using `remoteJobId` only.
 */
export function createMusicGenerationRunner(options: MusicGenerationRunnerOptions) {
  const now = options.now ?? (() => Date.now())
  const controllers = new Map<string, AbortController>()

  async function commit(jobId: string, candidate: AdvMusicCandidate, input?: MusicGenerationResolvedInput): Promise<MusicGenerationJob> {
    const job = (await options.store.read()).jobs[jobId]
    if (!job)
      throw new Error('MUSIC_JOB_NOT_FOUND')
    const receiptId = `rcpt_${createAudioId('job').slice(4)}`
    const createdAt = new Date(now()).toISOString()
    const committed = await options.commitCandidate(job, candidate, { input, receiptId, createdAt })
    const receipt: MusicGenerationReceipt = {
      receiptId: committed.receiptId,
      jobId: job.id,
      providerId: job.providerId,
      model: candidate.model || job.model,
      ...(candidate.interactionId ? { interactionId: candidate.interactionId } : {}),
      inputFingerprint: job.inputFingerprint,
      assetId: committed.assetId,
      assetPath: committed.assetPath,
      sha256: committed.sha256,
      bytes: committed.bytes,
      mimeType: committed.mimeType,
      ...(committed.durationSeconds === undefined ? {} : { durationSeconds: committed.durationSeconds }),
      ...(committed.sampleRate === undefined ? {} : { sampleRate: committed.sampleRate }),
      estimatedCost: job.estimatedCost ? { ...job.estimatedCost } : null,
      createdAt,
      ...(committed.mediaUrl ? { mediaUrl: committed.mediaUrl } : {}),
    }
    return await options.store.mutate((draft) => {
      const current = draft.jobs[jobId]
      if (!current)
        throw new Error('MUSIC_JOB_NOT_FOUND')
      const ts = new Date(now()).toISOString()
      current.status = 'committed'
      current.assetId = receipt.assetId
      current.receiptId = receipt.receiptId
      current.sha256 = receipt.sha256
      current.updatedAt = ts
      delete current.errorCode
      draft.receipts[receipt.receiptId] = receipt
      const idemp = draft.idempotency[current.idempotencyKey]
      if (idemp) {
        idemp.status = 'committed'
        idemp.candidate = toStoredCandidate(candidate)
        idemp.receipt = receipt
        idemp.updatedAt = ts
        delete idemp.errorCode
      }
      return current
    })
  }

  async function run(jobId: string): Promise<MusicGenerationJob> {
    const initial = (await options.store.read()).jobs[jobId]
    if (!initial)
      throw new Error('MUSIC_JOB_NOT_FOUND')
    if (initial.status === 'committed' || initial.status === 'cancelled')
      return initial
    if (initial.status === 'unknown')
      throw new Error('MUSIC_JOB_UNKNOWN_REQUIRES_RECONCILE: Poll or reconcile the uncertain charged job instead of retrying')
    if (initial.status === 'running')
      return await poll(jobId)
    if (initial.status === 'generated') {
      const stored = (await options.store.read()).idempotency[initial.idempotencyKey]?.candidate
      if (!stored)
        throw new Error('MUSIC_JOB_CANDIDATE_MISSING')
      return await commit(jobId, { ...stored, inputFingerprint: initial.inputFingerprint })
    }

    // Check durable idempotency before reserving or dispatching.
    const existing = (await options.store.read()).idempotency[initial.idempotencyKey]
    if (existing) {
      if (existing.status === 'committed' && existing.receipt) {
        return await options.store.mutate((draft) => {
          const current = draft.jobs[jobId]!
          current.status = 'committed'
          current.assetId = existing.receipt!.assetId
          current.receiptId = existing.receipt!.receiptId
          current.sha256 = existing.receipt!.sha256
          current.updatedAt = new Date(now()).toISOString()
          return current
        })
      }
      if (existing.status === 'unknown' || existing.status === 'running') {
        throw new Error('MUSIC_JOB_UNKNOWN_REQUIRES_RECONCILE: An in-flight or uncertain request already exists for this input')
      }
      if (existing.status === 'generated' && existing.candidate) {
        return await commit(jobId, { ...existing.candidate, inputFingerprint: initial.inputFingerprint })
      }
    }

    let input: MusicGenerationResolvedInput
    try {
      input = await options.resolve(initial)
      const actualFingerprint = await musicGenerationInputFingerprint(input)
      if (actualFingerprint !== initial.inputFingerprint)
        throw new MusicGenerationNotDispatchedError('MUSIC_JOB_INPUT_STALE')
      await options.verifyInput?.(input, initial)
    }
    catch (error) {
      const code = safeErrorCode(error, 'MUSIC_JOB_INPUT_INVALID')
      return await options.store.mutate((draft) => {
        const current = draft.jobs[jobId]!
        current.status = 'failed'
        current.errorCode = code
        current.updatedAt = new Date(now()).toISOString()
        return current
      })
    }

    // Reserve budget and claim idempotency atomically before dispatching HTTP.
    const claimed = await options.store.mutate((draft) => {
      const current = draft.jobs[jobId]
      if (!current)
        throw new Error('MUSIC_JOB_NOT_FOUND')
      if (current.cancelled || current.status === 'cancelled')
        return { proceed: false as const, job: current }
      if (current.status === 'unknown')
        throw new Error('MUSIC_JOB_UNKNOWN_REQUIRES_RECONCILE')
      const prior = draft.idempotency[current.idempotencyKey]
      if (prior && (prior.status === 'running' || prior.status === 'unknown'))
        throw new Error('MUSIC_JOB_UNKNOWN_REQUIRES_RECONCILE')
      const ts = new Date(now()).toISOString()
      current.status = 'running'
      current.attempts += 1
      current.chargedCostMicros = current.estimatedCost?.amountMicros ?? 0
      current.updatedAt = ts
      delete current.errorCode
      draft.idempotency[current.idempotencyKey] = {
        key: current.idempotencyKey,
        accountId: current.accountId,
        projectId: current.projectId,
        inputFingerprint: current.inputFingerprint,
        ownerJobId: current.id,
        status: 'running',
        createdAt: prior?.createdAt ?? ts,
        updatedAt: ts,
        expiresAt: current.expiresAt,
      }
      return { proceed: true as const, job: current }
    })

    if (!claimed.proceed)
      return claimed.job

    const controller = new AbortController()
    controllers.set(jobId, controller)
    let dispatched: Awaited<ReturnType<typeof options.execute>>
    try {
      dispatched = await options.execute(input, {
        job: claimed.job,
        idempotencyKey: claimed.job.idempotencyKey,
        signal: controller.signal,
      })
    }
    catch (error) {
      if (error instanceof MusicGenerationNotDispatchedError) {
        const code = safeErrorCode(error)
        return await options.store.mutate((draft) => {
          const current = draft.jobs[jobId]!
          current.status = current.cancelled ? 'cancelled' : 'failed'
          current.chargedCostMicros = 0
          current.errorCode = code
          current.updatedAt = new Date(now()).toISOString()
          const idemp = draft.idempotency[current.idempotencyKey]
          if (idemp && idemp.ownerJobId === jobId) {
            idemp.status = 'failed'
            idemp.errorCode = code
            idemp.updatedAt = current.updatedAt
          }
          return current
        })
      }
      // Post-dispatch error: retain chargedCostMicros reservation and forbid silent retry.
      const code = safeErrorCode(error, 'MUSIC_PROVIDER_RESULT_UNCERTAIN')
      return await options.store.mutate((draft) => {
        const current = draft.jobs[jobId]!
        current.status = 'unknown'
        current.errorCode = code
        current.updatedAt = new Date(now()).toISOString()
        const idemp = draft.idempotency[current.idempotencyKey]
        if (idemp && idemp.ownerJobId === jobId) {
          idemp.status = 'unknown'
          idemp.errorCode = code
          idemp.updatedAt = current.updatedAt
        }
        return current
      })
    }
    finally {
      controllers.delete(jobId)
    }

    if (dispatched.status === 'running') {
      return await options.store.mutate((draft) => {
        const current = draft.jobs[jobId]!
        current.status = current.cancelled ? 'cancelled' : 'running'
        current.remoteJobId = dispatched.remoteJobId
        current.updatedAt = new Date(now()).toISOString()
        const idemp = draft.idempotency[current.idempotencyKey]
        if (idemp && idemp.ownerJobId === jobId) {
          idemp.status = 'running'
          idemp.remoteJobId = dispatched.remoteJobId
          idemp.updatedAt = current.updatedAt
        }
        return current
      })
    }

    const saved = await options.store.mutate((draft) => {
      const current = draft.jobs[jobId]!
      const ts = new Date(now()).toISOString()
      current.status = 'generated'
      if (dispatched.remoteJobId)
        current.remoteJobId = dispatched.remoteJobId
      current.updatedAt = ts
      const idemp = draft.idempotency[current.idempotencyKey]
      if (idemp && idemp.ownerJobId === jobId) {
        idemp.status = 'generated'
        idemp.candidate = toStoredCandidate(dispatched.candidate)
        if (dispatched.remoteJobId)
          idemp.remoteJobId = dispatched.remoteJobId
        idemp.updatedAt = ts
      }
      return current
    })
    if (saved.cancelled)
      return saved
    return await commit(jobId, dispatched.candidate, input)
  }

  async function poll(jobId: string): Promise<MusicGenerationJob> {
    const job = (await options.store.read()).jobs[jobId]
    if (!job)
      throw new Error('MUSIC_JOB_NOT_FOUND')
    if (job.status === 'committed' || job.status === 'cancelled' || job.status === 'failed')
      return job
    if (job.status === 'generated') {
      const stored = (await options.store.read()).idempotency[job.idempotencyKey]?.candidate
      if (!stored)
        throw new Error('MUSIC_JOB_CANDIDATE_MISSING')
      return await commit(jobId, { ...stored, inputFingerprint: job.inputFingerprint })
    }
    if (!job.remoteJobId || !options.query)
      return job

    const result = await options.query(job, job.remoteJobId)
    if (result.status === 'running' || result.status === 'unknown') {
      const nextStatus: 'running' | 'unknown' = result.status
      return await options.store.mutate((draft) => {
        const current = draft.jobs[jobId]!
        current.status = nextStatus
        if (result.errorCode)
          current.errorCode = result.errorCode
        current.updatedAt = new Date(now()).toISOString()
        const idemp = draft.idempotency[current.idempotencyKey]
        if (idemp && idemp.ownerJobId === jobId) {
          idemp.status = nextStatus
          idemp.updatedAt = current.updatedAt
        }
        return current
      })
    }
    if (result.status !== 'completed') {
      return await options.store.mutate((draft) => {
        const current = draft.jobs[jobId]!
        current.status = result.status === 'cancelled' ? 'cancelled' : 'failed'
        current.chargedCostMicros = 0
        if (result.errorCode)
          current.errorCode = result.errorCode
        current.updatedAt = new Date(now()).toISOString()
        const idemp = draft.idempotency[current.idempotencyKey]
        if (idemp && idemp.ownerJobId === jobId) {
          idemp.status = 'failed'
          if (result.errorCode)
            idemp.errorCode = result.errorCode
          idemp.updatedAt = current.updatedAt
        }
        return current
      })
    }

    // Completed
    const completedCandidate = result.candidate
    await options.store.mutate((draft) => {
      const current = draft.jobs[jobId]!
      const ts = new Date(now()).toISOString()
      current.status = 'generated'
      current.updatedAt = ts
      const idemp = draft.idempotency[current.idempotencyKey]
      if (idemp && idemp.ownerJobId === jobId) {
        idemp.status = 'generated'
        idemp.candidate = toStoredCandidate(completedCandidate)
        idemp.updatedAt = ts
      }
    })
    let input: MusicGenerationResolvedInput | undefined
    try {
      input = await options.resolve(job)
    }
    catch {
      // Allow committing already-generated immutable bytes even if ephemeral brief expired.
    }
    return await commit(jobId, completedCandidate, input)
  }

  async function resume(jobId: string): Promise<MusicGenerationJob> {
    const job = (await options.store.read()).jobs[jobId]
    if (!job)
      throw new Error('MUSIC_JOB_NOT_FOUND')
    if (job.status === 'queued')
      return await run(jobId)
    if (job.status === 'running' || job.status === 'unknown' || job.status === 'generated')
      return await poll(jobId)
    return job
  }

  async function cancel(jobId: string): Promise<MusicGenerationJob> {
    const current = await options.store.mutate((draft) => {
      const job = draft.jobs[jobId]
      if (!job)
        throw new Error('MUSIC_JOB_NOT_FOUND')
      if (job.status === 'committed')
        return job
      job.cancelled = true
      job.updatedAt = new Date(now()).toISOString()
      if (job.status === 'queued') {
        job.status = 'cancelled'
        job.chargedCostMicros = 0
      }
      return job
    })
    controllers.get(jobId)?.abort()
    if (current.remoteJobId && options.cancelRemote && current.status !== 'committed') {
      await options.cancelRemote(current, current.remoteJobId).catch(() => ({ cancelled: false }))
    }
    return current
  }

  return { run, poll, resume, cancel }
}
