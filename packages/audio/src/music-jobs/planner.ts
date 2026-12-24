import type { AdvMusicBrief, AdvMusicGenerationFormat, AdvMusicUsage } from '@advjs/types'
import type { AudioGenerationCost } from '../jobs/contracts'
import type { MusicGenerationBudget, MusicGenerationJob, MusicGenerationStoreDocument } from './contracts'
import { musicUsages } from '@advjs/assets'
import { audioFingerprint } from '../fingerprint'
import { createAudioId } from '../ids'
import { validateAudioGenerationCost } from '../jobs/planner'

export function validateMusicGenerationBudget(budget: MusicGenerationBudget) {
  if (!Number.isSafeInteger(budget.maxTracks) || budget.maxTracks < 1 || budget.maxTracks > 10 || typeof budget.allowUnknownCost !== 'boolean')
    throw new Error('MUSIC_JOB_BUDGET_INVALID: Track limit and unknown-cost decision must be explicitly reviewed')
  if (budget.maxCost)
    validateAudioGenerationCost(budget.maxCost)
}

export async function musicBriefHash(brief: AdvMusicBrief): Promise<string> {
  return await audioFingerprint({
    summary: brief.summary.trim(),
    ...(brief.mood?.trim() ? { mood: brief.mood.trim() } : {}),
    ...(brief.style?.trim() ? { style: brief.style.trim() } : {}),
    ...(brief.durationSeconds === undefined ? {} : { durationSeconds: brief.durationSeconds }),
    ...(brief.tempoBpm === undefined ? {} : { tempoBpm: brief.tempoBpm }),
    ...(brief.instrumental === undefined ? {} : { instrumental: brief.instrumental }),
    ...(brief.loopIntent === undefined ? {} : { loopIntent: brief.loopIntent }),
    ...(brief.notes?.trim() ? { notes: brief.notes.trim() } : {}),
  })
}

export async function musicGenerationInputFingerprint(input: {
  providerId: string
  model: string
  usage: AdvMusicUsage
  format: AdvMusicGenerationFormat
  brief: AdvMusicBrief
}): Promise<string> {
  const hash = await musicBriefHash(input.brief)
  return await audioFingerprint({
    providerId: input.providerId.trim(),
    model: input.model.trim(),
    usage: input.usage,
    format: input.format,
    briefHash: hash,
  })
}

export interface PlanMusicGenerationResult {
  job: MusicGenerationJob
  cacheHit: boolean
  existingAssetId?: string
  existingReceiptId?: string
}

/** Build an immutable reviewed job without storing prompt prose, lyrics, or credentials. */
export async function planMusicGeneration(input: {
  accountId: string
  projectId: string
  providerId: string
  model: string
  usage: AdvMusicUsage
  format: AdvMusicGenerationFormat
  brief: AdvMusicBrief
  estimatedCost: AudioGenerationCost | null
  budget: MusicGenerationBudget
  store?: MusicGenerationStoreDocument
  now?: number
  retentionDays?: number
}): Promise<PlanMusicGenerationResult> {
  validateMusicGenerationBudget(input.budget)
  if (!input.accountId.trim() || !input.projectId.trim())
    throw new Error('MUSIC_JOB_SCOPE_INVALID: Account and project scope are required')
  if (!input.providerId.trim() || !input.model.trim())
    throw new Error('MUSIC_JOB_PROVIDER_INVALID: Provider and model are required')
  if (!musicUsages.includes(input.usage))
    throw new Error('MUSIC_JOB_USAGE_INVALID: Unknown musical usage')
  if (input.format !== 'mp3' && input.format !== 'wav')
    throw new Error('MUSIC_JOB_FORMAT_INVALID: Format must be mp3 or wav')
  if (!input.brief?.summary?.trim())
    throw new Error('MUSIC_JOB_BRIEF_REQUIRED: A music brief summary is required')
  if (input.estimatedCost !== null)
    validateAudioGenerationCost(input.estimatedCost)
  const retentionDays = input.retentionDays ?? 30
  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 3650)
    throw new Error('MUSIC_JOB_RETENTION_INVALID: Recoverable idempotency must be retained for at least 30 days')

  const briefHash = await musicBriefHash(input.brief)
  const inputFingerprint = await musicGenerationInputFingerprint(input)
  const idempotencyKey = await audioFingerprint({
    accountId: input.accountId,
    projectId: input.projectId,
    inputFingerprint,
  })
  const cached = input.store?.idempotency[idempotencyKey]
  const isCacheHit = Boolean(cached && cached.status === 'committed' && cached.receipt)

  if (!isCacheHit) {
    if (input.estimatedCost === null) {
      if (!input.budget.allowUnknownCost || input.budget.maxCost)
        throw new Error('MUSIC_JOB_UNKNOWN_COST: Unknown provider cost requires explicit review without an unenforceable cost cap')
    }
    else if (input.budget.maxCost) {
      if (input.estimatedCost.currency !== input.budget.maxCost.currency || input.estimatedCost.amountMicros > input.budget.maxCost.amountMicros)
        throw new Error('MUSIC_JOB_COST_LIMIT: The reviewed plan exceeds its cost budget')
    }
  }

  const now = input.now ?? Date.now()
  const createdAt = new Date(now).toISOString()
  const expiresAt = new Date(now + retentionDays * 86_400_000).toISOString()
  const job: MusicGenerationJob = {
    schemaVersion: 1,
    id: createAudioId('job'),
    accountId: input.accountId,
    projectId: input.projectId,
    providerId: input.providerId,
    model: input.model,
    usage: input.usage,
    format: input.format,
    createdAt,
    updatedAt: createdAt,
    expiresAt,
    retentionDays,
    budget: {
      maxTracks: input.budget.maxTracks,
      allowUnknownCost: input.budget.allowUnknownCost,
      ...(input.budget.maxCost ? { maxCost: { ...input.budget.maxCost } } : {}),
    },
    inputFingerprint,
    idempotencyKey,
    briefHash,
    estimatedCost: input.estimatedCost ? { ...input.estimatedCost } : null,
    chargedCostMicros: 0,
    status: isCacheHit ? 'committed' : 'queued',
    attempts: 0,
    cancelled: false,
    ...(isCacheHit && cached?.receipt
      ? {
          assetId: cached.receipt.assetId,
          receiptId: cached.receipt.receiptId,
          sha256: cached.receipt.sha256,
        }
      : {}),
  }

  return {
    job,
    cacheHit: isCacheHit,
    ...(isCacheHit && cached?.receipt
      ? { existingAssetId: cached.receipt.assetId, existingReceiptId: cached.receipt.receiptId }
      : {}),
  }
}
