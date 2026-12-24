import { describe, expect, it } from 'vitest'
import {
  assertJointAuthority,
  computeCanonicalProjectRevision,
  evaluateJointAuthority,
  evaluateMediaCandidateReuse,
  evaluateMediaJobAdmission,
  JOINT_AUTHORITY_ARTIFACT_KINDS,
  JOINT_AUTHORITY_TOOLS,
  JOINT_HOST_CAPABILITIES,
  MEDIA_HARD_LIMITS,
  MEDIA_IMAGE_MIME_TYPES,
  MEDIA_LIFECYCLE_STATES,
  MEDIA_ORIGIN_KINDS,
  MEDIA_TARGET_KINDS,
  MEDIA_VOICE_MIME_TYPES,
  MediaLifecycleError,
  parseMediaCandidateEvidence,
  planMediaCandidateUndo,
  prepareAuthoringMediaCandidate,
} from '../src'

const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)
const SHA_FP = 'c'.repeat(64)
const SHA_REV = 'd'.repeat(64)
const LINE_ID = 'line_11111111-1111-4111-8111-111111111111'
const TAKE_ID_1 = 'take_22222222-2222-4222-8222-222222222222'
const TAKE_ID_2 = 'take_33333333-3333-4333-8333-333333333333'

function baseProject(root = 'adv'): Record<string, string> {
  return {
    'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'demo', format: 'adv-md', root }),
    [`${root}/world.md`]: '# World\nRainy night station.\n',
    [`${root}/characters/lin.character.md`]: '---\nid: lin\nname: 林舟\n---\nStation attendant.\n',
    [`${root}/scenes/station.md`]: '---\nid: station\nname: Station\n---\nQuiet platform body.\n',
    [`${root}/chapters/01.adv.md`]: `# 开场 {#start}\n\n林舟：「列车还没到。」 {#${LINE_ID}}\n`,
    [`${root}/chapters/02.adv.md`]: '# 尾声 {#epilogue}\n\n无关章节正文。\n',
    [`${root}/settings/game.json`]: '{"entryChapterId":"01"}\n',
    [`${root}/audio/voice-profiles.json`]: '{"narrator":{}}\n',
    [`${root}/audio/pronunciation.json`]: '{}\n',
    [`${root}/audio/consent.md`]: '# Voice Consent\nApproved.\n',
    'README.md': '# Demo\n',
  }
}

function emptyCatalog(projectId = 'demo', root = 'adv') {
  return {
    schemaVersion: 2,
    id: projectId,
    defaultProfile: 'local',
    profiles: {
      local: { provider: 'project', root: `${root}/assets` },
    },
    assets: [] as Record<string, unknown>[],
  }
}

