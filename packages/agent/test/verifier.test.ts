import type { VerifierMediaCoverage, VerifierNarrativeConcern, VerifierScenario, VerifierVoiceCoverage } from '../src'
import type { CreativeEvaluationResult } from '../src/evaluation/creative-team'
import { compileProject } from '@advjs/core'
import { describe, expect, it } from 'vitest'
import {
  assertVerifierNarrativeSource,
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
    expect(report.unverified).toContain('visual-rendering')
    expect(report.unverified).toContain('audio-playback')
    expect(report.unverified).toContain('host-activities')
    expect(report.unverified).toContain('narrative-consistency')
    expect(report.unverified).toContain('unspecified-paths')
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
      voiceIssues: 0,
      mediaIssues: 0,
      unverified: VERIFIER_UNVERIFIED_SCOPES,
    })
    expect(parseVerifierReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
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

    const abort = new AbortController()
    abort.abort()
    const cancelled = await verifyProject({ project: { id: frozen.id, files: frozen.files }, scenarios: stationScenarios }, { signal: abort.signal })
    expect(cancelled.executions.every(item => item.status === 'cancelled' && item.commands === 0)).toBe(true)

    const limited = await verifyProject({ project: { id: frozen.id, files: frozen.files }, scenarios: stationScenarios }, { maxTotalCommands: 1 })
    expect(limited.executions.every(item => item.code === 'command_limit')).toBe(true)
    expect(limited.executions.reduce((sum, item) => sum + item.commands, 0)).toBe(1)

    const validReport = await verifyProject({ project: { id: frozen.id, files: frozen.files }, scenarios: stationScenarios })
    expect(() => parseVerifierReport({ ...validReport, unverified: [] })).toThrow(/coverage/)
    expect(() => parseVerifierReport({ ...validReport, unverified: ['visual-rendering'] })).toThrow(/coverage/)
    expect(() => parseVerifierReport({ ...validReport, chargedMicroPoints: 0 })).toThrow(/authority/)
  })

  it('supports pluggable voice and media coverage hooks without forging playback certification', async () => {
    const files = structuredClone(frozen.files)
    const canonicalRev = await computeCanonicalProjectRevision(files)
    const seenContexts: unknown[] = []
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
      inspectVoiceCoverage: async (ctx) => {
        seenContexts.push(ctx)
        return voiceCoverage
      },
      inspectMediaCoverage: async () => mediaCoverage,
    })

    expect(seenContexts).toEqual([{ projectId: frozen.id, revisionScheme: 'canonical-v1', revision: canonicalRev, files }])
    expect(report.executions.every(item => item.status === 'passed')).toBe(true)
    expect(report.voiceCoverage).toEqual(voiceCoverage)
    expect(report.mediaCoverage).toEqual(mediaCoverage)
    expect(report.unverified).toContain('audio-playback')
    expect(report.unverified).toContain('visual-rendering')

    const findings = extractVerifierFindings(report)
    expect(findings).toContainEqual(expect.objectContaining({ kind: 'voice', code: 'ADV_VERIFIER_VOICE_MISSING' }))
    expect(findings).toContainEqual(expect.objectContaining({ kind: 'media', code: 'ADV_VERIFIER_MEDIA_STALE' }))
    expect(summarizeVerifierReport(report)).toMatchObject({ voiceIssues: 1, mediaIssues: 1 })

    // Reject snapshot mismatch and forged certifications.
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectVoiceCoverage: async () => ({ ...voiceCoverage, snapshotRevision: `sha256:${'0'.repeat(64)}` }),
    })).rejects.toThrow(/snapshot/)
    await expect(verifyProject({ project: { id: frozen.id, files }, scenarios: stationScenarios }, {
      inspectMediaCoverage: async () => ({ ...mediaCoverage, snapshotRevision: `sha256:${'0'.repeat(64)}` }),
    })).rejects.toThrow(/snapshot/)
    expect(() => parseVerifierVoiceCoverage({ ...voiceCoverage, verification: 'server-certified' })).toThrow()
    expect(() => parseVerifierMediaCoverage({ ...mediaCoverage, rows: [{ assetId: 'bg/x', kind: 'image', status: 'ready' }] })).toThrow()
  })

  it('tracks paired source quotes with confirm/dismiss decisions and rejects unverified confirmations', async () => {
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

    expect(report.narrativeReview?.rows.map(row => [row.sourceStatus, row.decision?.status])).toEqual([
      ['matched', 'confirmed'],
      ['matched', 'dismissed'],
    ])
    const narrativeFindings = extractVerifierFindings(report).filter(item => item.kind === 'narrative')
    expect(narrativeFindings).toHaveLength(1)
    expect(narrativeFindings[0]).toMatchObject({
      id: 'narrative:0',
      code: 'ADV_VERIFIER_NARRATIVE_AUTHOR_CONFIRMED',
      source: { path: stationPath, line: 3 },
      relatedSources: [
        { path: 'adv/world.md', line: 2 },
        { path: stationPath, line: 3 },
      ],
    })
    expect(() => assertVerifierNarrativeSource(report.narrativeReview!, files)).not.toThrow()
    expect(report.unverified).toContain('narrative-consistency')

    // CRLF normalization works for quote matching.
    const crlfFiles = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, content.replace(/\n/g, '\r\n')]))
    expect(parseVerifierNarrativeConcern(confirmedConcern, crlfFiles)).toEqual(confirmedConcern)

    // Unanchored or changed quotes cannot be confirmed.
    const { evidence: _evidence, ...unanchored } = confirmedConcern
    const snapshot = { revision: report.snapshotRevision, files }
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

  it('produces S7 evaluation metrics compatible with CreativeEvaluationResult and suite aggregation', async () => {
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
    const compatible: CreativeEvaluationResult = metrics1.result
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
    expect(metrics1.rates).toEqual({
      endingPassRate: 1,
      defectRecall: 0.5,
      falsePositiveRate: 0.5,
    })
    expect(metrics1.narrative).toEqual({
      total: 2,
      confirmed: 1,
      dismissed: 1,
      pending: 0,
      matched: 2,
      unanchored: 0,
      changed: 0,
    })

    // Second case with 0/2 endings passed verifies suite aggregation doesn't drop failed scenarios.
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
      outcome: 'generation-quality',
      report: report2,
      expectedDefects: [{ kind: 'execution', code: 'ending_mismatch' }],
      consumption: { inputTokens: 500, outputTokens: 200, costMicroCny: 900, toolCalls: 2, latencyMs: 600, reworkRounds: 0 },
      author: { edits: 1, confirmations: 0, repeatedInstructions: 1 },
    })
    expect(metrics2.endings).toEqual({ passed: 0, total: 2 })
    expect(metrics2.rates.endingPassRate).toBe(0)
    expect(metrics2.rates.defectRecall).toBe(1)

    const suite = summarizeVerifierEvaluationSuite([metrics1, metrics2])
    expect(suite).toMatchObject({
      caseCount: 2,
      completedCount: 1,
      compiledCount: 2,
      referencesValidCount: 2,
      specifiedEndings: { passed: 2, total: 4, passRate: 0.5 },
      defects: {
        expected: 3,
        detected: 2,
        recall: 2 / 3,
        falsePositives: 1,
        falsePositiveRate: 1 / 3,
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
      unverified: VERIFIER_UNVERIFIED_SCOPES,
    })
  })
})
