import type { AgentProjectFileSystem, AgentProposalCandidate, AgentProposalReviewError } from '../src'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { compileProject } from '@advjs/core'
import { reviewMarkdownStoryProposal } from '@advjs/core/project'
import { describe, expect, it } from 'vitest'
import { AgentProposalReviewService, computeAgentProjectRevision, computeCandidateFingerprint, computeCanonicalProjectRevision, computeContextFingerprint, computeRequestFingerprint, createStudioAgentProjectWorkspace, verifyProject } from '../src'

interface RainNightStationFixture {
  id: string
  files: Record<string, string>
  specifiedEndings: string[]
}

async function loadStationFixture(): Promise<RainNightStationFixture> {
  const path = resolve(import.meta.dirname, 'fixtures/creative-team/v2/project.json')
  return JSON.parse(await readFile(path, 'utf8')) as RainNightStationFixture
}

function createMemoryFs(initial: Record<string, string>): AgentProjectFileSystem & { files: Record<string, string> } {
  const files = { ...initial }
  return {
    files,
    async readFile(path) {
      if (!(path in files))
        throw new Error(`Missing file: ${path}`)
      return files[path]
    },
    async writeFile(path, content) {
      files[path] = content
    },
    async collectAllFiles() {
      return Object.entries(files).map(([path, content]) => ({ path, content }))
    },
  }
}

const zeroUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  totalTokens: 0,
  providerCostMicroCny: 0,
  chargedMicroPoints: 0,
}

const stationScenarios = [
  { id: 'ending-stay', label: '留下', choices: [0], expectedEnding: 'stay#ending-stay' },
  { id: 'ending-leave', label: '离开', choices: [1], expectedEnding: 'leave#ending-leave' },
]

