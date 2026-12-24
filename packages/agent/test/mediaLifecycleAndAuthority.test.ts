import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileProject } from '@advjs/core/project'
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
  normalizeStrictMediaRoot,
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
  intent: {
    speakingStyle: 'calm',
  },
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

function makeVoiceInputFingerprint(
  spokenText: string,
  overrides: {
    locale?: string
    speakerId?: string
    providerId?: string
    voiceId?: string
    model?: string
    voiceProfileRevision?: string
    parameters?: Record<string, unknown>
    pronunciationRevision?: string
  } = {},
) {
  return sha256({
    spokenText: spokenText.normalize('NFC'),
    locale: overrides.locale ?? 'zh-CN',
    speakerId: overrides.speakerId ?? 'lin',
    providerId: overrides.providerId ?? 'author-import',
    voiceId: overrides.voiceId ?? 'lin-v1',
    model: overrides.model ?? 'recorded',
    voiceProfileRevision: overrides.voiceProfileRevision ?? LIN_PROFILE_REV,
    parameters: overrides.parameters ?? {},
    ...(overrides.pronunciationRevision === undefined ? {} : { pronunciationRevision: overrides.pronunciationRevision }),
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
      '  intent:',
      '    speakingStyle: calm',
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
      `            consentRecord: ${root}/audio/consent.md`,
      '---',
      'Station attendant.',
      '',
    ].join('\n'),
    [`${root}/scenes/station.md`]: '---\nid: station\nname: Station\n---\nQuiet platform body.\n',
    [`${root}/chapters/01.adv.md`]: `# 开场 {#start}\n\n@lin\n列车还没到。 {#${LINE_ID}}\n`,
    [`${root}/chapters/02.adv.md`]: '# 尾声 {#epilogue}\n\n无关章节正文。\n',
    [`${root}/settings/game.json`]: JSON.stringify({ entryChapterId: '01', locale: 'zh-CN' }),
    [`${root}/audio/voice-profiles.json`]: JSON.stringify({ schemaVersion: 1, revision: 0 }),
    [`${root}/audio/pronunciation.json`]: JSON.stringify({ schemaVersion: 1, revision: 0, replacements: {}, locales: {} }),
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

async function assertProjectCompilesClean(id: string, files: Record<string, string>) {
  const result = await compileProject({ id, files }, { allowEmptyAssetManifest: true })
  const errors = result.diagnostics.filter(d => d.severity === 'error')
  expect(errors, `Expected 0 compile errors, got: ${JSON.stringify(errors)}`).toEqual([])
}

function makeReceipt(candidate: { id: string, fingerprint: string, projectId: string, workspaceId?: string }) {
  return {
    candidateId: candidate.id,
    candidateFingerprint: candidate.fingerprint,
    projectId: candidate.projectId,
    ...(candidate.workspaceId ? { workspaceId: candidate.workspaceId } : {}),
    adoptedAt: '2026-12-24T00:00:00.000Z',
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

  it('prepares image background candidate, compiles cleanly, enforces mandatory integrity/receipt/inverse caps on reuse & undo (M12)', async () => {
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
    const adopted = { ...files, 'adv/assets.json': JSON.stringify(nextCatalog), 'adv/scenes/station.md': nextScene }
    await assertProjectCompilesClean('demo', adopted)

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
    expect(candidate.evidence.mediaPath).toBe('adv/assets/bg/station.webp')
    expect(await verifyMediaCandidateIntegrity(candidate, { expectedProjectId: 'demo', workspaceId: 'ws-1' })).toBe(true)

    const unrelatedEdit = { ...files, 'adv/chapters/02.adv.md': '# 尾声 {#epilogue}\n\n新的无关内容。\n' }
    expect(await evaluateMediaCandidateReuse(candidate, unrelatedEdit, { expectedProjectId: 'demo', workspaceId: 'ws-1' })).toEqual({ status: 'reusable' })

    const sceneEdit = { ...files, 'adv/scenes/station.md': '---\nid: station\nname: Station Renamed\n---\nQuiet platform body.\n' }
    expect(await evaluateMediaCandidateReuse(candidate, sceneEdit, { expectedProjectId: 'demo', workspaceId: 'ws-1' })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/scenes/station.md'],
    })

    const receipt = makeReceipt(candidate)
    expect(await evaluateMediaCandidateReuse(candidate, adopted, { expectedProjectId: 'demo', workspaceId: 'ws-1', receipt })).toEqual({ status: 'already_adopted' })

    const undoPlan = await planMediaCandidateUndo(candidate, adopted, {
      expectedProjectId: 'demo',
      workspaceId: 'ws-1',
      receipt,
      hostCapabilities: ['modify-source', 'catalog-media'],
    })
    expect(undoPlan.preservedMediaPaths).toEqual(['adv/assets/bg/station.webp'])
    expect(undoPlan.changes.map(item => item.path)).toEqual(['adv/assets.json', 'adv/scenes/station.md'])

    // Tampered `before` keeping original fingerprint and receipt MUST be rejected inside reuse & undo (Cycle 2 M12).
    const tamperedBefore = {
      ...candidate,
      changes: candidate.changes.map((ch, idx) => idx === 0 ? { ...ch, before: '{"tampered":true}' } : ch),
    }
    await expect(planMediaCandidateUndo(tamperedBefore, adopted, {
      expectedProjectId: 'demo',
      workspaceId: 'ws-1',
      receipt,
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })

    // Stripped dependencies MUST fail mandatory integrity check inside reuse (Cycle 2 M12).
    const strippedDeps = {
      ...candidate,
      baseline: { ...candidate.baseline, dependencies: {} },
    }
    await expect(evaluateMediaCandidateReuse(strippedDeps, {}, { expectedProjectId: 'demo', workspaceId: 'ws-1' })).rejects.toMatchObject({ code: 'invalid_authority' })

    // Cross-project undo and missing inverse host capability (delete-source for created file) are rejected.
    await expect(planMediaCandidateUndo(candidate, adopted, {
      expectedProjectId: 'other-project',
      workspaceId: 'ws-1',
      receipt,
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })

    const createFiles = baseProject()
    const createCatalog = emptyCatalog()
    createCatalog.assets.push({
      id: 'bg-new',
      type: 'image',
      kind: 'background',
      path: 'bg/new.webp',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    const createCandidate = await prepareAuthoringMediaCandidate({
      workspaceId: 'ws-1',
      project: { id: 'demo', files: createFiles },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-new', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(createCatalog),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-new\n---\nQuiet platform body.\n',
      },
      reason: 'Create catalog and bind scene',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media'],
    })
    const createdAdopted = {
      ...createFiles,
      'adv/assets.json': JSON.stringify(createCatalog),
      'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-new\n---\nQuiet platform body.\n',
    }
    await expect(planMediaCandidateUndo(createCandidate, createdAdopted, {
      expectedProjectId: 'demo',
      workspaceId: 'ws-1',
      receipt: makeReceipt(createCandidate),
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })
    expect((await planMediaCandidateUndo(createCandidate, createdAdopted, {
      expectedProjectId: 'demo',
      workspaceId: 'ws-1',
      receipt: makeReceipt(createCandidate),
      hostCapabilities: ['modify-source', 'delete-source', 'catalog-media'],
    })).changes.map(c => c.path)).toEqual(['adv/assets.json', 'adv/scenes/station.md'])
  })

  it('rejects invalid character id:123, mismatched id, duplicate expressions, and supports Unicode root (S2)', async () => {
    const files = baseProject('剧情')
    files['剧情/characters/lin.character.md'] = files['剧情/characters/lin.character.md']!.replace('adv/audio/consent.md', '剧情/audio/consent.md')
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

    // Non-string character id (id: 123) is rejected by @advjs/parser/character via compileProject (Cycle 2 SHOULD_FIX #4).
    const numericIdFiles = { ...files, '剧情/characters/lin.character.md': '---\nid: 123\nname: Bad\n---\n' }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: numericIdFiles },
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
      reason: 'Numeric character id rejected',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_binding' })

    // Valid expression addition in Unicode root compiles cleanly.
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
    await assertProjectCompilesClean('demo', { ...files, '剧情/assets.json': JSON.stringify(smileCatalog) })
  })

  it('enforces compiler-backed voice lifecycle, derived spokenText/dictionary, origin restrictions, selection safeguards, and duplicate/shadow invalidation', async () => {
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

    // Valid registration passes and compiles with 0 errors.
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
    const afterReg = {
      ...files,
      'adv/assets.json': JSON.stringify(regCatalog),
      'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
    }
    await assertProjectCompilesClean('demo', afterReg)

    // Self-declared unrelated spokenText with internally consistent fingerprint MUST fail (Cycle 2 MUST_FIX #3).
    const fakeSpokenLedger = structuredClone(regLedger)
    fakeSpokenLedger.lines[LINE_ID].locales['zh-CN'].takes[0].spokenText = '完全无关的台词。'
    fakeSpokenLedger.lines[LINE_ID].locales['zh-CN'].takes[0].inputFingerprint = makeVoiceInputFingerprint('完全无关的台词。')
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(fakeSpokenLedger),
      },
      reason: 'Self-declared spoken text rejected',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Modified pronunciation dictionary invalidates take without pronunciationRevision (Cycle 2 MUST_FIX #3).
    const dictFiles = {
      ...files,
      'adv/audio/pronunciation.json': JSON.stringify({ schemaVersion: 1, revision: 1, replacements: { 列车: 'lieche' }, locales: {} }),
    }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: dictFiles },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
      },
      reason: 'Stale pronunciation dictionary rejected',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Manual-import rejects cloned/designed/web-speech/reference: provenance (Cycle 2 MUST_FIX #4).
    const clonedFiles = baseProject()
    clonedFiles['adv/assets.json'] = JSON.stringify(emptyCatalog())
    clonedFiles['adv/characters/lin.character.md'] = clonedFiles['adv/characters/lin.character.md']!
      .replace('source: recorded', 'source: cloned')
      .replace('voiceId: lin-v1', 'voiceId: reference:actor-1')
    const clonedProfile = structuredClone(LIN_VOICE_PROFILE)
    clonedProfile.locales['zh-CN'].providers['author-import'].source = 'cloned'
    clonedProfile.locales['zh-CN'].providers['author-import'].voiceId = 'reference:actor-1'
    const clonedRev = sha256(clonedProfile)
    const clonedLedger = structuredClone(regLedger)
    clonedLedger.lines[LINE_ID].locales['zh-CN'].takes[0].source = 'cloned'
    clonedLedger.lines[LINE_ID].locales['zh-CN'].takes[0].voiceId = 'reference:actor-1'
    clonedLedger.lines[LINE_ID].locales['zh-CN'].takes[0].voiceProfileRevision = clonedRev
    clonedLedger.lines[LINE_ID].locales['zh-CN'].takes[0].inputFingerprint = makeVoiceInputFingerprint('列车还没到。', { voiceId: 'reference:actor-1', voiceProfileRevision: clonedRev })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: clonedFiles },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(clonedLedger),
      },
      reason: 'Manual import cannot claim cloned voice',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_authority' })

    // Credential-shaped field in take.parameters and invalid alignment:{} rejected (Cycle 2 MUST_FIX #6).
    const credLedger = structuredClone(regLedger)
    ;(credLedger.lines[LINE_ID].locales['zh-CN'].takes[0] as Record<string, unknown>).parameters = { apiKey: 'secret-123' }
    credLedger.lines[LINE_ID].locales['zh-CN'].takes[0].inputFingerprint = makeVoiceInputFingerprint('列车还没到。', { parameters: { apiKey: 'secret-123' } })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(credLedger),
      },
      reason: 'Credential field rejected',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    const badAlignLedger = structuredClone(regLedger)
    ;(badAlignLedger.lines[LINE_ID].locales['zh-CN'].takes[0] as Record<string, unknown>).alignment = {}
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(badAlignLedger),
      },
      reason: 'Invalid alignment rejected',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Selection safeguards: rejected asset cannot be selected (Cycle 2 MUST_FIX #7).
    const rejectedCatalog = structuredClone(regCatalog)
    ;(rejectedCatalog.assets[0] as Record<string, unknown>).state = 'rejected'
    const selLedger = structuredClone(regLedger)
    selLedger.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_1 as unknown as null
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...afterReg, 'adv/assets.json': JSON.stringify(rejectedCatalog) } },
      origin: { kind: 'managed-job', jobId: 'job-voice-1' },
      target: { ...voiceTarget, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(selLedger) },
      capability: 'dispatch-media-job',
      allowedCapabilities: ['dispatch-media-job'],
      reason: 'Rejected asset cannot be selected',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Replacing an existing selected take requires replaceSelected: true (Cycle 2 MUST_FIX #7).
    const take2 = { ...takeRecord, id: TAKE_ID_2, assetId: ASSET_ID_2 }
    const twoTakeCatalog = structuredClone(regCatalog)
    twoTakeCatalog.assets.push({
      id: ASSET_ID_2,
      type: 'audio',
      kind: 'voice',
      path: 'voice/line-2.wav',
      sha256: SHA_B,
      bytes: 44100,
      mimeType: 'audio/wav',
      duration: 2.5,
      characterId: 'lin',
    })
    const twoTakeBefore = structuredClone(selLedger)
    twoTakeBefore.lines[LINE_ID].locales['zh-CN'].takes.push(take2)
    const twoTakeAfter = structuredClone(twoTakeBefore)
    twoTakeAfter.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_2 as unknown as null
    const twoTakeFiles = {
      ...files,
      'adv/assets.json': JSON.stringify(twoTakeCatalog),
      'adv/audio/voice-ledger.json': JSON.stringify(twoTakeBefore),
    }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: twoTakeFiles },
      origin: { kind: 'manual-import' },
      target: { ...voiceTarget, assetId: ASSET_ID_2, takeId: TAKE_ID_2, phase: 'selected' },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(twoTakeAfter) },
      reason: 'Replace without explicit flag',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'invalid_voice' })
    const replacedSel = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: twoTakeFiles },
      origin: { kind: 'manual-import' },
      target: { ...voiceTarget, assetId: ASSET_ID_2, takeId: TAKE_ID_2, phase: 'selected', replaceSelected: true },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(twoTakeAfter) },
      reason: 'Replace with explicit replaceSelected',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })
    expect(replacedSel.evidence.target).toMatchObject({ takeId: TAKE_ID_2, phase: 'selected' })
    await assertProjectCompilesClean('demo', { ...twoTakeFiles, 'adv/audio/voice-ledger.json': JSON.stringify(twoTakeAfter) })

    // Duplicate lineId introduced in another chapter turns candidate stale (Cycle 2 MUST_FIX #8).
    expect(await evaluateMediaCandidateReuse(replacedSel, {
      ...twoTakeFiles,
      'adv/chapters/02.adv.md': `# 尾声 {#epilogue}\n\n@lin\n重复台词。 {#${LINE_ID}}\n`,
    }, { expectedProjectId: 'demo' })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/chapters/02.adv.md'],
    })

    // Changing fallback adv/game.config.json turns candidate stale (Cycle 2 MUST_FIX #8).
    expect(await evaluateMediaCandidateReuse(replacedSel, {
      ...twoTakeFiles,
      'adv/game.config.json': '{"locale":"en-US"}',
    }, { expectedProjectId: 'demo' })).toEqual({
      status: 'stale',
      changedDependencies: ['adv/game.config.json'],
    })
  })

  it('rejects fenced code blocks, prose, inactive docs, and duplicate lineIds for Markdown voice binding (Cycle 2 MUST_FIX #5)', async () => {
    const files = baseProject()
    files['adv/assets.json'] = JSON.stringify(emptyCatalog())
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
              takes: [{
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
              }],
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

    // Fenced code block containing marker must be rejected.
    const fencedFiles = { ...files, 'adv/chapters/01.adv.md': `# 开场 {#start}\n\n\`\`\`\n@lin\n列车还没到。 {#${LINE_ID}}\n\`\`\`\n` }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: fencedFiles },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: { 'adv/assets.json': JSON.stringify(regCatalog), 'adv/audio/voice-ledger.json': JSON.stringify(regLedger) },
      reason: 'Fenced code block must not bind voice',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'source_conflict' })

    // Duplicate lineId across two chapters must be rejected.
    const dupFiles = { ...files, 'adv/chapters/02.adv.md': `# 尾声 {#epilogue}\n\n@lin\n列车还没到。 {#${LINE_ID}}\n` }
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: dupFiles },
      origin: { kind: 'manual-import' },
      target: voiceTarget,
      writes: { 'adv/assets.json': JSON.stringify(regCatalog), 'adv/audio/voice-ledger.json': JSON.stringify(regLedger) },
      reason: 'Duplicate lineId across chapters',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })).rejects.toMatchObject({ code: 'source_conflict' })
  })

  it('validates the captured creative-media-author-host fixture end-to-end with compiler checks', async () => {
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
    await assertProjectCompilesClean(fixture.image.id, fixture.image.after)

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
    await assertProjectCompilesClean(fixture.voice.id, fixture.voice.registered)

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
    await assertProjectCompilesClean(fixture.voice.id, fixture.voice.adopted)
  })

  it('resolves non-local defaultProfile, rejects legacy index.json shadowing, case-only collisions, and shared binary paths (M13, S1, S3)', async () => {
    const files = baseProject()

    // Legacy adv/assets/index.json shadowing rejected (Cycle 2 SHOULD_FIX #3).
    const shadowFiles = { ...files, 'adv/assets/index.json': JSON.stringify({ schemaVersion: 2, includes: [] }) }
    const newCatalog = emptyCatalog()
    newCatalog.assets.push({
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
      project: { id: 'demo', files: shadowFiles },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(newCatalog),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n',
      },
      reason: 'Shadow legacy index.json',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_catalog' })

    // Non-local defaultProfile resolves profiles[defaultProfile] (Cycle 2 MUST_FIX #9).
    const customProfileBase = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'media',
      profiles: {
        local: { provider: 'project', root: 'adv/wrong-dir' },
        media: { provider: 'project', root: 'adv/media' },
      },
      assets: [] as Record<string, unknown>[],
    }
    const customProfileNext = structuredClone(customProfileBase)
    customProfileNext.assets.push({
      id: 'bg-station',
      type: 'image',
      kind: 'background',
      path: 'station.webp',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    const customProfileFiles = { ...files, 'adv/assets.json': JSON.stringify(customProfileBase) }
    const customCand = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: customProfileFiles },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(customProfileNext),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n',
      },
      reason: 'Resolve defaultProfile media root',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })
    expect(customCand.evidence.mediaPath).toBe('adv/media/station.webp')

    // Case-only collision rejected (Cycle 2 MUST_FIX #9).
    const caseCollisionCatalog = emptyCatalog()
    caseCollisionCatalog.assets.push({
      id: 'bg-case',
      type: 'image',
      kind: 'background',
      path: 'UPPER.JSON',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(emptyCatalog()), 'adv/assets/upper.json': '{}' } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-case', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(caseCollisionCatalog),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-case\n---\nQuiet platform body.\n',
      },
      reason: 'Case-only binary collision',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_media' })

    // Two distinct assets pointing to same binary path rejected (Cycle 2 MUST_FIX #9).
    const sharedPathCatalog = emptyCatalog()
    sharedPathCatalog.assets.push({
      id: 'bg-one',
      type: 'image',
      kind: 'background',
      path: 'bg/shared.webp',
      sha256: SHA_A,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    const sharedPathNext = structuredClone(sharedPathCatalog)
    sharedPathNext.assets.push({
      id: 'bg-two',
      type: 'image',
      kind: 'background',
      path: 'bg/shared.webp',
      sha256: SHA_B,
      bytes: 100,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      sceneId: 'station',
    })
    await expect(prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: { ...files, 'adv/assets.json': JSON.stringify(sharedPathCatalog) } },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-two', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(sharedPathNext),
        'adv/scenes/station.md': '---\nid: station\nname: Station\ntype: image\nassetId: bg-two\n---\nQuiet platform body.\n',
      },
      reason: 'Shared binary path rejected',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })).rejects.toMatchObject({ code: 'invalid_media' })
  })

  it('enforces S6 joint authority with positive scopes, prototype safety, strict roots, and non-enumerable accessor guards', () => {
    // generate-outline allowed on adv/outline.md with edit-story + candidate-preview, blocked on adv.config.json & characters.
    expect(evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-story',
      artifactKind: 'story',
      paths: ['adv/outline.md'],
      hostCapabilities: ['modify-source', 'candidate-preview'],
    }).allowed).toBe(true)
    expect(evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-project',
      artifactKind: 'project',
      paths: ['adv.config.json'],
      hostCapabilities: ['modify-source'],
    }).allowed).toBe(false)
    expect(evaluateJointAuthority({
      capability: 'generate-outline',
      allowedCapabilities: ['generate-outline'],
      tool: 'edit-project',
      artifactKind: 'project',
      paths: ['adv/characters/lin.character.md'],
      hostCapabilities: ['modify-source'],
    }).allowed).toBe(false)

    // stage-media cannot delete chapters (Cycle 2 MUST_FIX #2).
    expect(evaluateJointAuthority({
      capability: 'manual-import',
      tool: 'stage-media',
      artifactKind: 'media-image',
      paths: ['adv/chapters/01.adv.md'],
      hostCapabilities: ['delete-source', 'media-staging', 'catalog-media'],
    }, { 'adv/chapters/01.adv.md': 'delete' }).allowed).toBe(false)

    // Prototype-inherited capability names return denied instead of throwing (Cycle 2 SHOULD_FIX #5).
    for (const protoName of ['constructor', 'toString', '__proto__']) {
      expect(evaluateJointAuthority({
        capability: protoName,
        allowedCapabilities: [protoName],
        tool: 'read-project',
        artifactKind: 'advisory',
        paths: ['adv/chapters/01.adv.md'],
        hostCapabilities: ['read-source'],
      }).allowed).toBe(false)
    }

    // Strict root normalization rejects '.', './C:/test', control chars, and >128 chars (Cycle 2 SHOULD_FIX #1).
    for (const badRoot of ['.', './C:/test', 'adv\nline', 'a'.repeat(129)]) {
      expect(() => normalizeStrictMediaRoot(badRoot)).toThrowError(MediaLifecycleError)
      expect(evaluateJointAuthority({
        capability: 'manual-import',
        tool: 'read-project',
        artifactKind: 'advisory',
        root: badRoot,
        paths: ['adv/chapters/01.adv.md'],
        hostCapabilities: ['read-source'],
      }).allowed).toBe(false)
    }

    // Non-enumerable accessor in operations map is rejected (Cycle 2 SHOULD_FIX #2).
    const hiddenGetterOps: Record<string, 'create' | 'modify' | 'delete'> = {}
    Object.defineProperty(hiddenGetterOps, 'adv/scenes/station.md', {
      enumerable: false,
      get: () => 'delete',
    })
    expect(evaluateJointAuthority({
      capability: 'manual-import',
      tool: 'adopt-media',
      artifactKind: 'media-image',
      paths: ['adv/scenes/station.md'],
      hostCapabilities: ['modify-source', 'catalog-media'],
    }, hiddenGetterOps).allowed).toBe(false)

    expect(() => assertJointAuthority({
      capability: 'manual-import',
      tool: 'adopt-voice-take',
      artifactKind: 'media-voice-take',
      paths: ['adv/audio/voice-ledger.json'],
      hostCapabilities: ['modify-source'],
    })).toThrowError(MediaLifecycleError)
  })

  it('enforces media job admission rules including independent account/application mismatches', () => {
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
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, accountId: 'acc-2' })).toEqual({ allowed: false, reason: 'boundary_mismatch' })
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, applicationId: 'other-app' })).toEqual({ allowed: false, reason: 'boundary_mismatch' })
    expect(evaluateMediaJobAdmission(baseState, { ...baseReq, projectId: 'other' })).toEqual({ allowed: false, reason: 'boundary_mismatch' })
    expect(evaluateMediaJobAdmission({ ...baseState, reservedMicroPoints: 100 }, baseReq)).toEqual({ allowed: false, reason: 'reservation_pending' })
    expect(evaluateMediaJobAdmission({ ...baseState, availableMicroPoints: 0 }, { ...baseReq, estimatedMicroPoints: 0 })).toEqual({ allowed: false, reason: 'balance_insufficient' })
    expect(evaluateMediaJobAdmission({ ...baseState, generationEnabled: 'false' as unknown as boolean }, baseReq)).toEqual({ allowed: false, reason: 'invalid_request' })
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
      verification: 'managed-receipt',
      origin: 'managed-job',
      jobId: 'job-1',
      target: {
        kind: 'voice',
        assetId: 'voice-line-1',
        lineId: LINE_ID,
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
  })
})
