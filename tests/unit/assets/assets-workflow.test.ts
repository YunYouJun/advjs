import {
  acceptAdvAssetGenerationCandidate,
  addAdvAssetGenerationCandidate,
  cancelAdvAssetGenerationTask,
  compareAdvAssetGenerationCandidates,
  createAdvAssetGenerationReceipt,
  createAdvAssetGenerationTask,
  createAdvExpressionBatchTasks,
  markAdvAssetGenerationFailed,
  markAdvAssetGenerationRunning,
  markAdvAssetGenerationUnknown,
  registerAdvAssetGenerationTask,
  rejectAdvAssetGenerationCandidate,
  validateAdvAssetGenerationTask,
} from '@advjs/assets'
import { describe, expect, it } from 'vitest'

const createdAt = '2026-08-13T08:00:00.000Z'
const generatedAt = '2026-08-13T08:01:00.000Z'

function plannedTask() {
  return createAdvAssetGenerationTask({
    id: '20260813-library-a1b2c3d4',
    projectId: 'example',
    sceneId: 'library',
    prompt: 'A quiet library at dusk',
    width: 1536,
    height: 864,
    createdAt,
  })
}

function generatedTask() {
  return addAdvAssetGenerationCandidate(plannedTask(), {
    id: 'candidate-1',
    path: '.adv/generated/tasks/20260813-library-a1b2c3d4/candidates/candidate-1.webp',
    sha256: 'a'.repeat(64),
    bytes: 1024,
    mimeType: 'image/webp',
    width: 1536,
    height: 864,
    executor: { id: 'codex-imagegen', model: 'imagegen-built-in' },
    createdAt: generatedAt,
  })
}