describe('media lifecycle, exact dependencies, and S6 joint authority (P5)', () => {
  it('freezes all exported media and joint authority constant tables at runtime', () => {
    for (const constant of [
      MEDIA_ORIGIN_KINDS,
      MEDIA_TARGET_KINDS,
      MEDIA_LIFECYCLE_STATES,
      MEDIA_IMAGE_MIME_TYPES,
      MEDIA_VOICE_MIME_TYPES,
      MEDIA_HARD_LIMITS,
      JOINT_AUTHORITY_TOOLS,
      JOINT_AUTHORITY_ARTIFACT_KINDS,
      JOINT_HOST_CAPABILITIES,
    ]) {
      expect(Object.isFrozen(constant)).toBe(true)
    }
  })

  it('prepares image background candidate, stays reusable after unrelated edits, turns stale on scene edit, and preserves binary bytes on undo', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())
    const nextCatalog = emptyCatalog()
    nextCatalog.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'background',
      path: 'bg/station.webp',
      sha256: SHA_A,
      bytes: 12345,
      mimeType: 'image/webp',
      width: 1280,
      height: 720,
      sceneId: 'station',
    })
    const nextScene = '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n'

    const candidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', revision: await computeCanonicalProjectRevision(files), files },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(nextCatalog),
        'adv/scenes/station.md': nextScene,
      },
      dimensions: { width: 1280, height: 720 },
      reason: 'Import background WebP',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media'],
    })

    expect(Object.isFrozen(candidate)).toBe(true)
    expect(candidate.origin.kind).toBe('manual-import')
    expect(candidate.evidence.verification).toBe('author-host')
    expect(candidate.evidence.mediaPath).toBe('adv/assets/bg/station.webp')
    expect(candidate.requiredHostCapabilities).toEqual(['catalog-media', 'modify-source'])

    // Unrelated chapter edit leaves the candidate reusable.
    const unrelatedEdit = { ...files, 'adv/chapters/02.adv.md': '# 尾声 {#epilogue}\n\n新的无关内容。\n' }
    expect(evaluateMediaCandidateReuse(candidate, unrelatedEdit)).toEqual({ status: 'reusable' })

    // Relevant scene edit turns the candidate stale with exact dependency reporting.
    const sceneEdit = { ...files, 'adv/scenes/station.md': '---\nid: station\nname: Station Renamed\n---\nQuiet platform body.\n' }
    expect(evaluateMediaCandidateReuse(candidate, sceneEdit)).toEqual({
      status: 'stale',
      changedDependencies: ['adv/scenes/station.md'],
    })

    // Once adopted, reuse reports already_adopted and undo preserves binary mediaPath.
    const adopted = { ...files, 'adv/assets.json': JSON.stringify(nextCatalog), 'adv/scenes/station.md': nextScene }
    expect(evaluateMediaCandidateReuse(candidate, adopted)).toEqual({ status: 'already_adopted' })

    const undoPlan = planMediaCandidateUndo(candidate, adopted)
    expect(undoPlan.preservedMediaPaths).toEqual(['adv/assets/bg/station.webp'])
    expect(undoPlan.changes.map(item => item.path)).toEqual(['adv/assets.json', 'adv/scenes/station.md'])

    // Post-adoption edit blocks destructive undo.
    const conflicted = { ...adopted, 'adv/scenes/station.md': '---\nid: station\nname: Later Edit\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n' }
    expect(() => planMediaCandidateUndo(candidate, conflicted)).toThrowError(MediaLifecycleError)
  })

  it('rejects duplicate character expression bindings and supports custom project root', async () => {
    const files = baseProject('剧情')
    const catalog = emptyCatalog('demo', '剧情')
    catalog.assets.push({
      id: 'char-lin-default',
      type: 'image',
      kind: 'character',
      path: 'characters/lin.png',
      sha256: SHA_A,
      bytes: 2048,
      mimeType: 'image/png',
      width: 512,
      height: 512,
      characterId: 'lin',
      expression: 'default',
    })
    files['剧情/assets.json'] = JSON.stringify(catalog)

    const dupCatalog = structuredClone(catalog)
    dupCatalog.assets.push({
      id: 'char-lin-dup',
      type: 'image',
      kind: 'character',
      path: 'characters/lin-2.png',
      sha256: SHA_B,
      bytes: 2048,
      mimeType: 'image/png',
      width: 512,
      height: 512,
      characterId: 'lin',
      expression: 'default',
    })

    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: 'char-lin-dup', characterId: 'lin', expression: 'default' },
      writes: { '剧情/assets.json': JSON.stringify(dupCatalog) },
      dimensions: { width: 512, height: 512 },
      reason: 'Duplicate binding must fail',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_binding' })

    const smileCatalog = structuredClone(catalog)
    smileCatalog.assets.push({
      id: 'char-lin-smile',
      type: 'image',
      kind: 'character',
      path: 'characters/lin-smile.png',
      sha256: SHA_B,
      bytes: 2048,
      mimeType: 'image/png',
      width: 512,
      height: 512,
      characterId: 'lin',
      expression: 'smile',
    })
    const candidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'expression', assetId: 'char-lin-smile', characterId: 'lin', expression: 'smile' },
      writes: { '剧情/assets.json': JSON.stringify(smileCatalog) },
      dimensions: { width: 512, height: 512 },
      reason: 'Add smile expression in custom Unicode root',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })
    expect(candidate.evidence.mediaPath).toBe('剧情/assets/characters/lin-smile.png')
  })

  it('enforces strict two-phase voice registration vs selection and exact dependency invalidation', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())
    const takeRecord = {
      id: TAKE_ID_1,
      assetId: 'voice-line-1',
      sha256: SHA_B,
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: SHA_REV,
      inputFingerprint: SHA_FP,
      spokenText: '列车还没到。',
      createdAt: '2026-12-24T00:00:00.000Z',
      source: 'recorded',
      rights: {
        license: 'CC-BY-4.0',
        subject: 'lin-actor',
        consentRecord: 'adv/audio/consent.md',
      },
    }
    const voiceTarget = {
      kind: 'voice' as const,
      assetId: 'voice-line-1',
      lineId: LINE_ID,
      locale: 'zh-CN',
      takeId: TAKE_ID_1,
      speakerId: 'lin',
      lineText: '列车还没到。',
      sourcePath: 'adv/chapters/01.adv.md',
      phase: 'registered' as const,
    }
    const regCatalog = emptyCatalog()
    regCatalog.assets.push({
      id: 'voice-line-1',
      type: 'audio',
      kind: 'voice',
      path: 'voice/line-1.wav',
      sha256: SHA_B,
      bytes: 44100,
      mimeType: 'audio/wav',
      duration: 2.5,
      characterId: 'lin',
    })
    const regLedger = {
      schemaVersion: 1,
      lines: {
        [LINE_ID]: {
          speakerId: 'lin',
          displayText: '列车还没到。',
          locales: {
            'zh-CN': {
              displayText: '列车还没到。',
              selectedTake: null,
              takes: [takeRecord],
            },
          },
        },
      },
    }

    // Cannot select before registering in voice-ledger.json.
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(regCatalog) } },
      origin: { kind: 'manual-import' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(regLedger) },
      reason: 'Premature select',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'registration_required' })

    // Registering must not flip selectedTake.
    const badRegLedger = structuredClone(regLedger)
    badRegLedger.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_1 as unknown as null
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(badRegLedger),
      },
      reason: 'Illegal auto-select',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Valid registration passes.
    const registeredCandidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
      },
      durationSec: 2.5,
      reason: 'Register author WAV take',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })
    expect(registeredCandidate.evidence.target).toMatchObject({ phase: 'registered' })

    // Missing consent record is rejected.
    const noConsent = { ...files }
    delete noConsent['adv/audio/consent.md']
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: noConsent },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
      },
      reason: 'Missing consent',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'consent_required' })

    // Adopt registration, then select take without mutating catalog.
    const afterReg = {
      ...files,
      'adv/assets.json': JSON.stringify(regCatalog),
      'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
    }
    const selLedger = structuredClone(regLedger)
    selLedger.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_1 as unknown as null
    const selectedCandidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: afterReg },
      origin: { kind: 'managed-job', jobId: 'job-voice-1' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(selLedger) },
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      reason: 'Select verified take',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })
    expect(selectedCandidate.origin).toEqual({ kind: 'managed-job', jobId: 'job-voice-1' })

    // Unrelated chapter edit stays reusable; line edit, profile edit, pronunciation edit, and consent deletion invalidate.
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterReg, 'adv/chapters/02.adv.md': '# 尾声\n改动\n' })).toEqual({ status: 'reusable' })
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterReg, 'adv/chapters/01.adv.md': `# 开场 {#start}\n\n林舟：「列车快到了。」 {#${LINE_ID}}\n` })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/chapters/01.adv.md'],
    })
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterReg, 'adv/audio/voice-profiles.json': '{"narrator":{"rate":1}}' })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/audio/voice-profiles.json'],
    })
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterReg, 'adv/audio/pronunciation.json': '{"列车":"lie4 che1"}' })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/audio/pronunciation.json'],
    })
    const deletedConsent: Record<string, string> = { ...afterReg }
    delete deletedConsent['adv/audio/consent.md']
    expect(evaluateMediaCandidateReuse(selectedCandidate, deletedConsent)).toEqual({
      status: 'stale',
      changedDependencies: ['adv/audio/consent.md'],
    })
  })

  it('enforces media job admission rules while keeping manual imports and recovery operations open', () => {
    const baseState = {
      accountId: 'acc-1',
      applicationId: 'advjs-studio-web',
      projectId: 'demo',
      activeJobCount: 0,
      maxConcurrentJobs: 1,
      availableMicroPoints: 5000,
      reservedMicroPoints: 0,
      hasReconcileRequired: false,
      generationEnabled: true,
    }
    const baseReq = {
      operation: 'dispatch' as const,
      origin: 'managed-job' as const,
      accountId: 'acc-1',
      applicationId: 'advjs-studio-web',
      projectId: 'demo',
      estimatedMicroPoints: 1000,
    }

    expect(evaluateMediaJobAdmission(baseState, baseReq)).toEqual({ allowed: true, reason: 'allowed' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: false }, baseReq)).toEqual({ allowed: false, reason: 'generation_disabled' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: false }, { ...baseReq, origin: 'manual-import' })).toEqual({ allowed: true, reason: 'allowed' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: false }, { ...baseReq, operation: 'query' })).toEqual({ allowed: true, reason: 'allowed' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: false }, { ...baseReq, operation: 'cancel' })).toEqual({ allowed: true, reason: 'allowed' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: false }, { ...baseReq, operation: 'reconcile' })).toEqual({ allowed: true, reason: 'allowed' })
    expect(evaluateMediaJobAdmission({ ...baseState, hasReconcileRequired: true }, baseReq)).toEqual({ allowed: false, reason: 'reconcile_required' })
    expect(evaluateMediaJobAdmission({ ...baseState, activeJobCount: 1 }, baseReq)).toEqual({ allowed: false, reason: 'concurrency_limit' })
    expect(evaluateMediaJobAdmission({ ...baseState, availableMicroPoints: 500 }, baseReq)).toEqual({ allowed: false, reason: 'balance_insufficient' })
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, projectId: 'other' })).toEqual({ allowed: false, reason: 'boundary_mismatch' })
  })

  it('enforces S6 joint authority across capability, tool, path, artifactKind, and host capabilities', () => {
    expect(evaluateJointAuthority({
      capability: 'generate-chapter-draft',
      allowedCapabilities: ['generate-chapter-draft'],
      tool: 'edit-story',
      artifactKind: 'story',
      paths: ['adv/chapters/01.adv.md'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    }).allowed).toBe(true)

    // Smuggling assets.json through edit-story is rejected.
    expect(evaluateJointAuthority({
      capability: 'generate-chapter-draft',
      allowedCapabilities: ['generate-chapter-draft'],
      tool: 'edit-story',
      artifactKind: 'story',
      paths: ['adv/assets.json'],
      hostCapabilities: ['modify-source', 'catalog-media', 'candidate-preview'],
    }).allowed).toBe(false)

    // Smuggling voice-ledger.json through edit-voice-settings is rejected.
    expect(evaluateJointAuthority({
      capability: 'edit-voice',
      allowedCapabilities: ['edit-voice'],
      tool: 'edit-voice-settings',
      artifactKind: 'voice-settings',
      paths: ['adv/audio/voice-ledger.json'],
      hostCapabilities: ['modify-source', 'voice-settings', 'voice-take'],
    }).allowed).toBe(false)

    // Read-only documentation cannot be mutated even by edit-project.
    expect(evaluateJointAuthority({
      capability: 'edit',
      tool: 'edit-project',
      artifactKind: 'project',
      paths: ['README.md'],
      hostCapabilities: ['modify-source'],
    }).allowed).toBe(false)

    // Server allowlist blocks disabled capability, except manual-import.
    expect(evaluateJointAuthority({
      capability: 'dispatch-media-job',
      allowedCapabilities: ['generate-outline'],
      tool: 'adopt-media',
      artifactKind: 'media-image',
      paths: ['adv/assets.json'],
      hostCapabilities: ['modify-source', 'catalog-media'],
    }).allowed).toBe(false)

    // Missing host capability is reported precisely.
    const missingHost = evaluateJointAuthority({
      capability: 'manual-import',
      tool: 'adopt-voice-take',
      artifactKind: 'media-voice-take',
      paths: ['adv/audio/voice-ledger.json'],
      hostCapabilities: ['modify-source'],
    })
    expect(missingHost.allowed).toBe(false)
    expect(missingHost.missingHostCapabilities).toEqual(['catalog-media', 'voice-take'])
    expect(() => assertJointAuthority({
      capability: 'manual-import',
      tool: 'adopt-voice-take',
      artifactKind: 'media-voice-take',
      paths: ['adv/audio/voice-ledger.json'],
      hostCapabilities: ['modify-source'],
    })).toThrowError(MediaLifecycleError)
  })

  it('rejects getter/accessor inputs, unknown fields, and invalid evidence combinations', () => {
    const sneaky: Record<string, unknown> = {
      verification: 'author-host',
      origin: 'manual-import',
      target: { kind: 'image', assetId: 'img-1' },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      mediaPath: 'adv/assets/a.webp',
    }
    Object.defineProperty(sneaky, 'dimensions', {
      enumerable: true,
      get: () => ({ width: 64, height: 64 }),
    })
    expect(() => parseMediaCandidateEvidence(sneaky)).toThrowError(MediaLifecycleError)

    expect(() => parseMediaCandidateEvidence({
      verification: 'managed-receipt',
      origin: 'manual-import',
      target: { kind: 'image', assetId: 'img-1' },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      mediaPath: 'adv/assets/a.webp',
      dimensions: { width: 64, height: 64 },
    })).toThrowError(MediaLifecycleError)

    expect(() => parseMediaCandidateEvidence({
      verification: 'managed-receipt',
      origin: 'managed-job',
      target: { kind: 'voice', assetId: 'v-1', lineId: LINE_ID, locale: 'zh-CN', takeId: TAKE_ID_2, phase: 'registered' },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'audio/wav',
      mediaPath: 'adv/assets/v.wav',
      durationSec: 1.5,
    })).toThrowError(MediaLifecycleError)

    expect(() => parseMediaCandidateEvidence({
      verification: 'author-host',
      origin: 'manual-import',
      target: { kind: 'image', assetId: 'img-1' },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      mediaPath: 'adv/assets/a.webp',
      dimensions: { width: 64, height: 64 },
      extra: true,
    })).toThrowError(MediaLifecycleError)
  })
})
