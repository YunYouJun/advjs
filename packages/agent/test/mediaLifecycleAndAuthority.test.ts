import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  MEDIA_VERIFICATION_SOURCES,
  MEDIA_VOICE_MIME_TYPES,
  MediaLifecycleError,
  parseMediaCandidateEvidence,
  planMediaCandidateUndo,
  prepareAuthoringMediaCandidate,
  verifyMediaCandidateIntegrity,
} from '../src'

const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)
const LINE_ID = 'line_01900400-0000-7000-8000-000000000001'
const TAKE_ID_1 = 'take_01900400-0000-7000-8000-000000000011'
const TAKE_ID_2 = 'take_01900400-0000-7000-8000-000000000012'
const ASSET_ID_1 = 'audio_01900400-0000-7000-8000-000000000021'
const ASSET_ID_2 = 'audio_01900400-0000-7000-8000-000000000022'

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(canonicalJson).join(',')}]`
  const rec = value as Record<string, unknown>
  return `{${Object.keys(rec).sort((a, b) => a < b ? -1 : a > b ? 1 : 0).map(k => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`
}

function sha256(value: unknown): string {
  return createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex')
}

const LIN_VOICE_RIGHTS = {
  license: 'CC-BY-4.0',
  subject: 'lin-actor',
  consentRecord: 'adv/audio/consent.md',
}

const LIN_VOICE_PROFILE = {
  locales: {
    'zh-CN': {
      providers: {
        'author-import': {
          voiceId: 'lin-v1',
          model: 'recorded',
          source: 'recorded',
          rights: LIN_VOICE_RIGHTS,
        },
      },
    },
  },
}

const LIN_PROFILE_REV = sha256(LIN_VOICE_PROFILE)

function makeVoiceInputFingerprint(spokenText: string, voiceProfileRevision = LIN_PROFILE_REV) {
  return sha256({
    spokenText: spokenText.normalize('NFC'),
    locale: 'zh-CN',
    speakerId: 'lin',
    providerId: 'author-import',
    voiceId: 'lin-v1',
    model: 'recorded',
    voiceProfileRevision,
    parameters: {},
  })
}

function baseProject(root = 'adv'): Record<string, string> {
  return {
    'adv.config.json': JSON.stringify({ schemaVersion: 1, id: 'demo', format: 'adv-md', root }),
    [`${root}/world.md`]: '# World\nRainy night station.\n',
    [`${root}/characters/lin.character.md`]: [
      '---',
      'id: lin',
      'name: 林舟',
      'voiceProfile:',
      '  locales:',
      '    zh-CN:',
      '      providers:',
      '        author-import:',
      '          voiceId: lin-v1',
      '          model: recorded',
      '          source: recorded',
      '          rights:',
      '            license: CC-BY-4.0',
      '            subject: lin-actor',
      '            consentRecord: adv/audio/consent.md',
      '---',
      'Station attendant.',
      '',
    ].join('\n'),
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
      MEDIA_VERIFICATION_SOURCES,
      MEDIA_HARD_LIMITS,
      JOINT_AUTHORITY_TOOLS,
      JOINT_AUTHORITY_ARTIFACT_KINDS,
      JOINT_HOST_CAPABILITIES,
    ]) {
      expect(Object.isFrozen(constant)).toBe(true)
    }
  })

  it('prepares image background candidate, stays reusable after unrelated edits, detects stale deps even after adoption, and preserves binary bytes on undo', async () => {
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
      workspaceId: 'ws-1',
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
    expect(await verifyMediaCandidateIntegrity(candidate, { expectedProjectId: 'demo', workspaceId: 'ws-1' })).toBe(true)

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
    const receipt = {
      candidateId: candidate.id,
      candidateFingerprint: candidate.fingerprint,
      projectId: 'demo',
      workspaceId: 'ws-1',
      adoptedAt: '2026-12-24T00:00:00.000Z',
    }
    expect(evaluateMediaCandidateReuse(candidate, adopted, { expectedProjectId: 'demo', workspaceId: 'ws-1', receipt })).toEqual({ status: 'already_adopted' })

    const undoPlan = planMediaCandidateUndo(candidate, adopted, { expectedProjectId: 'demo', workspaceId: 'ws-1', receipt })
    expect(undoPlan.preservedMediaPaths).toEqual(['adv/assets/bg/station.webp'])
    expect(undoPlan.changes.map(item => item.path)).toEqual(['adv/assets.json', 'adv/scenes/station.md'])

    // Cross-project undo, forged README.md undo, and forged chapter undo are rejected (M12).
    expect(() => planMediaCandidateUndo(candidate, adopted, { expectedProjectId: 'other-project' })).toThrowError(MediaLifecycleError)
    const forged = {
      ...candidate,
      changes: [...candidate.changes, { path: 'README.md', before: '# Demo\n', after: null }],
    }
    expect(() => planMediaCandidateUndo(forged, adopted)).toThrowError(MediaLifecycleError)
    const forgedChapter = {
      ...candidate,
      changes: [...candidate.changes, { path: 'adv/chapters/01.adv.md', before: files['adv/chapters/01.adv.md']!, after: 'tampered' }],
    }
    expect(() => planMediaCandidateUndo(forgedChapter, adopted)).toThrowError(MediaLifecycleError)

    // Mismatched receipt is rejected.
    expect(() => planMediaCandidateUndo(candidate, adopted, { receipt: { ...receipt, candidateFingerprint: `sha256:${SHA_B}` } })).toThrowError(MediaLifecycleError)

    // Post-adoption edit blocks destructive undo.
    const conflicted = { ...adopted, 'adv/scenes/station.md': '---\nid: station\nname: Later Edit\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n' }
    expect(() => planMediaCandidateUndo(candidate, conflicted)).toThrowError(MediaLifecycleError)
  })

  it('rejects duplicate character expressions, mismatched character id, non-default character expression, and supports Unicode root', async () => {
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

    // Non-default expression on role="character" must fail (S2).
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: 'char-lin-bad', characterId: 'lin', expression: 'angry' },
      writes: { '剧情/assets.json': JSON.stringify(catalog) },
      reason: 'Contradictory expression',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_binding' })

    // Character file declaring a different ID must fail (S2).
    const mismatchFiles = { ...files, '剧情/characters/lin.character.md': '---\nid: other-char\nname: Wrong\n---\n' }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: mismatchFiles },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'expression', assetId: 'char-lin-smile', characterId: 'lin', expression: 'smile' },
      writes: {
        '剧情/assets.json': JSON.stringify({
          ...catalog,
          assets: [...catalog.assets, {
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
          }],
        }),
      },
      reason: 'Mismatched character id',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_binding' })

    // Duplicate expression binding fails.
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

    // Valid expression addition in Unicode root passes.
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

  it('enforces strict two-phase voice lifecycle, provenance, exact dependencies, and stale detection even after adoption', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())
    const takeRecord = {
      id: TAKE_ID_1,
      assetId: ASSET_ID_1,
      sha256: SHA_B,
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: LIN_PROFILE_REV,
      inputFingerprint: makeVoiceInputFingerprint('列车还没到。'),
      spokenText: '列车还没到。',
      createdAt: '2026-12-24T00:00:00.000Z',
      source: 'recorded',
      rights: LIN_VOICE_RIGHTS,
    }
    const voiceTarget = {
      kind: 'voice' as const,
      assetId: ASSET_ID_1,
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
      id: ASSET_ID_1,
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

    // Fabricated voiceProfileRevision / inputFingerprint must fail (M7).
    const badTakeLedger = structuredClone(regLedger)
    badTakeLedger.lines[LINE_ID].locales['zh-CN'].takes[0].inputFingerprint = 'f'.repeat(64)
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(badTakeLedger),
      },
      reason: 'Forged fingerprint',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Cannot select before registering in voice-ledger.json.
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(regCatalog) } },
      origin: { kind: 'manual-import' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(regLedger) },
      reason: 'Premature select',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'registration_required' })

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

    // Selection cannot touch catalog files even with whitespace-only rewrite (M10).
    const afterReg = {
      ...files,
      'adv/assets.json': JSON.stringify(regCatalog),
      'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
    }
    const selLedger = structuredClone(regLedger)
    selLedger.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_1 as unknown as null
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: afterReg },
      origin: { kind: 'managed-job', jobId: 'job-voice-1' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: {
        'adv/assets.json': `${JSON.stringify(regCatalog)}\n`,
        'adv/audio/voice-ledger.json': JSON.stringify(selLedger),
      },
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      reason: 'Catalog mutation during select',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })

    // managed-job cannot claim manual-import capability (M1).
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: afterReg },
      origin: { kind: 'managed-job', jobId: 'job-voice-1' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(selLedger) },
      capability: 'manual-import',
      allowedCapabilities: [],
      reason: 'Bypass allowlist',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })

    // Valid selection passes.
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

    // Repeating an already-selected take is rejected (M10).
    const afterSel = { ...afterReg, 'adv/audio/voice-ledger.json': JSON.stringify(selLedger) }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: afterSel },
      origin: { kind: 'manual-import' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': `${JSON.stringify(selLedger)}\n` },
      reason: 'No-op re-select',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Adopted candidates MUST still report stale when read dependencies change or are deleted (M11).
    expect(evaluateMediaCandidateReuse(selectedCandidate, afterSel)).toEqual({ status: 'already_adopted' })
    const deletedConsentAfterSel: Record<string, string> = { ...afterSel }
    delete deletedConsentAfterSel['adv/audio/consent.md']
    expect(evaluateMediaCandidateReuse(selectedCandidate, deletedConsentAfterSel)).toEqual({
      status: 'stale',
      changedDependencies: ['adv/audio/consent.md'],
    })
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterSel, 'adv/chapters/01.adv.md': `# 开场 {#start}\n\n林舟：「列车快到了。」 {#${LINE_ID}}\n` })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/chapters/01.adv.md'],
    })

    // Unrelated chapter edit stays reusable before adoption.
    expect(evaluateMediaCandidateReuse(selectedCandidate, { ...afterReg, 'adv/chapters/02.adv.md': '# 尾声\n改动\n' })).toEqual({ status: 'reusable' })
  })

  it('validates the captured creative-media-author-host fixture end-to-end', async () => {
    const fixturePath = resolve(import.meta.dirname, 'fixtures/creative-media-author-host.json')
    const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'))

    const imgCandidate = await prepareAuthoringMediaCandidate({
      project: { id: fixture.image.id, files: fixture.image.before },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: fixture.image.assetId, characterId: 'xiaoyun' },
      writes: fixture.image.writes,
      reason: 'Captured image fixture',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media'],
    })
    expect(imgCandidate.evidence.target.assetId).toBe(fixture.image.assetId)

    const voiceReg = await prepareAuthoringMediaCandidate({
      project: { id: fixture.voice.id, files: fixture.voice.before },
      origin: { kind: 'manual-import' },
      target: {
        kind: 'voice',
        assetId: fixture.voice.assetId,
        lineId: fixture.voice.lineId,
        locale: fixture.voice.locale,
        takeId: fixture.voice.takeId,
        speakerId: 'lin',
        lineText: '列车还没有到，我们再等一会儿。',
        sourcePath: 'adv/chapters/intro.adv.md',
        phase: 'registered',
      },
      writes: fixture.voice.registrationWrites,
      reason: 'Captured voice registration fixture',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })
    expect(voiceReg.evidence.target).toMatchObject({ phase: 'registered' })

    const voiceSel = await prepareAuthoringMediaCandidate({
      project: { id: fixture.voice.id, files: fixture.voice.registered },
      origin: { kind: 'manual-import' },
      target: {
        kind: 'voice',
        assetId: fixture.voice.assetId,
        lineId: fixture.voice.lineId,
        locale: fixture.voice.locale,
        takeId: fixture.voice.takeId,
        speakerId: 'lin',
        lineText: '列车还没有到，我们再等一会儿。',
        sourcePath: 'adv/chapters/intro.adv.md',
        phase: 'selected',
      },
      writes: fixture.voice.selectionWrites,
      reason: 'Captured voice selection fixture',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })
    expect(voiceSel.evidence.target).toMatchObject({ phase: 'selected' })
  })

  it('rejects binary/source collisions, unreferenced JSON overwrites, assets+includes:null, and __proto__ keys (M13, S1, S5)', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())

    // assets + includes: null must fail (S1).
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify({ ...emptyCatalog(), includes: null }) } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: { 'adv/assets.json': JSON.stringify(emptyCatalog()) },
      reason: 'Invalid dual catalog keys',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_catalog' })

    // mediaPath colliding with writes/source file must fail (M13).
    const collidingCatalog = emptyCatalog()
    collidingCatalog.profiles.local.root = 'adv/assets'
    collidingCatalog.assets.push({
      id: 'bg-collide',
      type: 'image',
      kind: 'background',
      path: 'other.json',
      sha256: SHA_A,
      bytes: 123,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets/other.json': '{}' } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-collide', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(collidingCatalog),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-collide\n---\nQuiet platform body.\n',
      },
      reason: 'Colliding binary path',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_media' })

    // __proto__ key in files map must be rejected instead of silently dropped (S5).
    const protoFiles: Record<string, string> = Object.create(null)
    Object.assign(protoFiles, files)
    Object.defineProperty(protoFiles, '__proto__', { value: 'evil', enumerable: true, configurable: true })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: protoFiles },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: { 'adv/assets.json': JSON.stringify(emptyCatalog()) },
      reason: 'Proto key rejection',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_input' })

    // Overwriting an existing unreferenced JSON file as a new catalog fragment is rejected (S1).
    const includesRoot = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      includes: [] as string[],
    }
    const nextIncludesRoot = { ...includesRoot, includes: ['assets/extra.json'] }
    await expect(prepareAuthoringMediaCandidate({
      project: {
        id: 'demo',
        files: {
          ...files,
          'adv/assets.json': JSON.stringify(includesRoot),
          'adv/assets/extra.json': JSON.stringify({ unrelated: true }),
        },
      },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-extra', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(nextIncludesRoot),
        'adv/assets/extra.json': JSON.stringify({
          schemaVersion: 2,
          assets: [{
            id: 'bg-extra',
            type: 'image',
            kind: 'background',
            path: 'bg/extra.webp',
            sha256: SHA_A,
            bytes: 100,
            mimeType: 'image/webp',
            width: 64,
            height: 64,
            sceneId: 'station',
          }],
        }),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-extra\n---\nQuiet platform body.\n',
      },
      reason: 'Overwrite unreferenced JSON fragment',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_catalog' })

    // Same-ID replacement requires allowReplace: true and forbids cross-type/kind changes (S1).
    const existingImgCatalog = emptyCatalog()
    existingImgCatalog.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'background',
      path: 'bg/old.webp',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    const replacedImgCatalog = emptyCatalog()
    replacedImgCatalog.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'background',
      path: 'bg/new.webp',
      sha256: SHA_B,
      bytes: 120,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    const replaceScene = '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n'
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(existingImgCatalog) } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: { 'adv/assets.json': JSON.stringify(replacedImgCatalog), 'adv/scenes/station.md': replaceScene },
      reason: 'Replace without allowReplace',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_catalog' })
    const replacedOk = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(existingImgCatalog) } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station', allowReplace: true },
      writes: { 'adv/assets.json': JSON.stringify(replacedImgCatalog), 'adv/scenes/station.md': replaceScene },
      reason: 'Replace with explicit allowReplace',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })
    expect(replacedOk.evidence.sha256).toBe(SHA_B)

    const crossKindCatalog = emptyCatalog()
    crossKindCatalog.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'character',
      path: 'characters/lin.png',
      sha256: SHA_B,
      bytes: 120,
      mimeType: 'image/png',
      width: 64,
      height: 64,
      characterId: 'lin',
      expression: 'default',
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(existingImgCatalog) } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: 'bg-station', characterId: 'lin', allowReplace: true },
      writes: { 'adv/assets.json': JSON.stringify(crossKindCatalog) },
      reason: 'Cross-kind replacement blocked',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_catalog' })
  })

  it('enforces ledger-wide uniqueness, .md alias dependency tracking, and YAML/JSON complexity guards (M9, S3, S4)', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())

    // Move character definition to .md (instead of .character.md) and confirm alias dep is tracked (S3).
    const mdAliasFiles = { ...files }
    mdAliasFiles['adv/characters/lin.md'] = mdAliasFiles['adv/characters/lin.character.md']!
    delete mdAliasFiles['adv/characters/lin.character.md']
    const takeRecord = {
      id: TAKE_ID_1,
      assetId: ASSET_ID_1,
      sha256: SHA_B,
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: LIN_PROFILE_REV,
      inputFingerprint: makeVoiceInputFingerprint('列车还没到。'),
      spokenText: '列车还没到。',
      createdAt: '2026-12-24T00:00:00.000Z',
      source: 'recorded',
      rights: LIN_VOICE_RIGHTS,
    }
    const regCatalog = emptyCatalog()
    regCatalog.assets.push({
      id: ASSET_ID_1,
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
    const voiceTarget = {
      kind: 'voice' as const,
      assetId: ASSET_ID_1,
      lineId: LINE_ID,
      locale: 'zh-CN',
      takeId: TAKE_ID_1,
      speakerId: 'lin',
      lineText: '列车还没到。',
      sourcePath: 'adv/chapters/01.adv.md',
      phase: 'registered' as const,
    }
    const aliasCandidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: mdAliasFiles },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
      },
      durationSec: 2.5,
      reason: 'Resolve speaker from .md file',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })
    const deletedMdAlias: Record<string, string> = { ...mdAliasFiles }
    delete deletedMdAlias['adv/characters/lin.md']
    expect(evaluateMediaCandidateReuse(aliasCandidate, deletedMdAlias)).toEqual({
      status: 'stale',
      changedDependencies: ['adv/characters/lin.md'],
    })

    // Duplicate takeId across locales must fail (M9).
    const enInputFp = sha256({
      spokenText: '列车还没到。'.normalize('NFC'),
      locale: 'en-US',
      speakerId: 'lin',
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: LIN_PROFILE_REV,
      parameters: {},
    })
    const dupLedger = structuredClone(regLedger)
    dupLedger.lines[LINE_ID].locales['en-US' as 'zh-CN'] = {
      displayText: '列车还没到。',
      selectedTake: null,
      takes: [{ ...takeRecord, assetId: ASSET_ID_2, inputFingerprint: enInputFp }],
    }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(dupLedger),
      },
      reason: 'Duplicate takeId across locales',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Deeply nested JSON returns MediaLifecycleError instead of raw RangeError (S4).
    const deepJson = `${'{"a":'.repeat(40)}1${'}'.repeat(40)}`
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': deepJson } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: { 'adv/assets.json': JSON.stringify(emptyCatalog()) },
      reason: 'Deep JSON depth guard',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toThrowError(MediaLifecycleError)

    // Oversized YAML frontmatter is rejected before expansion (S4).
    const hugeYaml = `---\nid: station\nname: Station\npad: ${'x'.repeat(MEDIA_HARD_LIMITS.maxYamlSourceBytes + 100)}\n---\nBody\n`
    const bgCatalog = emptyCatalog()
    bgCatalog.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'background',
      path: 'bg/station.webp',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/scenes/station.md': hugeYaml } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: { 'adv/assets.json': JSON.stringify(bgCatalog) },
      reason: 'Oversized YAML guard',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('enforces media job admission rules including reservations, strict booleans, operation enum, and getter safety (M4, M5, M6)', () => {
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
    expect(evaluateMediaJobAdmission({ ...baseState, reservedMicroPoints: 100 }, baseReq)).toEqual({ allowed: false, reason: 'reservation_pending' })
    expect(evaluateMediaJobAdmission({ ...baseState, availableMicroPoints: 500 }, baseReq)).toEqual({ allowed: false, reason: 'balance_insufficient' })
    expect(evaluateMediaJobAdmission({ ...baseState, availableMicroPoints: 0 }, { ...baseReq, estimatedMicroPoints: 0 })).toEqual({ allowed: false, reason: 'balance_insufficient' })
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, projectId: 'other' })).toEqual({ allowed: false, reason: 'boundary_mismatch' })

    // Strict boolean and operation validation (M5).
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: 'false' as unknown as boolean }, baseReq)).toEqual({ allowed: false, reason: 'invalid_request' })
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, operation: undefined as unknown as 'dispatch' })).toEqual({ allowed: false, reason: 'invalid_request' })

    // Accessor property rejected (M4).
    const getterState = { ...baseState }
    Object.defineProperty(getterState, 'activeJobCount', { enumerable: true, get: () => 0 })
    expect(evaluateMediaJobAdmission(getterState, baseReq)).toEqual({ allowed: false, reason: 'invalid_request' })
  })

  it('enforces S6 joint authority across capability→tool binding, generic edit isolation, root normalization, and accessor safety (M1–M4)', () => {
    expect(evaluateJointAuthority({
      capability: 'generate-chapter-draft',
      allowedCapabilities: ['generate-chapter-draft'],
      tool: 'edit-story',
      artifactKind: 'story',
      paths: ['adv/chapters/01.adv.md'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    }).allowed).toBe(true)

    // Cross-capability authorization blocked (M1).
    expect(evaluateJointAuthority({
      capability: 'check-consistency',
      allowedCapabilities: ['check-consistency'],
      tool: 'adopt-media',
      artifactKind: 'media-image',
      paths: ['adv/assets.json'],
      hostCapabilities: ['modify-source', 'catalog-media'],
    }).allowed).toBe(false)

    // manual-import cannot authorize managed dispatch (M1).
    expect(evaluateJointAuthority({
      capability: 'manual-import',
      tool: 'dispatch-media-job',
      artifactKind: 'media-image',
      paths: ['adv/assets.json'],
      hostCapabilities: ['modify-source', 'catalog-media', 'managed-media-dispatch', 'media-staging'],
    }).allowed).toBe(false)

    // Missing allowedCapabilities fails closed for managed capabilities (M1).
    expect(evaluateJointAuthority({
      capability: 'generate-chapter-draft',
      tool: 'edit-story',
      artifactKind: 'story',
      paths: ['adv/chapters/01.adv.md'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    }).allowed).toBe(false)

    // Generic edit-project blocks adv.config.json for story artifact and consent.md for project artifact (M2).
    expect(evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-project',
      artifactKind: 'story',
      paths: ['adv.config.json'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    }).allowed).toBe(false)
    expect(evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-project',
      artifactKind: 'project',
      paths: ['adv/audio/consent.md'],
      hostCapabilities: ['modify-source', 'voice-take'],
    }).allowed).toBe(false)

    // Non-normalized root './adv/' still enforces voice-take for voice-ledger.json (M3).
    const normalizedRootCheck = evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-project',
      artifactKind: 'story',
      root: './adv/',
      paths: ['adv/audio/voice-ledger.json'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    })
    expect(normalizedRootCheck.allowed).toBe(false)
    expect(normalizedRootCheck.requiredHostCapabilities).toContain('voice-take')

    // Accessor in request.paths rejected (M4).
    const sneakyReq = {
      capability: 'manual-import',
      tool: 'adopt-voice-take' as const,
      artifactKind: 'media-voice-take' as const,
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'] as const,
    }
    Object.defineProperty(sneakyReq, 'paths', {
      enumerable: true,
      get: () => ['adv/audio/voice-ledger.json'],
    })
    expect(evaluateJointAuthority(sneakyReq as unknown as Parameters<typeof evaluateJointAuthority>[0]).allowed).toBe(false)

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

  it('rejects getter/accessor inputs, unknown fields, non-UUIDv7 voice IDs, and reserved path segments', () => {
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

    // Non-UUIDv7 voice assetId/takeId/lineId rejected (M9).
    expect(() => parseMediaCandidateEvidence({
      verification: 'managed-receipt',
      origin: 'managed-job',
      jobId: 'job-1',
      target: {
        kind: 'voice',
        assetId: 'voice-line-1',
        lineId: 'line_11111111-1111-4111-8111-111111111111',
        locale: 'zh-CN',
        takeId: TAKE_ID_2,
        phase: 'registered',
      },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'audio/wav',
      mediaPath: 'adv/assets/v.wav',
      durationSec: 1.5,
    })).toThrowError(MediaLifecycleError)

    // Reserved .git / node_modules path segments rejected (M13).
    expect(() => parseMediaCandidateEvidence({
      verification: 'author-host',
      origin: 'manual-import',
      target: { kind: 'image', assetId: 'img-1' },
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      mediaPath: 'adv/.git/config',
      dimensions: { width: 64, height: 64 },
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