describe('asset generation workflow', () => {
  it('keeps generated candidates separate until explicit acceptance and registration', () => {
    const generated = generatedTask()
    expect(generated.status).toBe('generated')

    const accepted = acceptAdvAssetGenerationCandidate(generated, 'candidate-1', '2026-08-13T08:02:00.000Z')
    const registered = registerAdvAssetGenerationTask(accepted, {
      assetPath: 'adv/assets/backgrounds/library.aaaaaaaaaaaa.webp',
      manifestPath: 'adv/assets.json',
      scenePath: 'adv/scenes/library.md',
      receiptPath: 'adv/generations/20260813-library-a1b2c3d4.json',
      registeredAt: '2026-08-13T08:03:00.000Z',
    })
    const receipt = createAdvAssetGenerationReceipt(registered)

    expect(registered.status).toBe('registered')
    expect(receipt.assetId).toBe('background/library')
    expect(receipt.candidate.sha256).toBe('a'.repeat(64))
    expect(receipt.registration.assetPath).toContain('library.aaaaaaaaaaaa.webp')
  })

  it('allows rejection followed by another candidate without formal registration', () => {
    const rejected = rejectAdvAssetGenerationCandidate(
      generatedTask(),
      'candidate-1',
      '2026-08-13T08:02:00.000Z',
      'identity drift',
    )
    const retried = addAdvAssetGenerationCandidate(rejected, {
      id: 'candidate-2',
      path: '.adv/generated/tasks/20260813-library-a1b2c3d4/candidates/candidate-2.png',
      sha256: 'b'.repeat(64),
      bytes: 2048,
      mimeType: 'image/png',
      width: 1536,
      height: 864,
      executor: { id: 'other-provider' },
      createdAt: '2026-08-13T08:03:00.000Z',
    })

    expect(retried.registration).toBeUndefined()
    expect(retried.candidates.map(item => item.status)).toEqual(['rejected', 'generated'])
  })

  it('rejects paths outside the owning task directory', () => {
    expect(() => addAdvAssetGenerationCandidate(plannedTask(), {
      id: 'candidate-1',
      path: '.adv/generated/tasks/other/candidates/candidate-1.webp',
      sha256: 'a'.repeat(64),
      bytes: 1024,
      mimeType: 'image/webp',
      width: 1536,
      height: 864,
      executor: { id: 'codex-imagegen' },
      createdAt: generatedAt,
    })).toThrow('candidate path must be owned by task')
  })

  it('rejects tampered cross-field task states', () => {
    const generated = generatedTask()
    const acceptedCandidate = {
      ...generated.candidates[0],
      status: 'accepted' as const,
      reviewedAt: '2026-08-13T08:02:00.000Z',
    }

    expect(() => validateAdvAssetGenerationTask({
      ...generated,
      candidates: [acceptedCandidate, { ...acceptedCandidate, id: 'candidate-2' }],
      status: 'accepted',
    })).toThrow('must not contain multiple accepted candidates')
    expect(() => validateAdvAssetGenerationTask({
      ...generated,
      candidates: [acceptedCandidate],
      status: 'registered',
    })).toThrow('must declare registration metadata')
    expect(() => validateAdvAssetGenerationTask({
      ...generated,
      candidates: [{ ...generated.candidates[0], reviewedAt: '2026-08-13T08:02:00.000Z' }],
    })).toThrow('must not contain review metadata')
  })

  it('supports cg, expression batches, reference images, budget/unknown/cancel states, and comparison', () => {
    const referenceImages = [{ path: 'adv/assets/characters/hero/base.webp', sha256: 'c'.repeat(64), role: 'identity' as const }]
    const cg = createAdvAssetGenerationTask({
      id: 'cg-star',
      projectId: 'example',
      kind: 'cg',
      cgId: 'star-reveal',
      prompt: 'Hero holding a glowing star under night sky',
      width: 1536,
      height: 864,
      createdAt,
      referenceImages,
      budget: { maxCandidates: 2, maxCostMicros: 500_000, allowUnknownCost: false },
    })
    expect(cg.assetId).toBe('cg/star-reveal')
    expect(cg.chargeState).toBe('unbilled')
    expect(cg.inputFingerprint).toMatch(/^fnv1a64:[a-f0-9]{16}$/u)

    expect(() => markAdvAssetGenerationRunning(cg, generatedAt)).toThrow('requires an estimated cost')
    expect(() => markAdvAssetGenerationRunning(cg, generatedAt, { estimatedCostMicros: -1 })).toThrow('non-negative integer')
    expect(() => markAdvAssetGenerationRunning(cg, generatedAt, { estimatedCostMicros: Number.NaN })).toThrow('non-negative integer')
    expect(() => markAdvAssetGenerationRunning(cg, generatedAt, { estimatedCostMicros: 1.5 })).toThrow('non-negative integer')
    expect(() => markAdvAssetGenerationRunning(cg, generatedAt, { estimatedCostMicros: 900_000 })).toThrow('exceeds budget.maxCostMicros')

    const running = markAdvAssetGenerationRunning(cg, generatedAt, { estimatedCostMicros: 200_000, remoteJobId: 'job-1' })
    expect(running.status).toBe('running')
    expect(running.chargeState).toBe('reserved')
    expect(running.spentCostMicros).toBe(200_000)
    expect(() => markAdvAssetGenerationRunning(running, '2026-08-13T08:01:30.000Z', { estimatedCostMicros: 100_000 })).toThrow('already running')

    const cancelledReserved = cancelAdvAssetGenerationTask(running, '2026-08-13T08:01:45.000Z', 'cancelled without refund proof')
    expect(cancelledReserved.chargeState).toBe('unknown')
    const cancelledRefunded = cancelAdvAssetGenerationTask(running, '2026-08-13T08:01:45.000Z', 'confirmed refund', { chargeRefunded: true })
    expect(cancelledRefunded.chargeState).toBe('refunded')
    expect(cancelledRefunded.spentCostMicros).toBe(0)

    const unknown = markAdvAssetGenerationUnknown(running, '2026-08-13T08:02:00.000Z', { errorCode: 'TIMEOUT' })
    expect(unknown.status).toBe('unknown')
    expect(unknown.chargeState).toBe('unknown')
    expect(() => markAdvAssetGenerationRunning(unknown, '2026-08-13T08:03:00.000Z', { estimatedCostMicros: 200_000 })).toThrow('ADV_ASSET_WORKFLOW_UNKNOWN_CHARGE')

    const withCandidate = addAdvAssetGenerationCandidate(unknown, {
      id: 'c1',
      path: '.adv/generated/tasks/cg-star/candidates/c1.webp',
      sha256: 'd'.repeat(64),
      bytes: 4096,
      mimeType: 'image/webp',
      width: 1536,
      height: 864,
      executor: { id: 'provider-x', model: 'img-v2' },
      createdAt: '2026-08-13T08:04:00.000Z',
    })
    expect(withCandidate.chargeState).toBe('settled')
    expect(() => markAdvAssetGenerationRunning(withCandidate, '2026-08-13T08:04:30.000Z', { estimatedCostMicros: 400_000 })).toThrow('plus spent (200000)')
    const withSecond = addAdvAssetGenerationCandidate(withCandidate, {
      id: 'c2',
      path: '.adv/generated/tasks/cg-star/candidates/c2.webp',
      sha256: 'e'.repeat(64),
      bytes: 2048,
      mimeType: 'image/webp',
      width: 1024,
      height: 1024,
      executor: { id: 'provider-x', model: 'img-v2' },
      createdAt: '2026-08-13T08:05:00.000Z',
    })
    expect(() => markAdvAssetGenerationRunning(withSecond, '2026-08-13T08:06:00.000Z', { estimatedCostMicros: 100_000 })).toThrow('maxCandidates')

    const comparison = compareAdvAssetGenerationCandidates(withSecond)
    expect(comparison.candidateCount).toBe(2)
    expect(comparison.candidates[0]).toMatchObject({ id: 'c1', matchesTargetSize: true, aspectRatioDelta: 0 })
    expect(comparison.candidates[1]).toMatchObject({ id: 'c2', matchesTargetSize: false })
    expect(comparison.candidates[1].aspectRatioDelta).toBeGreaterThan(0.5)

    const failed = markAdvAssetGenerationFailed(running, '2026-08-13T08:02:00.000Z', 'PROVIDER_500', { releaseCharge: true })
    expect(failed.chargeState).toBe('refunded')

    // Reject/accept must be blocked while a job is running or has an unresolved reserved charge.
    const rerunning = markAdvAssetGenerationRunning(withCandidate, '2026-08-13T08:04:40.000Z', { estimatedCostMicros: 100_000, remoteJobId: 'job-2' })
    expect(() => rejectAdvAssetGenerationCandidate(rerunning, 'c1', '2026-08-13T08:04:45.000Z', 'too early')).toThrow('active or unresolved job')
    expect(() => acceptAdvAssetGenerationCandidate(rerunning, 'c1', '2026-08-13T08:04:45.000Z')).toThrow('active or unresolved job')

    const failedUnreleased = markAdvAssetGenerationFailed(rerunning, '2026-08-13T08:04:50.000Z', 'PROVIDER_503')
    expect(failedUnreleased.chargeState).toBe('reserved')
    expect(() => markAdvAssetGenerationRunning(failedUnreleased, '2026-08-13T08:04:55.000Z', { estimatedCostMicros: 50_000 })).toThrow('ADV_ASSET_WORKFLOW_UNKNOWN_CHARGE')
    const reconciledFailed = markAdvAssetGenerationFailed(failedUnreleased, '2026-08-13T08:04:56.000Z', 'PROVIDER_503', { releaseCharge: true })
    expect(reconciledFailed.chargeState).toBe('refunded')
    expect(reconciledFailed.spentCostMicros).toBe(200_000)

    // Unknown-price retry must not inherit or refund a previous reservation's cost.
    const allowUnknown = createAdvAssetGenerationTask({
      id: 'cg-unknown-cost',
      projectId: 'example',
      kind: 'cg',
      cgId: 'star-reveal-2',
      prompt: 'Starry sky sequel',
      width: 1536,
      height: 864,
      createdAt,
      budget: { maxCandidates: 3, maxCostMicros: 500_000, allowUnknownCost: true },
    })
    const firstPaid = markAdvAssetGenerationRunning(allowUnknown, '2026-08-13T08:01:00.000Z', { estimatedCostMicros: 200_000, remoteJobId: 'p1' })
    const firstDone = addAdvAssetGenerationCandidate(firstPaid, {
      id: 'u1',
      path: '.adv/generated/tasks/cg-unknown-cost/candidates/u1.webp',
      sha256: 'f'.repeat(64),
      bytes: 1024,
      mimeType: 'image/webp',
      width: 1536,
      height: 864,
      executor: { id: 'provider-x' },
      createdAt: '2026-08-13T08:02:00.000Z',
    })
    const unknownRetry = markAdvAssetGenerationRunning(firstDone, '2026-08-13T08:03:00.000Z', { remoteJobId: 'p2' })
    expect(unknownRetry.reservedCostMicros).toBeUndefined()
    const unknownRetryFailed = markAdvAssetGenerationFailed(unknownRetry, '2026-08-13T08:04:00.000Z', 'ERR', { releaseCharge: true })
    expect(unknownRetryFailed.spentCostMicros).toBe(200_000)

    const cancelledUnknown = cancelAdvAssetGenerationTask(unknown, '2026-08-13T08:02:30.000Z', 'user cancelled')
    expect(cancelledUnknown.status).toBe('cancelled')
    expect(cancelledUnknown.chargeState).toBe('unknown')

    const batch = createAdvExpressionBatchTasks({
      projectId: 'example',
      batchId: 'hero-b1',
      characterId: 'hero',
      basePrompt: 'anime girl navy blazer',
      expressions: ['happy', { expression: 'sad', prompt: 'teary eyes' }],
      width: 1024,
      height: 1536,
      createdAt,
      referenceImages,
    })
    expect(batch).toHaveLength(2)
    expect(batch[0]).toMatchObject({ id: 'hero-b1-happy', kind: 'expression', batchId: 'hero-b1', assetId: 'character/hero/happy' })
    expect(batch[1].prompt).toContain('teary eyes')
  })
})
