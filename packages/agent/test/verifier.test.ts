import type { VerifierMediaCoverage, VerifierNarrativeConcern, VerifierScenario, VerifierVoiceCoverage } from '../src'
import type { CreativeEvaluationResult } from '../src/evaluation/creative-team'
import * as advCore from '@advjs/core'
import { compileProject } from '@advjs/core'
import { describe, expect, it, vi } from 'vitest'
import {
  assertVerifierNarrativeSource,
  assertVerifierReadPath,
  assertVerifierWritePath,
  buildVerifierEvaluationMetrics,
  computeAgentProjectRevision,
  computeCanonicalProjectRevision,
  createVerifierMediaCoverage,
  createVerifierNarrativeReview,
  createVerifierVoiceCoverage,
  extractVerifierFindings,
  parseCreativeProject,
  parseVerifierMediaCoverage,
  parseVerifierNarrativeConcern,
  parseVerifierNarrativeReview,
  parseVerifierReport,
  parseVerifierVoiceCoverage,
  summarizeVerifierEvaluationSuite,
  summarizeVerifierReport,
  VERIFIER_DEFAULT_LIMITS,
  VERIFIER_HARD_LIMITS,
  VERIFIER_OBSERVATION_LIMITS,
  VERIFIER_UNVERIFIED_SCOPES,
  VerifierError,
  verifyProject,
} from '../src'
import frozen from './fixtures/creative-team/v2/project.json'

const stationScenarios: VerifierScenario[] = [
  { id: 'stay', label: '留下线索', choices: [0], expectedEnding: 'stay#ending-stay' },
  { id: 'leave', label: '登上末班车', choices: [1], expectedEnding: 'leave#ending-leave' },
]

const baseVersions = {
  model: 'offline-fixture',
  prompts: 'verifier-v1',
  tools: 'advjs-verifier-v1',
  runtime: 'node-vitest',
  project: 'rain-night-station-v2',
}

