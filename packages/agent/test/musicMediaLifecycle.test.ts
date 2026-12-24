import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  evaluateJointAuthority,
  evaluateMediaCandidateReuse,
  planMediaCandidateUndo,
  prepareAuthoringMediaCandidate,
  verifyMediaCandidateIntegrity,
} from '../src/media'

const wavBytes = new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69])
const wavSha = createHash('sha256').update(wavBytes).digest('hex')
const assetId = 'audio_019d137e-7abc-7000-8000-000000000101'

function makeProject() {
  return {
    'adv.config.json': JSON.stringify({ id: 'music-agent', format: 'adv-md', root: 'adv' }),
    'adv/assets.json': JSON.stringify({
      schemaVersion: 2,
      id: 'music-assets',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [],
    }),
    'adv/chapters/ch1.adv.md': '# Chapter 1\n\nAlice: Hello.\n',
    'adv/chapters/ch2.adv.md': '# Chapter 2\n\nBob: Still here.\n',
  }
}

function makeMusicAsset(overrides: Record<string, unknown> = {}) {
  return {
    id: assetId,
    type: 'audio',
    kind: 'bgm',
    path: `audio/music/${assetId}.wav`,
    sha256: wavSha,
    bytes: wavBytes.byteLength,
    mimeType: 'audio/wav',
    duration: 45,
    title: 'Harbor Theme',
    license: 'author-owned',
    state: 'candidate',
    music: {
      schemaVersion: 1,
      usage: 'background',
      source: {
        type: 'provider-ai',
        tool: 'Google Lyria',
        providerId: 'google-lyria',
        model: 'lyria-4',
      },
      brief: { summary: 'Calm harbor theme', instrumental: true },
      rights: { license: 'author-owned' },
      review: { status: 'pending' },
    },
    ...overrides,
  }
}

describe('agent media lifecycle — music target', () => {
  it('prepares, verifies, reuses across unrelated chapter edits, and plans undo preserving binary media', async () => {
    const files = makeProject()
    const nextCatalog = JSON.stringify({
      schemaVersion: 2,
      id: 'music-assets',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [makeMusicAsset()],
    })
    const candidate = await prepareAuthoringMediaCandidate({
      project: { id: 'music-agent', files },
      origin: { kind: 'managed-job', jobId: 'job_music_1', verification: 'managed-receipt' },
      target: { kind: 'music', assetId, usage: 'background' },
      writes: { 'adv/assets.json': nextCatalog },
      reason: 'Register generated harbor BGM pending review',
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      hostCapabilities: ['catalog-media', 'modify-source'],
    })

    expect(candidate.evidence.target).toEqual({ kind: 'music', assetId, usage: 'background' })
    expect(await verifyMediaCandidateIntegrity(candidate, { expectedProjectId: 'music-agent' })).toBe(true)

    // Unrelated chapter edit must keep candidate reusable
    const editedUnrelated = { ...files, 'adv/chapters/ch2.adv.md': '# Chapter 2\n\nBob: Edited prose.\n' }
    const reuse = await evaluateMediaCandidateReuse(candidate, editedUnrelated, { expectedProjectId: 'music-agent' })
    expect(reuse.status).toBe('reusable')

    // Undo restores catalog while preserving media binary
    const adoptedFiles = { ...files, 'adv/assets.json': nextCatalog }
    const undo = await planMediaCandidateUndo(candidate, adoptedFiles, {
      expectedProjectId: 'music-agent',
      receipt: {
        candidateId: candidate.id,
        candidateFingerprint: candidate.fingerprint,
        projectId: 'music-agent',
        adoptedAt: '2026-12-24T12:00:00.000Z',
      },
      hostCapabilities: ['catalog-media', 'modify-source'],
    })
    expect(undo.changes).toEqual([{ path: 'adv/assets.json', before: nextCatalog, after: files['adv/assets.json'] }])
    expect(undo.preservedMediaPaths).toEqual([`adv/assets/audio/music/${assetId}.wav`])
  })

  it('rejects auto-approved status, non-provider managed music, and story writes via S6 joint authority', async () => {
    const files = makeProject()
    const approvedAsset = makeMusicAsset({
      music: {
        schemaVersion: 1,
        usage: 'background',
        source: { type: 'provider-ai', providerId: 'google-lyria', model: 'lyria-4' },
        rights: { license: 'author-owned' },
        review: { status: 'approved', sha256: wavSha, reviewedAt: '2026-12-24T12:00:00.000Z' },
      },
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'music-agent', files },
      origin: { kind: 'managed-job', jobId: 'job_1', verification: 'managed-receipt' },
      target: { kind: 'music', assetId, usage: 'background' },
      writes: {
        'adv/assets.json': JSON.stringify({
          schemaVersion: 2,
          id: 'music-assets',
          defaultProfile: 'local',
          profiles: { local: { provider: 'project', root: 'adv/assets' } },
          assets: [approvedAsset],
        }),
      },
      reason: 'Should fail auto-approve',
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      hostCapabilities: ['catalog-media', 'modify-source'],
    })).rejects.toThrow('pending')

    const manualInManaged = makeMusicAsset({
      music: {
        schemaVersion: 1,
        usage: 'background',
        source: { type: 'manual' },
        review: { status: 'pending' },
      },
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'music-agent', files },
      origin: { kind: 'managed-job', jobId: 'job_2', verification: 'managed-receipt' },
      target: { kind: 'music', assetId, usage: 'background' },
      writes: {
        'adv/assets.json': JSON.stringify({
          schemaVersion: 2,
          id: 'music-assets',
          defaultProfile: 'local',
          profiles: { local: { provider: 'project', root: 'adv/assets' } },
          assets: [manualInManaged],
        }),
      },
      reason: 'Should fail non-provider source',
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      hostCapabilities: ['catalog-media', 'modify-source'],
    })).rejects.toThrow('provider-ai')

    const denied = evaluateJointAuthority({
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      tool: 'adopt-media',
      artifactKind: 'media-music',
      paths: ['adv/chapters/ch1.adv.md'],
      hostCapabilities: ['catalog-media', 'modify-source'],
    })
    expect(denied.allowed).toBe(false)
  })
})
