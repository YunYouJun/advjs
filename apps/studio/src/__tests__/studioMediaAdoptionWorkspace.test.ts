import type { IFileSystem } from '../utils/fs'
import { createHash } from 'node:crypto'
import {
  MediaLifecycleError,
  prepareAuthoringMediaCandidate,
} from '@advjs/agent'
import { describe, expect, it } from 'vitest'
import { createStudioMediaAdoptionWorkspace } from '../utils/studioMediaAdoptionWorkspace'

const LINE_ID = 'line_01900400-0000-7000-8000-000000000001'
const TAKE_ID_1 = 'take_01900400-0000-7000-8000-000000000011'
const ASSET_ID_1 = 'audio_01900400-0000-7000-8000-000000000021'

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(canonicalJson).join(',')}]`
  const rec = value as Record<string, unknown>
  return `{${Object.keys(rec).sort((a, b) => a < b ? -1 : a > b ? 1 : 0).map(k => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`
}

function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex')
}

function createInMemoryFs(initial: Record<string, string>): IFileSystem & { files: Map<string, string>, blobs: Map<string, Blob> } {
  const files = new Map<string, string>(Object.entries(initial))
  const blobs = new Map<string, Blob>()
  return {
    files,
    blobs,
    async exists(path: string) { return files.has(path) || blobs.has(path) },
    async readFile(path: string) {
      if (!files.has(path))
        throw new Error(`Missing file: ${path}`)
      return files.get(path)!
    },
    async writeFile(path: string, content: string) { files.set(path, content) },
    async readBlob(path: string) {
      const blob = blobs.get(path)
      if (blob)
        return blob
      if (files.has(path))
        return new Blob([files.get(path)!])
      throw new Error(`Missing blob: ${path}`)
    },
    async writeBlob(path: string, blob: Blob) { blobs.set(path, blob) },
    async deleteFile(path: string) {
      files.delete(path)
      blobs.delete(path)
    },
    async listDir() { return [] },
    async collectAllFiles() {
      return Array.from(files.entries()).map(([path, content]) => ({ path, content }))
    },
    async refresh() {},
    async flush() {},
  } as unknown as IFileSystem & { files: Map<string, string>, blobs: Map<string, Blob> }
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

const LIN_PROFILE_REV = sha256Hex(canonicalJson(LIN_VOICE_PROFILE))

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
      `            license: CC-BY-4.0`,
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
    [`${root}/assets.json`]: JSON.stringify({
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: `${root}/assets` } },
      assets: [],
    }),
  }
}

function makeFakeImageBlob(label: string) {
  const bytes = new TextEncoder().encode(`fake-webp:${label}`)
  return {
    blob: new Blob([bytes], { type: 'image/webp' }),
    sha256: sha256Hex(bytes),
    bytes: bytes.byteLength,
  }
}

function makeFakeWavBlob(label: string) {
  const bytes = new TextEncoder().encode(`RIFF\x00\x00\x00\x00WAVEfmt :${label}`)
  return {
    blob: new Blob([bytes], { type: 'audio/wav' }),
    sha256: sha256Hex(bytes),
    bytes: bytes.byteLength,
  }
}

function stubImageInspector(expectedWidth: number, expectedHeight: number) {
  return async (blob: Blob) => {
    const data = await blob.arrayBuffer()
    return {
      data,
      image: {
        sha256: sha256Hex(new Uint8Array(data)),
        bytes: data.byteLength,
        mimeType: 'image/webp' as const,
        width: expectedWidth,
        height: expectedHeight,
      },
    }
  }
}

function stubVoiceInspector(duration: number) {
  return async (file: File) => {
    const data = await file.arrayBuffer()
    return {
      data,
      sha256: sha256Hex(new Uint8Array(data)),
      duration,
      sampleRate: 24000,
    }
  }
}

describe('studioMediaAdoptionWorkspace (P5 Part 2)', () => {
  it('adopts image candidate transactionally, verifies bytes, tracks four-state recovery, and preserves binary on undo', async () => {
    const initial = baseProject()
    const img = makeFakeImageBlob('station-v1')
    const nextCatalog = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [{
        id: 'bg-station',
        type: 'image',
        kind: 'background',
        path: 'bg/station.webp',
        sha256: img.sha256,
        bytes: img.bytes,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        sceneId: 'station',
      }],
    }
    const nextScene = '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n'

    const candidate = await prepareAuthoringMediaCandidate({
      workspaceId: 'ws-1',
      project: { id: 'demo', files: initial },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(nextCatalog),
        'adv/scenes/station.md': nextScene,
      },
      dimensions: { width: 1280, height: 720 },
      reason: 'Import station background',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })

    const fs = createInMemoryFs(initial)
    const workspace = createStudioMediaAdoptionWorkspace({
      fs,
      projectId: 'demo',
      workspaceId: 'ws-1',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T10:00:00.000Z',
    })

    expect(await workspace.inspectRecoveryState(candidate)).toBe('before')

    // Wrong binary bytes are rejected before touching project files.
    const wrongImg = makeFakeImageBlob('wrong-bytes')
    await expect(workspace.adopt(candidate, { blob: wrongImg.blob })).rejects.toMatchObject({ code: 'invalid_media' })
    expect(fs.blobs.has('adv/assets/bg/station.webp')).toBe(false)

    // Wrong decoded dimensions are rejected.
    const badDimWorkspace = createStudioMediaAdoptionWorkspace({
      fs,
      projectId: 'demo',
      workspaceId: 'ws-1',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(640, 360),
    })
    await expect(badDimWorkspace.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_media' })

    // Valid adoption commits binary + catalog + scene and transitions recovery state to 'after'.
    const adopted = await workspace.adopt(candidate, { blob: img.blob })
    expect(adopted.mediaPath).toBe('adv/assets/bg/station.webp')
    expect(adopted.changedPaths).toEqual(['adv/assets.json', 'adv/scenes/station.md'])
    expect(adopted.receipt.candidateFingerprint).toBe(candidate.fingerprint)
    expect(fs.blobs.has('adv/assets/bg/station.webp')).toBe(true)
    expect(await workspace.inspectRecoveryState(candidate)).toBe('after')

    // Re-adopting an already-adopted candidate is idempotent.
    const reAdopted = await workspace.adopt(candidate, { blob: img.blob })
    expect(reAdopted.changedPaths).toEqual([])

    // Undo reverts catalog & scene while unconditionally preserving binary bytes on disk.
    const undone = await workspace.undo(candidate, adopted.receipt)
    expect(undone.preservedMediaPaths).toEqual(['adv/assets/bg/station.webp'])
    expect(fs.blobs.has('adv/assets/bg/station.webp')).toBe(true)
    expect(await workspace.inspectRecoveryState(candidate)).toBe('before')

    // Four-state recovery detects 'partial' and 'conflict'.
    fs.files.set('adv/scenes/station.md', nextScene)
    expect(await workspace.inspectRecoveryState(candidate)).toBe('partial')
    fs.files.set('adv/scenes/station.md', '---\nid: station\nname: External Conflict\n---\nChanged.\n')
    expect(await workspace.inspectRecoveryState(candidate)).toBe('conflict')
  })

  it('enforces audition confirmation gate on voice selection without touching catalog, and detects stale dependencies', async () => {
    const initial = baseProject()
    const wav = makeFakeWavBlob('lin-line-1')
    const inputFingerprint = sha256Hex(canonicalJson({
      spokenText: '列车还没到。'.normalize('NFC'),
      locale: 'zh-CN',
      speakerId: 'lin',
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: LIN_PROFILE_REV,
      parameters: {},
    }))
    const regCatalog = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [{
        id: ASSET_ID_1,
        type: 'audio',
        kind: 'voice',
        path: 'voice/line-1.wav',
        sha256: wav.sha256,
        bytes: wav.bytes,
        mimeType: 'audio/wav',
        duration: 2.5,
        characterId: 'lin',
      }],
    }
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
                sha256: wav.sha256,
                providerId: 'author-import',
                voiceId: 'lin-v1',
                model: 'recorded',
                voiceProfileRevision: LIN_PROFILE_REV,
                inputFingerprint,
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

    const regCandidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: initial },
      origin: { kind: 'manual-import' },
      target: {
        kind: 'voice',
        assetId: ASSET_ID_1,
        lineId: LINE_ID,
        locale: 'zh-CN',
        takeId: TAKE_ID_1,
        speakerId: 'lin',
        lineText: '列车还没到。',
        sourcePath: 'adv/chapters/01.adv.md',
        phase: 'registered',
      },
      writes: {
        'adv/assets.json': JSON.stringify(regCatalog),
        'adv/audio/voice-ledger.json': JSON.stringify(regLedger),
      },
      durationSec: 2.5,
      reason: 'Register voice take',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })

    const fs = createInMemoryFs(initial)
    const workspace = createStudioMediaAdoptionWorkspace({
      fs,
      projectId: 'demo',
      hostCapabilities: ['create-source', 'modify-source', 'delete-source', 'catalog-media', 'voice-take'],
      inspectVoice: stubVoiceInspector(2.5),
      now: () => '2026-12-24T10:05:00.000Z',
    })

    const regResult = await workspace.adopt(regCandidate, { blob: wav.blob })
    expect(regResult.changedPaths).toEqual(['adv/assets.json', 'adv/audio/voice-ledger.json'])
    expect(fs.blobs.has('adv/assets/voice/line-1.wav')).toBe(true)

    const afterReg = Object.fromEntries(fs.files.entries())
    const selLedger = structuredClone(regLedger)
    selLedger.lines[LINE_ID].locales['zh-CN'].selectedTake = TAKE_ID_1 as unknown as null

    const selCandidate = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: afterReg },
      origin: { kind: 'manual-import' },
      target: {
        kind: 'voice',
        assetId: ASSET_ID_1,
        lineId: LINE_ID,
        locale: 'zh-CN',
        takeId: TAKE_ID_1,
        speakerId: 'lin',
        lineText: '列车还没到。',
        sourcePath: 'adv/chapters/01.adv.md',
        phase: 'selected',
      },
      writes: { 'adv/audio/voice-ledger.json': JSON.stringify(selLedger) },
      durationSec: 2.5,
      reason: 'Select auditioned take',
      hostCapabilities: ['modify-source', 'catalog-media', 'voice-take'],
    })

    // Missing or mismatched audition confirmation MUST block selection.
    await expect(workspace.adopt(selCandidate)).rejects.toMatchObject({ code: 'invalid_voice' })
    await expect(workspace.adopt(selCandidate, {
      auditioned: { takeId: TAKE_ID_1, sha256: '0'.repeat(64), confirmedAt: '2026-12-24T10:06:00.000Z' },
    })).rejects.toMatchObject({ code: 'invalid_voice' })

    // Unrelated chapter edit leaves selection candidate reusable.
    fs.files.set('adv/chapters/02.adv.md', '# 尾声 {#epilogue}\n\n无关修改。\n')
    const selResult = await workspace.adopt(selCandidate, {
      auditioned: { takeId: TAKE_ID_1, sha256: wav.sha256, confirmedAt: '2026-12-24T10:06:00.000Z' },
    })
    expect(selResult.changedPaths).toEqual(['adv/audio/voice-ledger.json'])

    // Stale dependency blocks adoption.
    await workspace.undo(selCandidate, selResult.receipt)
    fs.files.set('adv/chapters/01.adv.md', `# 开场 {#start}\n\n@lin\n列车已经开走了。 {#${LINE_ID}}\n`)
    await expect(workspace.adopt(selCandidate, {
      auditioned: { takeId: TAKE_ID_1, sha256: wav.sha256, confirmedAt: '2026-12-24T10:07:00.000Z' },
    })).rejects.toMatchObject({ code: 'source_conflict' })
  })

  it('rejects tampered candidates, mismatched identity/receipts, missing delete-source on undo, and supports Unicode root', async () => {
    const initial = baseProject('剧情')
    const img = makeFakeImageBlob('unicode-char')
    const nextCatalog = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: '剧情/assets' } },
      assets: [{
        id: 'char-lin-default',
        type: 'image',
        kind: 'character',
        path: 'characters/lin.webp',
        sha256: img.sha256,
        bytes: img.bytes,
        mimeType: 'image/webp',
        width: 512,
        height: 512,
        characterId: 'lin',
        expression: 'default',
      }],
    }
    const candidate = await prepareAuthoringMediaCandidate({
      workspaceId: 'ws-u',
      project: { id: 'demo', files: initial },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: 'char-lin-default', characterId: 'lin' },
      writes: { '剧情/assets.json': JSON.stringify(nextCatalog) },
      dimensions: { width: 512, height: 512 },
      reason: 'Unicode root character portrait',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })

    const fs = createInMemoryFs(initial)
    const workspace = createStudioMediaAdoptionWorkspace({
      fs,
      projectId: 'demo',
      workspaceId: 'ws-u',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(512, 512),
    })

    const tampered = { ...candidate, reason: 'Tampered', changes: candidate.changes.map(ch => ({ ...ch, before: '{}' })) }
    await expect(workspace.adopt(tampered, { blob: img.blob })).rejects.toThrowError(MediaLifecycleError)

    const wrongProjectWorkspace = createStudioMediaAdoptionWorkspace({
      fs,
      projectId: 'other-project',
      workspaceId: 'ws-u',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(512, 512),
    })
    await expect(wrongProjectWorkspace.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_authority' })

    const adopted = await workspace.adopt(candidate, { blob: img.blob })
    expect(adopted.mediaPath).toBe('剧情/assets/characters/lin.webp')
    expect(fs.blobs.has('剧情/assets/characters/lin.webp')).toBe(true)

    await expect(workspace.undo(candidate, { ...adopted.receipt, candidateFingerprint: `sha256:${'f'.repeat(64)}` })).rejects.toMatchObject({ code: 'invalid_authority' })
    const undone = await workspace.undo(candidate, adopted.receipt)
    expect(undone.preservedMediaPaths).toEqual(['剧情/assets/characters/lin.webp'])
    expect(fs.blobs.has('剧情/assets/characters/lin.webp')).toBe(true)

    // Missing delete-source host capability blocks undo of a newly created file; adding it succeeds.
    const noCatalog = { ...initial }
    delete noCatalog['剧情/assets.json']
    const createCand = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: noCatalog },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'character', assetId: 'char-lin-default', characterId: 'lin' },
      writes: { '剧情/assets.json': JSON.stringify(nextCatalog) },
      dimensions: { width: 512, height: 512 },
      reason: 'Create Unicode catalog',
      hostCapabilities: ['create-source', 'catalog-media'],
    })
    const createFs = createInMemoryFs(noCatalog)
    const noDeleteWorkspace = createStudioMediaAdoptionWorkspace({
      fs: createFs,
      projectId: 'demo',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(512, 512),
    })
    const created = await noDeleteWorkspace.adopt(createCand, { blob: img.blob })
    await expect(noDeleteWorkspace.undo(createCand, created.receipt)).rejects.toMatchObject({ code: 'invalid_authority' })
    const withDeleteWorkspace = createStudioMediaAdoptionWorkspace({
      fs: createFs,
      projectId: 'demo',
      hostCapabilities: ['create-source', 'modify-source', 'delete-source', 'catalog-media'],
      inspectImage: stubImageInspector(512, 512),
    })
    await withDeleteWorkspace.undo(createCand, created.receipt)
    expect(createFs.files.has('剧情/assets.json')).toBe(false)
    expect(createFs.blobs.has('剧情/assets/characters/lin.webp')).toBe(true)
  })

  it('covers Cycle 2 review regressions: M1 rollback binary safety, M2 dropped flush, M3 locked WAV check, M4 four-state recover, M5 already_adopted, M6 workspaceId, M7 mutation, S1/S2/N1', async () => {
    const initial = baseProject()
    const img = makeFakeImageBlob('station-v2')
    const sameSizeWrong = makeFakeImageBlob('station-vX')
    expect(sameSizeWrong.bytes).toBe(img.bytes)
    const nextCatalog = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [{
        id: 'bg-station',
        type: 'image',
        kind: 'background',
        path: 'bg/station.webp',
        sha256: img.sha256,
        bytes: img.bytes,
        mimeType: 'image/webp',
        width: 1280,
        height: 720,
        sceneId: 'station',
      }],
    }
    const nextScene = '---\nid: station\nname: Station\ntype: image\nassetId: bg-station\n---\nQuiet platform body.\n'
    const candidate = await prepareAuthoringMediaCandidate({
      workspaceId: 'ws-strict',
      project: { id: 'demo', files: initial },
      origin: { kind: 'manual-import' },
      target: { kind: 'image', role: 'background', assetId: 'bg-station', sceneId: 'station' },
      writes: {
        'adv/assets.json': JSON.stringify(nextCatalog),
        'adv/scenes/station.md': nextScene,
      },
      dimensions: { width: 1280, height: 720 },
      reason: 'Import background',
      hostCapabilities: ['modify-source', 'catalog-media'],
    })

    // M6: workspace without workspaceId cannot adopt scoped candidate.
    const fsM6 = createInMemoryFs(initial)
    const unscopedWs = createStudioMediaAdoptionWorkspace({
      fs: fsM6,
      projectId: 'demo',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
    })
    await expect(unscopedWs.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_authority' })

    // N1: invalid now() timestamp is rejected before mutating files.
    const badClockWs = createStudioMediaAdoptionWorkspace({
      fs: fsM6,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => 'not-a-timestamp',
    })
    await expect(badClockWs.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(fsM6.blobs.size).toBe(0)

    // S3: same-size SHA-256 mismatch is rejected.
    const wsM6 = createStudioMediaAdoptionWorkspace({
      fs: fsM6,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T12:00:00.000Z',
    })
    await expect(wsM6.adopt(candidate, { blob: sameSizeWrong.blob })).rejects.toMatchObject({ code: 'invalid_media' })

    // M1: concurrent author edit during failed flush prevents binary cleanup during rollback.
    const fsM1 = createInMemoryFs(initial)
    let firstFlush = true
    fsM1.flush = async () => {
      if (firstFlush) {
        firstFlush = false
        fsM1.files.set('adv/chapters/03.adv.md', '# Concurrent\n')
        throw new Error('DISK_FLUSH_FAILED')
      }
    }
    const wsM1 = createStudioMediaAdoptionWorkspace({
      fs: fsM1,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T12:00:00.000Z',
    })
    await expect(wsM1.adopt(candidate, { blob: img.blob })).rejects.toThrow()
    expect(fsM1.blobs.has('adv/assets/bg/station.webp')).toBe(true)

    // M2: silently dropped write fails validateAfter.
    const fsM2 = createInMemoryFs(initial)
    fsM2.writeFile = async () => {}
    const wsM2 = createStudioMediaAdoptionWorkspace({
      fs: fsM2,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T12:00:00.000Z',
    })
    await expect(wsM2.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'source_conflict' })

    // S2: invalid unrelated edit prevents writing any binary/metadata bytes.
    const fsS2 = createInMemoryFs({ ...initial, 'adv/characters/broken.character.md': '---\nid: 123\nname: Broken\n---\n' })
    const wsS2 = createStudioMediaAdoptionWorkspace({
      fs: fsS2,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T12:00:00.000Z',
    })
    await expect(wsS2.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_catalog' })
    expect(fsS2.blobs.has('adv/assets/bg/station.webp')).toBe(false)

    // M4 + M5: missing binary reports 'partial', deleted binary blocks already_adopted receipt even with input blob, recover restores cleanly.
    const fsM4 = createInMemoryFs(initial)
    const wsM4 = createStudioMediaAdoptionWorkspace({
      fs: fsM4,
      projectId: 'demo',
      workspaceId: 'ws-strict',
      hostCapabilities: ['modify-source', 'catalog-media'],
      inspectImage: stubImageInspector(1280, 720),
      now: () => '2026-12-24T12:00:00.000Z',
    })
    await wsM4.adopt(candidate, { blob: img.blob })
    fsM4.blobs.delete('adv/assets/bg/station.webp')
    expect(await wsM4.inspectRecoveryState(candidate)).toBe('partial')
    await expect(wsM4.adopt(candidate, { blob: img.blob })).rejects.toMatchObject({ code: 'invalid_media' })
    const recovered = await wsM4.recover(candidate, 'after', { blob: img.blob })
    expect(recovered.recoveryState).toBe('after')
    expect(fsM4.blobs.has('adv/assets/bg/station.webp')).toBe(true)

    // Mixed source states recover cleanly to 'before' without deleting binary.
    fsM4.files.set('adv/assets.json', initial['adv/assets.json']!)
    expect(await wsM4.inspectRecoveryState(candidate)).toBe('partial')
    const reverted = await wsM4.recover(candidate, 'before')
    expect(reverted.recoveryState).toBe('before')
    expect(fsM4.blobs.has('adv/assets/bg/station.webp')).toBe(true)

    // M7: mutable candidate object replaced mid-await cannot bypass audition confirmation.
    const wav = makeFakeWavBlob('lin-m7')
    const fp = sha256Hex(canonicalJson({
      spokenText: '列车还没到。'.normalize('NFC'),
      locale: 'zh-CN',
      speakerId: 'lin',
      providerId: 'author-import',
      voiceId: 'lin-v1',
      model: 'recorded',
      voiceProfileRevision: LIN_PROFILE_REV,
      parameters: {},
    }))
    const regCatalog = {
      schemaVersion: 2,
      id: 'demo',
      defaultProfile: 'local',
      profiles: { local: { provider: 'project', root: 'adv/assets' } },
      assets: [{
        id: ASSET_ID_1,
        type: 'audio',
        kind: 'voice',
        path: 'voice/line-m7.wav',
        sha256: wav.sha256,
        bytes: wav.bytes,
        mimeType: 'audio/wav',
        duration: 2.5,
        characterId: 'lin',
      }],
    }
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
                sha256: wav.sha256,
                providerId: 'author-import',
                voiceId: 'lin-v1',
                model: 'recorded',
                voiceProfileRevision: LIN_PROFILE_REV,
                inputFingerprint: fp,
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
    const regCand = await prepareAuthoringMediaCandidate({
      project: { id: 'demo', files: initial },
      origin: { kind: 'manual-import' },
      target: { kind: 'voice', assetId: ASSET_ID_1, lineId: LINE_ID, locale: 'zh-CN', takeId: TAKE_ID_1, speakerId: 'lin', lineText: '列车还没到。', sourcePath: 'adv/chapters/01.adv.md', phase: 'registered' },
      writes: { 'adv/assets.json': JSON.stringify(regCatalog), 'adv/audio/voice-ledger.json': JSON.stringify(regLedger) },
      durationSec: 2.5,
      reason: 'Reg m7',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
    })
    const mutableReg = JSON.parse(JSON.stringify(regCand))
    const fsM7 = createInMemoryFs(initial)
    const wsM7 = createStudioMediaAdoptionWorkspace({
      fs: fsM7,
      projectId: 'demo',
      hostCapabilities: ['create-source', 'modify-source', 'catalog-media', 'voice-take'],
      inspectVoice: async (file) => {
        mutableReg.evidence.target.phase = 'selected'
        return await stubVoiceInspector(2.5)(file)
      },
      now: () => '2026-12-24T12:00:00.000Z',
    })
    const regOk = await wsM7.adopt(mutableReg, { blob: wav.blob })
    expect(regOk.changedPaths).toEqual(['adv/assets.json', 'adv/audio/voice-ledger.json'])
    // Ensure ledger selectedTake remained null (registration snapshot stayed immutable).
    expect(JSON.parse(fsM7.files.get('adv/audio/voice-ledger.json')!).lines[LINE_ID].locales['zh-CN'].selectedTake).toBeNull()
  })
})