describe('standalone deterministic verifier (P4)', () => {
  it('executes rain-night-station dual endings without CreativeTeamRun and preserves honest unverified scopes', async () => {
    const files = structuredClone(frozen.files)
    const before = structuredClone(files)
    const report = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
    })

    expect(report.producer).toBe('advjs-verifier')
    expect(report.runnerVersion).toBe('advjs-verifier-v1')
    expect(report.scope).toBe('saved')
    expect(report.compilationMode).toBe('strict')
    expect(report.revisionScheme).toBe('canonical-v1')
    expect(report.baselineRevision).toBe(await computeCanonicalProjectRevision(files))
    expect(report.snapshotRevision).toBe(report.baselineRevision)
    expect(report.diagnostics.filter(item => item.severity === 'error')).toEqual([])
    expect(report.executions.map(item => [item.status, item.code, item.actualEnding])).toEqual([
      ['passed', 'completed', 'stay#ending-stay'],
      ['passed', 'completed', 'leave#ending-leave'],
    ])
    expect(report.executions[0]!.trace).toContainEqual(expect.objectContaining({
      text: '乔雨留下了姐姐的名字。',
      source: { path: 'adv/chapters/stay.adv.md', line: 3, column: 1 },
    }))
    expect(report.executions[0]!.terminalAddress).toBe('stay#end')
    expect(report.unverified).toEqual(VERIFIER_UNVERIFIED_SCOPES)
    expect(report.unverified).not.toBe(VERIFIER_UNVERIFIED_SCOPES)
    expect(Object.isFrozen(report.unverified)).toBe(true)
    expect(files).toEqual(before)

    const summary = summarizeVerifierReport(report)
    expect(summary).toMatchObject({
      passed: 2,
      failed: 0,
      blocked: 0,
      cancelled: 0,
      totalScenarios: 2,
      compiled: true,
      errorDiagnostics: 0,
      diagnosticsOmitted: 0,
      voiceIssues: 0,
      mediaIssues: 0,
      voiceCoverage: { inspected: false, complete: false, issues: 0, rowsReturned: 0, rowsOmitted: 0 },
      mediaCoverage: { inspected: false, complete: false, issues: 0, rowsReturned: 0, rowsOmitted: 0 },
      narrativeOmitted: 0,
      unverified: VERIFIER_UNVERIFIED_SCOPES,
    })
    expect(parseVerifierReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })

  it('freezes unverified scopes and limit constants at runtime (M6)', async () => {
    expect(Object.isFrozen(VERIFIER_UNVERIFIED_SCOPES)).toBe(true)
    expect(Object.isFrozen(VERIFIER_DEFAULT_LIMITS)).toBe(true)
    expect(Object.isFrozen(VERIFIER_HARD_LIMITS)).toBe(true)
    expect(Object.isFrozen(VERIFIER_OBSERVATION_LIMITS)).toBe(true)

    const report = await verifyProject({
      project: { id: frozen.id, files: structuredClone(frozen.files) },
      scenarios: stationScenarios,
    })
    expect(() => {
      ;(report.unverified as unknown as string[]).length = 0
    }).toThrow(TypeError)
    expect(Object.isFrozen(report.limits)).toBe(true)
    expect(VERIFIER_UNVERIFIED_SCOPES).toHaveLength(5)
  })

  it('snapshots and validates all caller-owned inputs synchronously before the first await (M1)', async () => {
    const project = {
      id: frozen.id,
      files: structuredClone(frozen.files),
      revision: `sha256:${'0'.repeat(64)}`,
    }
    const pendingConflict = verifyProject({ project, scenarios: stationScenarios })
    // Mutating caller-owned revision immediately after call must not bypass conflict detection.
    delete (project as { revision?: string }).revision
    project.id = 'mutated-project-id'
    await expect(pendingConflict).rejects.toMatchObject({ code: 'source_conflict' })

    const validProject = { id: frozen.id, files: structuredClone(frozen.files) }
    const scenarios = structuredClone(stationScenarios)
    const pendingValid = verifyProject({ project: validProject, scenarios })
    validProject.id = 'hijacked-id'
    scenarios[0]!.expectedEnding = 'leave#ending-leave'
    const report = await pendingValid
    expect(report.projectId).toBe(frozen.id)
    expect(report.executions[0]!.scenario.expectedEnding).toBe('stay#ending-stay')
    expect(report.executions[0]!.status).toBe('passed')

    // Coverage inspectors receive separate deeply frozen snapshot contexts.
    const files = structuredClone(frozen.files)
    const canonicalRev = await computeCanonicalProjectRevision(files)
    let voiceMutationBlocked = false
    let mediaSawOriginal = false
    await verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectVoiceCoverage: async (ctx) => {
        expect(Object.isFrozen(ctx)).toBe(true)
        expect(Object.isFrozen(ctx.files)).toBe(true)
        try {
          ;(ctx.files as Record<string, string>)['adv/world.md'] = 'tampered'
        }
        catch {
          voiceMutationBlocked = true
        }
        return createVerifierVoiceCoverage({
          snapshotRevision: canonicalRev,
          locale: 'zh-CN',
          complete: true,
          rows: [],
        })
      },
      inspectMediaCoverage: async (ctx) => {
        mediaSawOriginal = ctx.files['adv/world.md'] === frozen.files['adv/world.md']
        return createVerifierMediaCoverage({
          snapshotRevision: canonicalRev,
          complete: true,
          rows: [],
        })
      },
    })
    expect(voiceMutationBlocked).toBe(true)
    expect(mediaSawOriginal).toBe(true)
  })

  it('rejects malformed candidate overlays, read-only diffs, and distinguishes declared artifact provenance (M2)', async () => {
    const files = { ...structuredClone(frozen.files), 'README.md': '# Local docs\n' }
    const worldPath = 'adv/world.md'
    const originalWorld = files[worldPath]

    const malformedInputs = [
      { changes: [] },
      { changes: '' as unknown as [] },
      { changes: [{ path: worldPath, before: originalWorld, after: 2 as unknown as string }] },
      { changes: [{ path: worldPath, before: originalWorld } as unknown as { path: string, before: string, after: string }] },
      { changes: [{ path: worldPath, before: originalWorld, after: originalWorld }] },
      { changes: [], artifacts: [{ artifactId: 'fake', fingerprint: 'fp-fake' }] },
      { files: { ...files, 'README.md': '# Tampered read-only doc\n' } },
      { files: { ...files } },
    ]
    for (const candidate of malformedInputs) {
      await expect(verifyProject({
        project: { id: frozen.id, files },
        scenarios: stationScenarios,
        candidate,
      })).rejects.toThrow()
    }

    const stationPath = 'adv/chapters/station.adv.md'
    const candidateStation = files[stationPath].replace('你在等谁？', '这是隔离候选对白。')
    const report = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
      candidate: {
        artifacts: [{ artifactId: 'draft-1', fingerprint: 'fp-1' }],
        changes: [{ path: stationPath, before: files[stationPath], after: candidateStation }],
      },
    })
    expect(report.artifactProvenance).toBe('declared')
    expect(() => parseVerifierReport({ ...report, artifactProvenance: undefined })).toThrow(/artifactProvenance/)
    expect(() => parseVerifierReport({ ...report, artifacts: [], artifactProvenance: 'declared' })).toThrow(/artifactProvenance/)
    // M2: caller-provided artifactProvenance: 'verified' is rejected unless matched by trustedArtifacts.
    expect(() => parseVerifierReport({ ...report, artifactProvenance: 'verified' })).toThrow(/trustedArtifacts/)
    expect(() => parseVerifierReport(
      { ...report, artifactProvenance: 'verified' },
      { trustedArtifacts: [{ artifactId: 'draft-1', fingerprint: 'wrong-fp' }] },
    )).toThrow(/trustedArtifacts/)
    expect(parseVerifierReport(
      { ...report, artifactProvenance: 'verified' },
      { trustedArtifacts: [{ artifactId: 'draft-1', fingerprint: 'fp-1' }] },
    ).artifactProvenance).toBe('verified')

    // M2: getter returning adv/world.md during validation and README.md later cannot bypass write policy.
    let pathReads = 0
    const getterChange = {
      before: originalWorld,
      after: '# Tampered via getter\n',
    } as Record<string, unknown>
    Object.defineProperty(getterChange, 'path', {
      enumerable: true,
      get() {
        return pathReads++ === 0 ? worldPath : 'README.md'
      },
    })
    await expect(verifyProject({
      project: { id: frozen.id, files: { ...files, 'README.md': '# Original docs\n' } },
      scenarios: stationScenarios,
      candidate: { changes: [getterChange as { path: string, before: string | null, after: string | null }] },
    })).rejects.toMatchObject({ code: 'invalid_change' })
    expect(pathReads).toBe(0)

    // M2: array overriding .map() cannot slip malformed changes past validation.
    const spoofedChanges = [{ path: 'README.md', before: null, after: '# hacked' }]
    Object.defineProperty(spoofedChanges, 'map', {
      value: () => [{ path: worldPath, before: originalWorld, after: '# innocent' }],
    })
    await expect(verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
      candidate: { changes: spoofedChanges },
    })).rejects.toThrow(/write path|invalid_change/i)
  })

  it('enforces independent local resource limits, skips work on pre-abort, and keeps only 1 core trace entry (M3)', async () => {
    const files = structuredClone(frozen.files)
    await expect(verifyProject(
      { project: { id: frozen.id, files }, scenarios: stationScenarios },
      { maxFiles: 2 },
    )).rejects.toMatchObject({ code: 'resource_limit' })
    await expect(verifyProject(
      { project: { id: frozen.id, files }, scenarios: stationScenarios },
      { maxFileBytes: 10 },
    )).rejects.toMatchObject({ code: 'resource_limit' })
    await expect(verifyProject(
      { project: { id: frozen.id, files }, scenarios: stationScenarios },
      { maxTotalBytes: 100 },
    )).rejects.toMatchObject({ code: 'resource_limit' })

    const abort = new AbortController()
    abort.abort()
    const cancelled = await verifyProject(
      { project: { id: frozen.id, files, revision: `sha256:${'a'.repeat(64)}` }, scenarios: stationScenarios },
      { signal: abort.signal },
    )
    expect(cancelled.program).toBeUndefined()
    expect(cancelled.baselineRevision).toBe('uncomputed')
    expect(cancelled.snapshotRevision).toBe('uncomputed')
    expect(cancelled.executions.every(item => item.status === 'cancelled' && item.commands === 0 && item.trace.length === 0)).toBe(true)

    // M3: repeated chapter source references cannot multiply allocations past maxTotalBytes.
    const boundedSource = 'a'.repeat(4096)
    const inflationFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'inflate', format: 'adv-md', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        entryChapterId: 'c1',
        chapters: Array.from({ length: 24 }, (_, index) => ({
          id: `c${index + 1}`,
          sources: ['chapters/shared.adv.md'],
        })),
      }),
      'adv/chapters/shared.adv.md': `# 重复章节 {#end}\n\n${boundedSource}\n`,
    }
    await expect(verifyProject(
      { project: { id: 'inflate', files: inflationFiles }, scenarios: [{ id: 's1', choices: [], expectedEnding: 'c1#end' }] },
      { maxTotalBytes: 5000 },
    )).rejects.toMatchObject({ code: 'resource_limit' })

    const dupRefBelowBudgetFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'dup-ref', format: 'adv-md', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        entryChapterId: 'c1',
        chapters: [
          { id: 'c1', sources: ['chapters/a.adv.md'] },
          { id: 'c2', sources: ['chapters/a.adv.md'] },
        ],
      }),
      'adv/chapters/a.adv.md': '# 章节 {#end}\n\n内容。\n',
    }
    await expect(verifyProject(
      { project: { id: 'dup-ref', files: dupRefBelowBudgetFiles }, scenarios: [{ id: 's1', choices: [], expectedEnding: 'c1#end' }] },
    )).rejects.toMatchObject({ code: 'resource_limit' })

    const tooManyRefsFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'many-refs', format: 'adv-md', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        entryChapterId: 'c1',
        chapters: Array.from({ length: 257 }, (_, index) => ({ id: `c${index + 1}`, sources: [`chapters/c${index + 1}.adv.md`] })),
      }),
    }
    await expect(verifyProject(
      { project: { id: 'many-refs', files: tooManyRefsFiles }, scenarios: [{ id: 's1', choices: [], expectedEnding: 'c1#end' }] },
    )).rejects.toMatchObject({ code: 'resource_limit' })

    const spy = vi.spyOn(advCore, 'createAdvRuntime')
    try {
      await verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios })
      expect(spy).toHaveBeenCalled()
      for (const call of spy.mock.calls)
        expect(call[0].maxTraceEntries).toBe(1)
    }
    finally {
      spy.mockRestore()
    }
  })

  it('catches runtime initialization failures such as missing plugins inside the scenario boundary (M4)', async () => {
    const files = {
      ...structuredClone(frozen.files),
      'adv/settings/game.json': JSON.stringify({
        entryChapterId: 'station',
        requiredPlugins: { foo: '1.0.0' },
      }),
    }
    const report = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
    })
    expect(report.program).toBeDefined()
    expect(report.executions.every(item => item.status === 'blocked' && item.code === 'runtime_error')).toBe(true)
    expect(report.executions[0]!.error).toEqual({
      code: 'ADV_RUNTIME_MISSING_PLUGIN',
      message: 'Required plugin is not installed: foo@1.0.0',
    })
    expect(report.unverified).toEqual(VERIFIER_UNVERIFIED_SCOPES)
  })

  it('detects swapped endings as ending_mismatch even when compileProject passes with zero errors', async () => {
    const stationPath = 'adv/chapters/station.adv.md'
    const swappedStation = frozen.files[stationPath]
      .replace('stay#ending-stay', '__TMP_LEAVE__')
      .replace('leave#ending-leave', 'stay#ending-stay')
      .replace('__TMP_LEAVE__', 'leave#ending-leave')
    const swappedFiles = { ...frozen.files, [stationPath]: swappedStation }

    const compiled = await compileProject({ id: frozen.id, files: swappedFiles }, { staticAnalysis: true })
    expect(compiled.diagnostics.filter(item => item.severity === 'error')).toEqual([])

    const report = await verifyProject({
      project: { id: frozen.id, files: swappedFiles },
      scenarios: stationScenarios,
    })
    expect(report.diagnostics.filter(item => item.severity === 'error')).toEqual([])
    expect(report.executions).toHaveLength(2)
    expect(report.executions[0]).toMatchObject({
      status: 'failed',
      code: 'ending_mismatch',
      reachedExpected: false,
      actualEnding: 'leave#ending-leave',
    })
    expect(report.executions[1]).toMatchObject({
      status: 'failed',
      code: 'ending_mismatch',
      reachedExpected: false,
      actualEnding: 'stay#ending-stay',
    })
    expect(extractVerifierFindings(report).filter(item => item.kind === 'execution').map(item => item.code)).toEqual([
      'ending_mismatch',
      'ending_mismatch',
    ])

    // M5: forged passing execution claiming stay#ending-stay while terminating at leave#end must fail.
    const forged = structuredClone(report)
    const first = forged.executions[0]!
    ;(first as { status: string }).status = 'passed'
    ;(first as { code: string }).code = 'completed'
    ;(first as { reachedExpected: boolean }).reachedExpected = true
    ;(first as { actualEnding: string }).actualEnding = 'stay#ending-stay'
    ;(first.trace[0]!.entered as string[]).push('stay#ending-stay')
    expect(() => parseVerifierReport(forged)).toThrow(/ending evidence/)
  })

  it('rejects contradictory passing evidence, illegal transitions, and non-digest revisions in parseVerifierReport (M5)', async () => {
    const valid = await verifyProject({
      project: { id: frozen.id, files: structuredClone(frozen.files) },
      scenarios: stationScenarios,
    })

    // Missing terminalAddress on passed execution.
    const noTerminal = structuredClone(valid)
    delete noTerminal.executions[0]!.terminalAddress
    expect(() => parseVerifierReport(noTerminal)).toThrow()

    // Non-digest revision.
    expect(() => parseVerifierReport({ ...valid, snapshotRevision: 'not-a-digest' })).toThrow(/digest/)

    // Saved scope baselineRevision !== snapshotRevision.
    expect(() => parseVerifierReport({ ...valid, snapshotRevision: `sha256:${'1'.repeat(64)}` })).toThrow(/match baselineRevision/)

    // Illegal choose following playing.
    const badChoose = structuredClone(valid)
    const playingIndex = badChoose.executions[0]!.trace.findIndex(step => step.status === 'playing')
    const afterPlaying = badChoose.executions[0]!.trace[playingIndex + 1]!
    ;(afterPlaying as { command: string }).command = 'choose'
    ;(afterPlaying as { choice: unknown }).choice = { index: 0, id: 'x', label: 'bad' }
    expect(() => parseVerifierReport(badChoose)).toThrow(/transition/)

    // Chosen option missing or mismatched from preceding options.
    const badOption = structuredClone(valid)
    const chooseStep = badOption.executions[0]!.trace.find(step => step.command === 'choose')!
    ;(chooseStep.choice as { id: string }).id = 'forged-option-id'
    expect(() => parseVerifierReport(badOption)).toThrow(/option/)

    // M5: passing execution cannot carry an error.
    const withError = structuredClone(valid)
    ;(withError.executions[0] as { error?: unknown }).error = { code: 'ADV_RUNTIME_MISSING_PLUGIN', message: 'missing' }
    expect(() => parseVerifierReport(withError)).toThrow(/error/)

    // M5: terminalAddress must appear in entered.
    const missingEnteredTerminal = structuredClone(valid)
    const exec0 = missingEnteredTerminal.executions[0]!
    for (const step of exec0.trace)
      (step as unknown as { entered: string[] }).entered = step.entered.filter(addr => addr !== exec0.terminalAddress)
    expect(() => parseVerifierReport(missingEnteredTerminal)).toThrow(/ending evidence/)

    // M5: relabeled projectId must match program.id.
    expect(() => parseVerifierReport({ ...valid, projectId: 'other-project-id' })).toThrow(/program\.id/)

    // M5: same-chapter fake->real sequential anchors cannot forge fake as passing.
    const sameChapterFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'same-ch', format: 'adv-md', root: 'adv' }),
      'adv/chapters/intro.adv.md': '# 假结局 {#fake}\n\n继续。\n\n# 真结局 {#real}\n\n结束。\n',
    }
    const sameChapterReport = await verifyProject({
      project: { id: 'same-ch', files: sameChapterFiles },
      scenarios: [
        { id: 'fake', choices: [], expectedEnding: 'intro#fake' },
        { id: 'real', choices: [], expectedEnding: 'intro#real' },
      ],
    })
    expect(sameChapterReport.executions.map(item => [item.status, item.code, item.actualEnding])).toEqual([
      ['failed', 'ending_mismatch', 'intro#real'],
      ['passed', 'completed', 'intro#real'],
    ])
    const forgedSameChapter = structuredClone(sameChapterReport)
    ;(forgedSameChapter.executions[0] as { status: string }).status = 'passed'
    ;(forgedSameChapter.executions[0] as { code: string }).code = 'completed'
    ;(forgedSameChapter.executions[0] as { actualEnding: string }).actualEnding = 'intro#fake'
    expect(() => parseVerifierReport(forgedSameChapter)).toThrow(/ending evidence/)
  })

  it('verifies a project larger than 48 KiB locally without parseCreativeProject budget failure (S5)', async () => {
    const loreChunk = '车站失物招领处保留着泛黄的时刻表与旧车票记录。\n'
    const oversizedWorld = `# 雨夜车站设定档案\n${loreChunk.repeat(1200)}`
    const files: Record<string, string> = {
      ...frozen.files,
      'adv/world.md': oversizedWorld,
      'README.md': `# 大型本地项目\n${loreChunk.repeat(400)}`,
    }
    const totalBytes = Object.values(files).reduce((sum, content) => sum + new TextEncoder().encode(content).byteLength, 0)
    expect(totalBytes).toBeGreaterThan(48 * 1024)

    // The model-request boundary still enforces its 48 KiB budget.
    const legacyRevision = await computeAgentProjectRevision(files)
    expect(() => parseCreativeProject({ id: frozen.id, revision: legacyRevision, files })).toThrow(/48|budget/i)

    // Standalone local verifier succeeds with zero 48 KiB coupling.
    const report = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
    })
    expect(report.executions.map(item => [item.status, item.actualEnding])).toEqual([
      ['passed', 'stay#ending-stay'],
      ['passed', 'leave#ending-leave'],
    ])
    expect(report.diagnostics.filter(item => item.severity === 'error')).toEqual([])
    expect(report.unverified).toEqual(VERIFIER_UNVERIFIED_SCOPES)
  })

  it('validates candidate changes in isolation, supports legacy revisions, and rejects revision conflicts', async () => {
    const files = { ...structuredClone(frozen.files), 'README.md': '# Local docs\n' }
    const stationPath = 'adv/chapters/station.adv.md'
    const candidateStation = files[stationPath].replace('你在等谁？', '这是隔离候选对白。')
    const canonicalRevision = await computeCanonicalProjectRevision(files)
    const legacyRevision = await computeAgentProjectRevision(files)
    expect(legacyRevision).not.toBe(canonicalRevision)

    const report = await verifyProject({
      project: { id: frozen.id, files, revision: legacyRevision },
      scenarios: stationScenarios,
      candidate: {
        artifacts: [{ artifactId: 'draft-1', fingerprint: 'fp-1' }],
        changes: [{ path: stationPath, before: files[stationPath], after: candidateStation }],
      },
    })
    expect(report.scope).toBe('candidate')
    expect(report.artifactProvenance).toBe('declared')
    expect(report.revisionScheme).toBe('legacy-all-files-v1')
    expect(report.baselineRevision).toBe(legacyRevision)
    expect(report.snapshotRevision).not.toBe(legacyRevision)
    expect(report.executions[0]!.trace.map(step => step.text).join('\n')).toContain('这是隔离候选对白。')
    expect(files[stationPath]).not.toContain('这是隔离候选对白')

    await expect(verifyProject({
      project: { id: frozen.id, files, revision: canonicalRevision, revisionScheme: 'legacy-all-files-v1' },
      scenarios: stationScenarios,
    })).rejects.toMatchObject({ code: 'source_conflict' })

    await expect(verifyProject({
      project: { id: frozen.id, files, revision: `sha256:${'f'.repeat(64)}` },
      scenarios: stationScenarios,
    })).rejects.toBeInstanceOf(VerifierError)

    await expect(verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
      candidate: { changes: [{ path: stationPath, before: 'stale content', after: candidateStation }] },
    })).rejects.toMatchObject({ code: 'source_conflict' })
  })

  it('supports custom project roots, root-level game.config.json, and safe diagnostic display paths (S1, S6)', async () => {
    const customRootFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'custom-root', format: 'adv-md', root: 'story' }),
      'game.config.json': JSON.stringify({ entryChapterId: 'intro' }),
      'story/chapters/intro.adv.md': '# 开场 {#start}\n\n结束。',
    }
    expect(() => assertVerifierReadPath('story/chapters/intro.adv.md', 'story')).not.toThrow()
    expect(() => assertVerifierWritePath('game.config.json', 'story')).not.toThrow()
    expect(() => assertVerifierReadPath('../escape.md', 'story')).toThrow()
    expect(() => assertVerifierReadPath('story/missing.txt', 'story')).toThrow()

    const customReport = await verifyProject({
      project: { id: 'custom-root', files: customRootFiles },
      scenarios: [{ id: 'end', choices: [], expectedEnding: 'intro#start' }],
    })
    expect(customReport.executions[0]).toMatchObject({ status: 'passed', actualEnding: 'intro#start' })
    expect(parseVerifierReport(customReport)).toEqual(customReport)

    // Missing .txt chapter keeps ADV_PROJECT_CHAPTER_NOT_FOUND with displayPath instead of throwing.
    const missingTxtFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'missing-txt', format: 'adv-md', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({ chapters: [{ id: 'missing', sources: ['missing.txt'] }] }),
    }
    const missingReport = await verifyProject({
      project: { id: 'missing-txt', files: missingTxtFiles },
      scenarios: [{ id: 's1', choices: [], expectedEnding: 'missing#end' }],
    })
    const diag = missingReport.diagnostics.find(item => item.code === 'ADV_PROJECT_CHAPTER_NOT_FOUND')
    expect(diag).toBeDefined()
    expect(diag!.path).toBeUndefined()
    expect(diag!.displayPath).toBe('adv/missing.txt')
    expect(extractVerifierFindings(missingReport).find(item => item.code === 'ADV_PROJECT_CHAPTER_NOT_FOUND')?.source).toBeUndefined()

    // Long valid path (> 200 chars, <= 512 chars) round-trips cleanly.
    const chapterId = 'd'.repeat(100)
    const longChapterPath = `adv/chapters/${chapterId}/${'e'.repeat(100)}/ep1.adv.md`
    const longPathFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'long-path', format: 'adv-md', root: 'adv' }),
      [longChapterPath]: '# 长路径 {#final}\n\n结束。',
    }
    const longReport = await verifyProject({
      project: { id: 'long-path', files: longPathFiles },
      scenarios: [{ id: 'long', choices: [], expectedEnding: `${chapterId}#final` }],
    })
    expect(longReport.executions[0]?.status).toBe('passed')
    expect(parseVerifierReport(longReport)).toEqual(longReport)

    // S6: valid non-ASCII and space-containing custom roots work while traversal stays blocked.
    for (const root of ['剧情', 'my story']) {
      const files = {
        'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'unicode-root', format: 'adv-md', root }),
        [`${root}/chapters/intro.adv.md`]: '# 开场 {#start}\n\n结束。\n',
      }
      expect(() => assertVerifierReadPath(`${root}/chapters/intro.adv.md`, root)).not.toThrow()
      expect(() => assertVerifierWritePath(`${root}/chapters/intro.adv.md`, root)).not.toThrow()
      const unicodeReport = await verifyProject({
        project: { id: 'unicode-root', files },
        scenarios: [{ id: 'end', choices: [], expectedEnding: 'intro#start' }],
      })
      expect(unicodeReport.executions[0]).toMatchObject({ status: 'passed', actualEnding: 'intro#start' })
      expect(parseVerifierReport(unicodeReport)).toEqual(unicodeReport)
    }
    for (const unsafe of ['../escape.md', './adv/a.md', 'adv//a.md', 'adv/a\nb.md', 'adv\\a.md', 'C:/adv/a.md', '/adv/a.md', '   /a.md'])
      expect(() => assertVerifierReadPath(unsafe, 'adv')).toThrow()
  })

  it('returns evidence_limit for oversized observations or >256 choice options instead of throwing (N1)', async () => {
    const hugeLine = 'a'.repeat(VERIFIER_OBSERVATION_LIMITS.maxTextLength + 100)
    const hugeFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'huge-text', format: 'adv-md', root: 'adv' }),
      'adv/chapters/intro.adv.md': `# 开头 {#start}\n\n${hugeLine}\n`,
    }
    const hugeReport = await verifyProject(
      { project: { id: 'huge-text', files: hugeFiles }, scenarios: [{ id: 's1', choices: [], expectedEnding: 'intro#start' }] },
      { maxEvidenceBytes: 1024 * 1024 },
    )
    expect(hugeReport.executions[0]).toMatchObject({ status: 'blocked', code: 'evidence_limit' })

    const manyOptions = Array.from({ length: VERIFIER_OBSERVATION_LIMITS.maxOptions + 1 }, (_, index) => `- [选项${index}](intro#done)`).join('\n')
    const choiceFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'many-choices', format: 'adv-md', root: 'adv' }),
      'adv/chapters/intro.adv.md': `# 开头 {#start}\n\n${manyOptions}\n\n# 结束 {#done}\n\n完。`,
    }
    const choiceReport = await verifyProject(
      { project: { id: 'many-choices', files: choiceFiles }, scenarios: [{ id: 's1', choices: [0], expectedEnding: 'intro#done' }] },
      { maxEvidenceBytes: 1024 * 1024 },
    )
    expect(choiceReport.executions[0]).toMatchObject({ status: 'blocked', code: 'evidence_limit' })

    // N1: 225-char intermediate anchor returns evidence_limit without throwing.
    const longAnchorFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'long-anchor', format: 'adv-md', root: 'adv' }),
      'adv/chapters/intro.adv.md': `# 中间 {#${'a'.repeat(225)}}\n\n经过这里。\n\n# 结束 {#done}\n\n完。\n`,
    }
    const longAnchorReport = await verifyProject(
      { project: { id: 'long-anchor', files: longAnchorFiles }, scenarios: [{ id: 's1', choices: [], expectedEnding: 'intro#done' }] },
    )
    expect(longAnchorReport.executions[0]).toMatchObject({ status: 'blocked', code: 'evidence_limit' })

    // N1: 205-char chapter identifier returns evidence_limit without throwing.
    const longChapterId = 'c'.repeat(205)
    const longChapterFiles = {
      'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'long-ch', format: 'adv-md', root: 'adv' }),
      [`adv/chapters/${longChapterId}.adv.md`]: '# 开头 {#start}\n\n文本。\n',
      'adv/chapters/intro.adv.md': '# 结束 {#done}\n\n完。\n',
    }
    const longChapterReport = await verifyProject({
      project: { id: 'long-ch', files: longChapterFiles },
      scenarios: [{ id: 's1', choices: [], expectedEnding: 'intro#done' }],
    })
    expect(longChapterReport.executions[0]).toMatchObject({ status: 'blocked', code: 'evidence_limit' })

    // N1: multiple long plugin initialization errors stay within report budget without throwing.
    const longPluginVersion = '1'.repeat(4000)
    const longPluginFiles = {
      ...structuredClone(frozen.files),
      'adv/settings/game.json': JSON.stringify({
        entryChapterId: 'station',
        requiredPlugins: { foo: longPluginVersion },
      }),
    }
    const manyScenarios = Array.from({ length: 32 }, (_, index) => ({
      id: `s${index + 1}`,
      choices: [index % 2],
      expectedEnding: index % 2 === 0 ? 'stay#ending-stay' : 'leave#ending-leave',
    }))
    const longErrorsReport = await verifyProject({
      project: { id: frozen.id, files: longPluginFiles },
      scenarios: manyScenarios,
    })
    expect(longErrorsReport.executions).toHaveLength(32)
    expect(longErrorsReport.executions.every(item => item.status === 'blocked' && item.error?.code === 'ADV_RUNTIME_MISSING_PLUGIN')).toBe(true)
    expect(parseVerifierReport(longErrorsReport).executions).toHaveLength(32)
  })

  it('reports static diagnostics, passing-through headings, dotted addresses, and abort/limits honestly', async () => {
    const brokenFiles = { ...frozen.files, 'adv/chapters/station.adv.md': '# 车站 {#arrival}\n\n- [坏链接](missing#end)' }
    const broken = await verifyProject({ project: { id: frozen.id, files: brokenFiles }, scenarios: stationScenarios })
    expect(broken.diagnostics).toContainEqual(expect.objectContaining({
      code: 'ADV_RUNTIME_UNKNOWN_TARGET',
      path: 'adv/chapters/station.adv.md',
      line: 3,
    }))
    expect(broken.executions.every(item => item.code === 'compile_failed' && item.commands === 0 && item.trace.length === 0)).toBe(true)

    const passThroughFiles = {
      'adv.config.json': '{"schemaVersion":1,"root":"adv","format":"adv-md"}',
      'adv/chapters/intro.adv.md': '# 假结局 {#fake}\n\n还没有结束。\n\n# 真结局 {#real}\n\n继续到这里才结束。',
    }
    const passThrough = await verifyProject({
      project: { id: 'pass-through', files: passThroughFiles },
      scenarios: [{ id: 'misleading', choices: [], expectedEnding: 'intro#fake' }],
    })
    expect(passThrough.executions[0]).toMatchObject({
      status: 'failed',
      code: 'ending_mismatch',
      reachedExpected: true,
      terminalAddress: 'intro#end',
    })

    const dottedFiles = {
      'adv.config.json': '{"schemaVersion":1,"root":"adv","format":"adv-md"}',
      'adv/chapters/ep.1.adv.md': '# 结局 {#the.end}\n\n结束。',
    }
    const dotted = await verifyProject({
      project: { id: 'dotted', files: dottedFiles },
      scenarios: [{ id: 'dotted', choices: [], expectedEnding: 'ep.1#the.end' }],
    })
    expect(dotted.executions[0]).toMatchObject({ status: 'passed', actualEnding: 'ep.1#the.end' })

    const limited = await verifyProject({ project: { id: frozen.id, files: frozen.files }, scenarios: stationScenarios }, { maxTotalCommands: 1 })
    expect(limited.executions.every(item => item.code === 'command_limit')).toBe(true)
    expect(limited.executions.reduce((sum, item) => sum + item.commands, 0)).toBe(1)

    const validReport = await verifyProject({ project: { id: frozen.id, files: frozen.files }, scenarios: stationScenarios })
    expect(() => parseVerifierReport({ ...validReport, unverified: [] })).toThrow(/coverage/)
    expect(() => parseVerifierReport({ ...validReport, unverified: ['visual-rendering'] })).toThrow(/coverage/)
    expect(() => parseVerifierReport({ ...validReport, chargedMicroPoints: 0 })).toThrow(/authority/)
  })

  it('enforces kind-appropriate media readiness evidence and reports omission counts in summary (S2)', async () => {
    const files: Record<string, string> = {
      ...structuredClone(frozen.files),
      'adv/assets.json': JSON.stringify({ schemaVersion: 1, publicBaseUrl: 'https://assets.example.com/', assets: [{ id: 'bg/station', type: 'image', src: 'bg/station.png' }] }),
    }
    const canonicalRev = await computeCanonicalProjectRevision(files)
    const voiceCoverage: VerifierVoiceCoverage = createVerifierVoiceCoverage({
      snapshotRevision: canonicalRev,
      locale: 'zh-CN',
      complete: true,
      rows: [
        { address: 'station#line-1', lineId: 'line-1', speakerId: 'lin', source: { path: 'adv/chapters/station.adv.md', line: 3 }, status: 'missing', takes: 0, profileMissing: true },
        { address: 'station#line-2', lineId: 'line-2', speakerId: 'qiao', source: { path: 'adv/chapters/station.adv.md', line: 5 }, status: 'ready', takes: 1, profileMissing: false, selected: { takeId: 't1', assetId: 'voice/qiao-1', sha256: 'a'.repeat(64) } },
      ],
    })
    const mediaCoverage: VerifierMediaCoverage = createVerifierMediaCoverage({
      snapshotRevision: canonicalRev,
      complete: true,
      rows: [
        { assetId: 'bg/station', kind: 'image', status: 'ready', bindingPath: 'adv/assets.json', sha256: 'b'.repeat(64), dimensions: { width: 1920, height: 1080 } },
        { assetId: 'sfx/rain', kind: 'audio', status: 'stale', bindingPath: 'adv/assets.json', sha256: 'c'.repeat(64), durationMs: 2400, note: 'Source audio changed' },
      ],
    })

    const report = await verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectVoiceCoverage: async () => voiceCoverage,
      inspectMediaCoverage: async () => mediaCoverage,
    })

    expect(report.voiceCoverage).toEqual(voiceCoverage)
    expect(report.mediaCoverage).toEqual(mediaCoverage)
    expect(summarizeVerifierReport(report)).toMatchObject({
      voiceIssues: 1,
      mediaIssues: 1,
      voiceCoverage: { inspected: true, complete: true, issues: 1, rowsReturned: 2, rowsOmitted: 0 },
      mediaCoverage: { inspected: true, complete: true, issues: 1, rowsReturned: 2, rowsOmitted: 0 },
    })

    // Reject missing bindingPath / dimensions / durationMs and zero dimensions on ready rows.
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'bg/x', kind: 'image', status: 'ready', sha256: 'b'.repeat(64), dimensions: { width: 100, height: 100 } }] })).toThrow(/bindingPath/)
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'bg/x', kind: 'image', status: 'ready', bindingPath: 'adv/assets.json', sha256: 'b'.repeat(64) }] })).toThrow(/dimensions/)
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'bg/x', kind: 'image', status: 'ready', bindingPath: 'adv/assets.json', sha256: 'b'.repeat(64), dimensions: { width: 0, height: 100 } }] })).toThrow(/positive/)
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'sfx/x', kind: 'audio', status: 'ready', bindingPath: 'adv/assets.json', sha256: 'b'.repeat(64) }] })).toThrow(/durationMs/)
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'sfx/x', kind: 'audio', status: 'ready', bindingPath: 'adv/assets.json', sha256: 'b'.repeat(64), durationMs: 0 }] })).toThrow(/durationMs/)
    // S2: ready media bindingPath must exist in active snapshot and satisfy read path policy.
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectMediaCoverage: async () => createVerifierMediaCoverage({
        snapshotRevision: canonicalRev,
        complete: true,
        rows: [{ assetId: 'bg/outside', kind: 'image', status: 'ready', bindingPath: 'outside/not-present.json', sha256: 'b'.repeat(64), dimensions: { width: 100, height: 100 } }],
      }),
    })).rejects.toThrow(/Unsupported verifier source path|bindingPath/)
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectMediaCoverage: async () => createVerifierMediaCoverage({
        snapshotRevision: canonicalRev,
        complete: true,
        rows: [{ assetId: 'bg/missing', kind: 'image', status: 'ready', bindingPath: 'adv/missing.json', sha256: 'b'.repeat(64), dimensions: { width: 100, height: 100 } }],
      }),
    })).rejects.toThrow(/does not exist in snapshot/)

    // 150 missing media rows expose rowsOmitted and complete: false in summary.
    const manyMissing = createVerifierMediaCoverage({
      snapshotRevision: canonicalRev,
      complete: true,
      rows: Array.from({ length: 150 }, (_, index) => ({
        assetId: `bg/m-${index}`,
        kind: 'image' as const,
        status: 'missing' as const,
      })),
    })
    const omittedReport = await verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectMediaCoverage: async () => manyMissing,
    })
    expect(summarizeVerifierReport(omittedReport).mediaCoverage).toMatchObject({
      inspected: true,
      complete: false,
      issues: manyMissing.rows.length,
      rowsReturned: manyMissing.rows.length,
      rowsOmitted: manyMissing.rowsOmitted,
    })
    expect(manyMissing.rowsOmitted).toBeGreaterThan(0)

    // Reject snapshot mismatch and forged certifications.
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectVoiceCoverage: async () => ({ ...voiceCoverage, snapshotRevision: `sha256:${'0'.repeat(64)}` }),
    })).rejects.toThrow(/snapshot/)
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectMediaCoverage: async () => ({ ...mediaCoverage, snapshotRevision: `sha256:${'0'.repeat(64)}` }),
    })).rejects.toThrow(/snapshot/)
    expect(() => parseVerifierVoiceCoverage({ ...voiceCoverage, verification: 'server-certified' })).toThrow()
  })

  it('validates all narrative concerns/decisions before truncation and binds persisted decisions (S3)', async () => {
    const stationPath = 'adv/chapters/station.adv.md'
    const files: Record<string, string> = {
      ...frozen.files,
      [stationPath]: '# 雨夜车站 {#arrival}\n\n> 乔雨瞬移穿过了检票口。\n\n> 她听见远处传来末班车的铃声。\n\n- [留下线索](stay#ending-stay)\n- [登上末班车](leave#ending-leave)\n',
    }
    const confirmedConcern: VerifierNarrativeConcern = {
      id: 'c-teleport',
      path: stationPath,
      line: 3,
      expected: '世界观规定不存在超能力。',
      actual: '对白描述角色瞬移穿过检票口。',
      suggestion: '改为沿通道走到站台另一端。',
      evidence: {
        expected: { path: 'adv/world.md', line: 2, endLine: 2, text: '封闭的末班车站。时钟停在 23:17，下一班车可能带走一段记忆。科技水平与当代相同，不存在超能力。' },
        actual: { path: stationPath, line: 3, endLine: 3, text: '> 乔雨瞬移穿过了检票口。' },
      },
    }
    const dismissedConcern: VerifierNarrativeConcern = {
      id: 'c-bell-fp',
      path: stationPath,
      line: 5,
      expected: '车站已停止运营。',
      actual: '听到末班车铃声。',
      suggestion: '无需修改，本篇本身就是等待末班车。',
      evidence: {
        expected: { path: 'adv/world.md', line: 2, endLine: 2, text: '封闭的末班车站。时钟停在 23:17，下一班车可能带走一段记忆。科技水平与当代相同，不存在超能力。' },
        actual: { path: stationPath, line: 5, endLine: 5, text: '> 她听见远处传来末班车的铃声。' },
      },
    }

    const report = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
      narrative: {
        subjectId: 'fresh-reviewer-1',
        subjectFingerprint: 'sha256:fresh',
        concerns: [confirmedConcern, dismissedConcern],
        decisions: [
          { index: 0, status: 'confirmed', reason: '与当代无超能力设定冲突' },
          { index: 1, status: 'dismissed', reason: '误报：末班车本身即将进站' },
        ],
      },
    })

    expect(report.narrativeReview?.rows[0]?.decision).toMatchObject({
      status: 'confirmed',
      concernId: 'c-teleport',
      subjectFingerprint: 'sha256:fresh',
    })
    expect(() => assertVerifierNarrativeSource(report.narrativeReview!, files, {
      subjectId: 'fresh-reviewer-1',
      subjectFingerprint: 'sha256:fresh',
    })).not.toThrow()
    expect(() => assertVerifierNarrativeSource(report.narrativeReview!, files, {
      subjectFingerprint: 'sha256:other',
    })).toThrow(/VERIFIER_NARRATIVE_SOURCE_CONFLICT/)

    // Verify pure-JS concernDigest matches Web Crypto SHA-256.
    const expectedConcernDigestBuffer = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(report.narrativeReview!.rows[0]!.concern)),
    )
    const expectedConcernDigest = Array.from(new Uint8Array(expectedConcernDigestBuffer), b => b.toString(16).padStart(2, '0')).join('')
    expect(report.narrativeReview?.rows[0]?.decision?.concernDigest).toBe(expectedConcernDigest)

    // Tampered decision concernId or stripped bindings fail parsing and source assertion.
    const tampered = structuredClone(report.narrativeReview!)
    tampered.rows[0]!.decision!.concernId = 'wrong-concern'
    expect(() => parseVerifierNarrativeReview(tampered)).toThrow(/concernId/)

    const strippedConcernId = structuredClone(report.narrativeReview!)
    delete strippedConcernId.rows[0]!.decision!.concernId
    expect(() => parseVerifierNarrativeReview(strippedConcernId)).toThrow(/concernId/)
    expect(() => assertVerifierNarrativeSource(strippedConcernId, files)).toThrow(/concernId/)

    const strippedFingerprint = structuredClone(report.narrativeReview!)
    delete strippedFingerprint.rows[0]!.decision!.subjectFingerprint
    expect(() => parseVerifierNarrativeReview(strippedFingerprint)).toThrow(/subjectFingerprint/)

    // S3: substituting interpretation while keeping quotes, concernId and subjectFingerprint is rejected.
    const substitutedInterpretation = structuredClone(report.narrativeReview!)
    substitutedInterpretation.rows[0]!.concern.actual = '被替换的解释文本。'
    expect(() => parseVerifierNarrativeReview(substitutedInterpretation)).toThrow(/concernDigest/)
    expect(() => assertVerifierNarrativeSource(substitutedInterpretation, files)).toThrow(/concernDigest/)
    // Even if concernDigest is recomputed, canonical concern comparison rejects substitution.
    const recomputedDigestBuf = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(substitutedInterpretation.rows[0]!.concern)),
    )
    substitutedInterpretation.rows[0]!.decision!.concernDigest = Array.from(new Uint8Array(recomputedDigestBuf), b => b.toString(16).padStart(2, '0')).join('')
    expect(() => assertVerifierNarrativeSource(substitutedInterpretation, files, {
      subjectId: 'fresh-reviewer-1',
      subjectFingerprint: 'sha256:fresh',
      concerns: [confirmedConcern, dismissedConcern],
    })).toThrow(/concern content mismatch/)

    // Large first concern pushing row 1 past the 16 KiB limit must NOT skip validating row 1's stale confirmation.
    const hugePadding = '记'.repeat(3900)
    const hugeConcerns: VerifierNarrativeConcern[] = [
      { ...dismissedConcern, id: 'big-0', expected: hugePadding, actual: hugePadding, suggestion: hugePadding },
      { ...dismissedConcern, id: 'big-1', expected: hugePadding, actual: hugePadding, suggestion: hugePadding },
      {
        ...confirmedConcern,
        id: 'stale-2',
        evidence: {
          expected: { ...confirmedConcern.evidence!.expected, text: '已过期的引文。' },
          actual: confirmedConcern.evidence!.actual,
        },
      },
    ]
    const snapshot = { revision: report.snapshotRevision, files }
    expect(() => createVerifierNarrativeReview({
      concerns: hugeConcerns,
      decisions: [{ index: 2, status: 'confirmed', reason: '超预算后仍应校验' }],
    }, snapshot)).toThrow(/VERIFIER_NARRATIVE_SOURCE_CONFLICT/)

    // CRLF normalization works for quote matching.
    const crlfFiles = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, content.replace(/\n/g, '\r\n')]))
    expect(parseVerifierNarrativeConcern(confirmedConcern, crlfFiles)).toEqual(confirmedConcern)

    // Unanchored quotes cannot be confirmed.
    const { evidence: _evidence, ...unanchored } = confirmedConcern
    expect(() => createVerifierNarrativeReview({
      concerns: [unanchored],
      decisions: [{ index: 0, status: 'confirmed', reason: '不能确认无引文疑点' }],
    }, snapshot)).toThrow(/VERIFIER_NARRATIVE_SOURCE_CONFLICT/)
    const unanchoredReview = createVerifierNarrativeReview({
      concerns: [unanchored],
      decisions: [{ index: 0, status: 'dismissed', reason: '缺少源码证据，排除误报' }],
    }, snapshot)
    expect(unanchoredReview.rows[0]?.sourceStatus).toBe('unanchored')
    expect(parseVerifierNarrativeReview(unanchoredReview)).toEqual(unanchoredReview)
  })

  it('produces S7 evaluation metrics with strict compilation, frozen-case alignment, one-to-one matching, honest accounting, and FDR (M7, M8, S4, S5)', async () => {
    const stationPath = 'adv/chapters/station.adv.md'
    const files: Record<string, string> = {
      ...frozen.files,
      [stationPath]: '# 雨夜车站 {#arrival}\n\n> 乔雨瞬移穿过了检票口。\n\n> 她听见远处传来末班车的铃声。\n\n- [留下线索](stay#ending-stay)\n- [登上末班车](leave#ending-leave)\n',
    }
    const confirmedConcern: VerifierNarrativeConcern = {
      path: stationPath,
      line: 3,
      expected: '世界观规定不存在超能力。',
      actual: '角色瞬移。',
      suggestion: '改为步行。',
      evidence: {
        expected: { path: 'adv/world.md', line: 2, endLine: 2, text: '封闭的末班车站。时钟停在 23:17，下一班车可能带走一段记忆。科技水平与当代相同，不存在超能力。' },
        actual: { path: stationPath, line: 3, endLine: 3, text: '> 乔雨瞬移穿过了检票口。' },
      },
    }
    const dismissedConcern: VerifierNarrativeConcern = {
      path: stationPath,
      line: 5,
      expected: '车站已停止运营。',
      actual: '听到末班车铃声。',
      suggestion: '无需修改。',
      evidence: {
        expected: { path: 'adv/world.md', line: 2, endLine: 2, text: '封闭的末班车站。时钟停在 23:17，下一班车可能带走一段记忆。科技水平与当代相同，不存在超能力。' },
        actual: { path: stationPath, line: 5, endLine: 5, text: '> 她听见远处传来末班车的铃声。' },
      },
    }
    const report1 = await verifyProject({
      project: { id: frozen.id, files },
      scenarios: stationScenarios,
      narrative: {
        concerns: [confirmedConcern, dismissedConcern],
        decisions: [
          { index: 0, status: 'confirmed', reason: '确有设定冲突' },
          { index: 1, status: 'dismissed', reason: '误报' },
        ],
      },
    })

    const metrics1 = buildVerifierEvaluationMetrics({
      caseId: 'rain-night-station-v2',
      category: 'short-story',
      seed: 1729,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: report1.baselineRevision,
      outcome: 'completed',
      report: report1,
      frozenCase: {
        projectId: frozen.id,
        scenarios: stationScenarios,
        inputFingerprint: report1.baselineRevision,
        expectedBaselineRevision: report1.baselineRevision,
      },
      expectedDefects: [
        { kind: 'narrative', path: stationPath, line: 3 },
        { kind: 'execution', code: 'ending_mismatch' },
      ],
      retestPassed: 1,
      consumption: {
        inputTokens: 1000,
        outputTokens: 400,
        totalTokens: 1400,
        costMicroCny: 2500,
        toolCalls: 4,
        latencyMs: 1200,
        reworkRounds: 1,
      },
      author: { edits: 2, confirmations: 1, repeatedInstructions: 0 },
      evidence: ['verifier-report-1.json'],
    })

    // Type-compatibility check with existing @advjs/agent/evaluation contract.
    const compatible: CreativeEvaluationResult = metrics1.result!
    expect(compatible.usability).toEqual({
      compiled: true,
      referencesValid: true,
      specifiedEndingsReached: 2,
      mediaPlayback: 'unverified',
    })
    expect(compatible.defects).toEqual({
      expected: 2,
      detected: 1,
      falsePositives: 1,
      retestPassed: 1,
    })
    expect(metrics1.falsePositiveBasis).toBe('inferred-from-dismissed-narrative')
    expect(metrics1.rates).toEqual({
      endingPassRate: 1,
      defectRecall: 0.5,
      falseDiscoveryRate: 0.5,
    })
    expect(metrics1.accounting).toMatchObject({
      consumptionComplete: true,
      authorComplete: true,
      evidencePresent: true,
      costMode: 'measured',
      missingFields: [],
    })

    // M7: omitting frozenCase is rejected by default; explicit non-comparable runs are excluded from suite aggregation.
    const dupStayReport = await verifyProject({
      project: { id: frozen.id, files: frozen.files },
      scenarios: [
        { id: 'stay', choices: [0], expectedEnding: 'stay#ending-stay' },
        { id: 'leave', choices: [0], expectedEnding: 'stay#ending-stay' },
      ],
    })
    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'missing-frozen-case',
      category: 'short-story',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: dupStayReport.baselineRevision,
      outcome: 'completed',
      report: dupStayReport,
    })).toThrow(/frozenCase/)
    const nonComparable = buildVerifierEvaluationMetrics({
      caseId: 'ad-hoc-non-comparable',
      category: 'short-story',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: dupStayReport.baselineRevision,
      outcome: 'completed',
      report: dupStayReport,
      allowNonComparable: true,
    })
    expect(nonComparable.comparable).toBe(false)
    expect(nonComparable.baselineEligible).toBe(false)
    expect(nonComparable.result).toBeUndefined()
    expect(nonComparable.nonComparableReasons).toContain('missing-frozen-case')

    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'bad-scenarios',
      category: 'short-story',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: dupStayReport.baselineRevision,
      outcome: 'completed',
      report: dupStayReport,
      frozenCase: {
        projectId: frozen.id,
        scenarios: stationScenarios,
        inputFingerprint: dupStayReport.baselineRevision,
      },
    })).toThrow(/expectedEnding mismatch/)

    // M7: strict compilation rejects empty assets.json by default; pairing strictReport + relaxed playtest reproduces S7 baseline.
    const emptyAssetFiles = {
      ...frozen.files,
      'adv/assets.json': JSON.stringify({ schemaVersion: 1, publicBaseUrl: 'https://assets.example.com/', assets: [] }),
    }
    const strictEmpty = await verifyProject({ project: { id: frozen.id, files: emptyAssetFiles }, scenarios: stationScenarios })
    expect(strictEmpty.compilationMode).toBe('strict')
    expect(strictEmpty.program).toBeUndefined()
    expect(strictEmpty.diagnostics.some(item => item.severity === 'error')).toBe(true)

    const relaxedEmpty = await verifyProject(
      { project: { id: frozen.id, files: emptyAssetFiles }, scenarios: stationScenarios },
      { allowEmptyAssetManifest: true },
    )
    expect(relaxedEmpty.compilationMode).toBe('relaxed')
    expect(relaxedEmpty.program).toBeDefined()
    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'relaxed-reject',
      category: 'local',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: relaxedEmpty.baselineRevision,
      outcome: 'completed',
      report: relaxedEmpty,
      frozenCase: {
        projectId: frozen.id,
        scenarios: stationScenarios,
        inputFingerprint: relaxedEmpty.baselineRevision,
      },
    })).toThrow(/strict compilation/)

    const pairedEmpty = buildVerifierEvaluationMetrics({
      caseId: 'empty-manifest-paired',
      category: 'short-story',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: relaxedEmpty.baselineRevision,
      outcome: 'completed',
      strictReport: strictEmpty,
      report: relaxedEmpty,
      frozenCase: {
        projectId: frozen.id,
        scenarios: stationScenarios,
        inputFingerprint: relaxedEmpty.baselineRevision,
      },
      consumption: { inputTokens: 100, outputTokens: 50, costMicroCny: 0, toolCalls: 1, latencyMs: 50, reworkRounds: 0 },
      author: { edits: 0, confirmations: 0, repeatedInstructions: 0 },
      declaredZeroCostFixture: true,
      evidence: ['paired-report.json'],
    })
    expect(pairedEmpty.usability.compiled).toBe(false)
    expect(pairedEmpty.usability.specifiedEndingsReached).toBe(2)
    expect(pairedEmpty.outcome).toBe('generation-quality')
    expect(pairedEmpty.comparable).toBe(true)
    expect(pairedEmpty.result).toBeDefined()

    const relaxedOnly = buildVerifierEvaluationMetrics({
      caseId: 'relaxed-only',
      category: 'local',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: relaxedEmpty.baselineRevision,
      outcome: 'completed',
      report: relaxedEmpty,
      frozenCase: {
        projectId: frozen.id,
        scenarios: stationScenarios,
        inputFingerprint: relaxedEmpty.baselineRevision,
      },
      allowRelaxedCompilation: true,
    })
    expect(relaxedOnly.comparable).toBe(false)
    expect(relaxedOnly.baselineEligible).toBe(false)
    expect(relaxedOnly.nonComparableReasons).toContain('relaxed-compilation')

    // Second case with 0/2 endings passed verifies outcome auto-downgrade and suite aggregation.
    const swappedStation = frozen.files[stationPath]
      .replace('stay#ending-stay', '__TMP_LEAVE__')
      .replace('leave#ending-leave', 'stay#ending-stay')
      .replace('__TMP_LEAVE__', 'leave#ending-leave')
    const report2 = await verifyProject({
      project: { id: frozen.id, files: { ...frozen.files, [stationPath]: swappedStation } },
      scenarios: stationScenarios,
    })
    const metrics2 = buildVerifierEvaluationMetrics({
      caseId: 'rain-night-station-swapped',
      category: 'local',
      seed: 2718,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: report2.baselineRevision,
      outcome: 'completed',
      report: report2,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report2.baselineRevision },
      expectedDefects: [{ kind: 'execution', code: 'ending_mismatch' }],
      consumption: { inputTokens: 500, outputTokens: 200, costMicroCny: 900, toolCalls: 2, latencyMs: 600, reworkRounds: 0 },
      author: { edits: 1, confirmations: 0, repeatedInstructions: 1 },
    })
    expect(metrics2.outcome).toBe('generation-quality')
    expect(metrics2.comparable).toBe(false)
    expect(metrics2.result).toBeUndefined()
    expect(metrics2.nonComparableReasons).toContain('missing-evidence')
    expect(metrics2.endings).toEqual({ passed: 0, total: 2 })
    expect(metrics2.rates.endingPassRate).toBe(0)
    expect(metrics2.rates.defectRecall).toBe(1)

    // S4: evidence-free passing case with complete accounting cannot emit comparable result or 'completed'.
    const noEvidencePass = buildVerifierEvaluationMetrics({
      caseId: 'no-evidence-pass',
      category: 'short-story',
      seed: 1,
      mode: 'B',
      versions: baseVersions,
      inputFingerprint: report1.baselineRevision,
      outcome: 'completed',
      report: report1,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report1.baselineRevision },
      consumption: { inputTokens: 100, outputTokens: 50, costMicroCny: 0, toolCalls: 1, latencyMs: 50, reworkRounds: 0 },
      author: { edits: 0, confirmations: 0, repeatedInstructions: 0 },
      declaredZeroCostFixture: true,
      evidence: [],
    })
    expect(noEvidencePass.comparable).toBe(false)
    expect(noEvidencePass.result).toBeUndefined()
    expect(noEvidencePass.outcome).toBe('generation-quality')

    // M8: empty matcher rejected, one-to-one assignment prevents double counting, and conflicting explicit overrides throw.
    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'empty-matcher',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: report2.baselineRevision,
      outcome: 'generation-quality',
      report: report2,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report2.baselineRevision },
      expectedDefects: [{}],
    })).toThrow(/Empty defect matcher/)

    const singleMismatchReport = await verifyProject({
      project: { id: frozen.id, files: { ...frozen.files, [stationPath]: swappedStation } },
      scenarios: [stationScenarios[0]!],
    })
    const oneToOne = buildVerifierEvaluationMetrics({
      caseId: 'one-to-one',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: singleMismatchReport.baselineRevision,
      outcome: 'generation-quality',
      report: singleMismatchReport,
      frozenCase: { projectId: frozen.id, scenarios: [stationScenarios[0]!], inputFingerprint: singleMismatchReport.baselineRevision },
      expectedDefects: [
        { kind: 'execution' },
        { code: 'ending_mismatch' },
      ],
    })
    expect(oneToOne.defects).toMatchObject({ expected: 2, detected: 1 })
    expect(oneToOne.defectCountBasis).toBe('matcher-derived')
    expect(oneToOne.rates.defectRecall).toBe(0.5)

    // M8: explicit detectedDefects conflicting with matchers is rejected; retestPassed > detected is rejected.
    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'conflicting-override',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: singleMismatchReport.baselineRevision,
      outcome: 'generation-quality',
      report: singleMismatchReport,
      frozenCase: { projectId: frozen.id, scenarios: [stationScenarios[0]!], inputFingerprint: singleMismatchReport.baselineRevision },
      expectedDefects: [
        { kind: 'execution' },
        { code: 'ending_mismatch' },
      ],
      detectedDefects: 2,
    })).toThrow(/Conflicting detectedDefects/)
    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'inflated-retest',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: singleMismatchReport.baselineRevision,
      outcome: 'generation-quality',
      report: singleMismatchReport,
      frozenCase: { projectId: frozen.id, scenarios: [stationScenarios[0]!], inputFingerprint: singleMismatchReport.baselineRevision },
      expectedDefects: [{ code: 'ending_mismatch' }],
      retestPassed: 99,
    })).toThrow(/retestPassed/)

    // Augmenting-path bipartite match check: matcher 0 matches both findings, matcher 1 matches only execution:0.
    const augmenting = buildVerifierEvaluationMetrics({
      caseId: 'augmenting-match',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: report2.baselineRevision,
      outcome: 'generation-quality',
      report: report2,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report2.baselineRevision },
      expectedDefects: [
        { kind: 'execution', code: 'ending_mismatch' },
        { id: 'execution:0' },
      ],
    })
    expect(augmenting.defects).toMatchObject({ expected: 2, detected: 2 })
    expect(augmenting.rates.defectRecall).toBe(1)

    expect(() => buildVerifierEvaluationMetrics({
      caseId: 'inflated-count',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: report2.baselineRevision,
      outcome: 'generation-quality',
      report: report2,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report2.baselineRevision },
      expectedDefects: 1,
      detectedDefects: 10,
    })).toThrow(RangeError)

    // S4: missing accounting stays undefined and declared zero-cost offline fixtures are distinguished.
    expect(oneToOne.result).toBeUndefined()
    expect(oneToOne.consumption.costMicroCny).toBeUndefined()
    expect(oneToOne.author.edits).toBeUndefined()
    expect(oneToOne.accounting.costMode).toBe('unmeasured')
    expect(oneToOne.accounting.missingFields).toContain('consumption.costMicroCny')
    expect(oneToOne.accounting.missingFields).toContain('author.edits')

    const declaredZero = buildVerifierEvaluationMetrics({
      caseId: 'zero-cost-fixture',
      category: 'local',
      seed: 1,
      mode: 'A',
      versions: baseVersions,
      inputFingerprint: report2.baselineRevision,
      outcome: 'generation-quality',
      report: report2,
      frozenCase: { projectId: frozen.id, scenarios: stationScenarios, inputFingerprint: report2.baselineRevision },
      consumption: { inputTokens: 0, outputTokens: 0, costMicroCny: 0, toolCalls: 0, latencyMs: 0, reworkRounds: 0 },
      author: { edits: 0, confirmations: 0, repeatedInstructions: 0 },
      declaredZeroCostFixture: true,
      evidence: ['offline.json'],
    })
    expect(declaredZero.accounting.costMode).toBe('declared-zero-offline-fixture')
    expect(declaredZero.result?.consumption.costMicroCny).toBe(0)

    const suite = summarizeVerifierEvaluationSuite([metrics1, metrics2, nonComparable, relaxedOnly])
    expect(suite).toMatchObject({
      caseCount: 2,
      comparableCount: 1,
      excludedNonComparableCount: 2,
      completedCount: 1,
      compiledCount: 2,
      referencesValidCount: 2,
      completeAccountingCount: 2,
      declaredZeroCostCount: 0,
      missingEvidenceCount: 1,
      specifiedEndings: { passed: 2, total: 4, passRate: 0.5 },
      defects: {
        expected: 3,
        detected: 2,
        recall: 2 / 3,
        falsePositives: 1,
        falseDiscoveryRate: 1 / 3,
        retestPassed: 1,
      },
      consumption: {
        inputTokens: 1500,
        outputTokens: 600,
        totalTokens: 2100,
        costMicroCny: 3400,
        toolCalls: 6,
        latencyMs: 1800,
        reworkRounds: 1,
      },
      author: { edits: 3, confirmations: 1, repeatedInstructions: 1 },
      unmeasuredFields: [],
      unverified: VERIFIER_UNVERIFIED_SCOPES,
    })

    const partialSuite = summarizeVerifierEvaluationSuite([metrics1, oneToOne])
    expect(partialSuite.consumption.costMicroCny).toBeUndefined()
    expect(partialSuite.author.edits).toBeUndefined()
    expect(partialSuite.unmeasuredFields).toContain('consumption.costMicroCny')
  })
})