describe('studio authoring agent P1/P2 offline validation (rain-night-station)', () => {
  it('validates canonical revision, semantic diff, dual-ending playtest, apply, and undo', async () => {
    const fixture = await loadStationFixture()
    const stationPath = 'adv/chapters/station.adv.md'
    const revisedStation = fixture.files[stationPath].replace('一个还没回来的人。', '一个我必须等的人。')
    const canonicalRevision = await computeCanonicalProjectRevision(fixture.files)

    const storyReview = await reviewMarkdownStoryProposal({
      files: fixture.files,
      proposal: {
        schemaVersion: 1,
        projectRevision: canonicalRevision,
        summary: 'Refine Qiao Yu dialogue',
        patches: [{ kind: 'raw-text', path: stationPath, content: revisedStation }],
      },
    })
    expect(storyReview.canApply).toBe(true)
    expect(storyReview.afterErrorCount).toBe(0)
    expect(storyReview.fileDiffs[0]?.path).toBe(stationPath)

    const revisedFiles = { ...fixture.files, [stationPath]: revisedStation }
    const playtest = await verifyProject({
      project: {
        id: fixture.id,
        revision: await computeAgentProjectRevision(revisedFiles),
        files: revisedFiles,
      },
      scenarios: stationScenarios,
    }, { allowEmptyAssetManifest: true })
    expect(playtest.executions).toHaveLength(2)
    expect(playtest.executions.every(item => item.status === 'passed')).toBe(true)

    const fs = createMemoryFs(fixture.files)
    const legacyWorkspace = createStudioAgentProjectWorkspace(fs, fixture.id)
    const workspace = {
      ...legacyWorkspace,
      async snapshot() {
        const snap = await legacyWorkspace.snapshot()
        return {
          ...snap,
          canonicalRevision: await computeCanonicalProjectRevision({ ...snap.files }),
        }
      },
      async commit(patches: Parameters<typeof legacyWorkspace.commit>[0], expectedRevision: string) {
        const snap = await legacyWorkspace.snapshot()
        const canonical = await computeCanonicalProjectRevision({ ...snap.files })
        return legacyWorkspace.commit(patches, expectedRevision === canonical ? snap.revision : expectedRevision)
      },
    }
    const service = new AgentProposalReviewService(workspace)
    const candidate: AgentProposalCandidate = {
      taskId: 'task-refine-dialogue',
      projectId: fixture.id,
      proposal: {
        summary: 'Refine Qiao Yu dialogue',
        projectRevision: canonicalRevision,
        patches: [{ kind: 'raw-text', path: stationPath, content: revisedStation }],
        diagnostics: [],
      },
      usage: zeroUsage,
    }
    const reviewed = await service.review(candidate)
    const applied = await service.apply(reviewed)
    expect(applied.projectId).toBe(fixture.id)
    expect(fs.files[stationPath]).toBe(revisedStation)

    await service.undo(applied)
    expect(fs.files[stationPath]).toBe(fixture.files[stationPath])
  })

  it('catches swapped endings via independent playtest even when compilation passes', async () => {
    const fixture = await loadStationFixture()
    const stationPath = 'adv/chapters/station.adv.md'
    const swappedStation = fixture.files[stationPath]
      .replace('stay#ending-stay', '__TMP_LEAVE__')
      .replace('leave#ending-leave', 'stay#ending-stay')
      .replace('__TMP_LEAVE__', 'leave#ending-leave')
    const swappedFiles = { ...fixture.files, [stationPath]: swappedStation }

    const compiled = await compileProject({ id: fixture.id, files: swappedFiles }, { staticAnalysis: true })
    expect(compiled.diagnostics.filter(item => item.severity === 'error')).toHaveLength(0)

    const storyReview = await reviewMarkdownStoryProposal({
      files: fixture.files,
      proposal: {
        schemaVersion: 1,
        projectRevision: await computeCanonicalProjectRevision(fixture.files),
        summary: 'Swap branch destinations',
        patches: [{ kind: 'raw-text', path: stationPath, content: swappedStation }],
      },
    })
    expect(storyReview.canApply).toBe(true)

    const playtest = await verifyProject({
      project: {
        id: fixture.id,
        revision: await computeAgentProjectRevision(swappedFiles),
        files: swappedFiles,
      },
      scenarios: stationScenarios,
    }, { allowEmptyAssetManifest: true })
    expect(playtest.executions).toHaveLength(2)
    expect(playtest.executions.every(item => item.status === 'failed')).toBe(true)
    expect(playtest.executions.every(item => item.code === 'ending_mismatch')).toBe(true)
  })

  it('rejects reusing a proposal across two projects with identical file bytes (M3)', async () => {
    const fixture = await loadStationFixture()
    const stationPath = 'adv/chapters/station.adv.md'
    const revisedStation = fixture.files[stationPath].replace('一个还没回来的人。', '一个等不到的人。')
    const legacyRevision = await computeAgentProjectRevision(fixture.files)

    const workspaceB = createStudioAgentProjectWorkspace(createMemoryFs(fixture.files), 'rain-night-station-b')
    const serviceB = new AgentProposalReviewService(workspaceB)
    const candidateForA: AgentProposalCandidate = {
      taskId: 'task-a',
      projectId: 'rain-night-station-a',
      proposal: {
        summary: 'Targeted at project A',
        projectRevision: legacyRevision,
        patches: [{ kind: 'raw-text', path: stationPath, content: revisedStation }],
        diagnostics: [],
      },
      usage: zeroUsage,
    }

    await expect(serviceB.review(candidateForA)).rejects.toMatchObject({
      code: 'baseline_conflict',
    } satisfies Partial<AgentProposalReviewError>)
  })

  it('blocks destructive apply and undo after external edits (M4)', async () => {
    const fixture = await loadStationFixture()
    const stationPath = 'adv/chapters/station.adv.md'
    const revisedStation = fixture.files[stationPath].replace('一个还没回来的人。', '一个远行的人。')
    const authorEdit = fixture.files[stationPath].replace('你在等谁？', '你在这里多久了？')
    const fs = createMemoryFs(fixture.files)
    const service = new AgentProposalReviewService(createStudioAgentProjectWorkspace(fs, fixture.id))
    const candidate: AgentProposalCandidate = {
      taskId: 'task-conflict',
      projectId: fixture.id,
      proposal: {
        summary: 'Edit line',
        projectRevision: await computeAgentProjectRevision(fixture.files),
        patches: [{ kind: 'raw-text', path: stationPath, content: revisedStation }],
        diagnostics: [],
      },
      usage: zeroUsage,
    }

    const reviewed = await service.review(candidate)
    fs.files[stationPath] = authorEdit
    await expect(service.apply(reviewed)).rejects.toMatchObject({ code: 'baseline_conflict' })
    expect(fs.files[stationPath]).toBe(authorEdit)

    // Re-review and apply, then confirm an external edit blocks undo without clobbering.
    const fs2 = createMemoryFs(fixture.files)
    const service2 = new AgentProposalReviewService(createStudioAgentProjectWorkspace(fs2, fixture.id))
    const reviewed2 = await service2.review(candidate)
    const applied2 = await service2.apply(reviewed2)
    fs2.files[stationPath] = authorEdit
    await expect(service2.undo(applied2)).rejects.toMatchObject({ code: 'undo_conflict' })
    expect(fs2.files[stationPath]).toBe(authorEdit)
  })

  it('isolates request, context, candidate, and canonical project fingerprints (M1)', async () => {
    const fixture = await loadStationFixture()
    const reqA = await computeRequestFingerprint({ request: 'first' })
    const reqB = await computeRequestFingerprint({ request: 'second' })
    const refA = await computeRequestFingerprint({ reference: 'first' })
    const refB = await computeRequestFingerprint({ reference: 'second' })
    expect(reqA).not.toBe(reqB)
    expect(refA).not.toBe(refB)

    const canonicalUnchanged = await computeCanonicalProjectRevision(fixture.files)
    const canonicalWithReadme = await computeCanonicalProjectRevision({
      ...fixture.files,
      'README.md': '# Extra docs\n',
    })
    expect(canonicalWithReadme).toBe(canonicalUnchanged)

    const ctxBase = await computeContextFingerprint(fixture.files)
    const ctxWithReadme = await computeContextFingerprint({
      ...fixture.files,
      'README.md': '# Extra docs\n',
    })
    expect(ctxWithReadme).not.toBe(ctxBase)

    const candA = await computeCandidateFingerprint({ b: 2, a: 1 })
    const candB = await computeCandidateFingerprint({ a: 1, b: 2 })
    expect(candA).toBe(candB)
    expect(candA.startsWith('sha256:')).toBe(true)
  })
})
