import type {
  AuthoringMediaCandidate,
  JointHostCapability,
  MediaAdoptionReceipt,
} from '@advjs/agent'
import type { AdvProjectFileMap } from '@advjs/types'
import type { IFileSystem } from './fs'
import type { StudioNativeMedia } from './nativeProjectMutation'
import {
  assertJointAuthority,
  evaluateMediaCandidateReuse,
  isSafeVerifierWritePath,
  MediaLifecycleError,
  planMediaCandidateUndo,
  verifyMediaCandidateIntegrity,
} from '@advjs/agent'
import { compileProject } from '@advjs/core'
import { inspectCreativeImage } from './creativeImage'
import { inspectCreativeVoice } from './creativeVoiceImport'
import { commitStudioProjectFiles } from './nativeProjectMutation'

const UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u
const CONTROL_CHAR_RE = /\p{Cc}/u
const WINDOWS_DRIVE_RE = /^[a-z]:/iu
const RESERVED_SEGMENTS = new Set(['.', '..', '.git', 'node_modules'])

export interface MediaAuditionConfirmation {
  readonly takeId: string
  readonly sha256: string
  readonly confirmedAt: string
}

export type MediaRecoveryState = 'before' | 'after' | 'partial' | 'conflict'

export interface StudioMediaAdoptionResult {
  readonly receipt: MediaAdoptionReceipt
  readonly changedPaths: readonly string[]
  readonly mediaPath: string
  readonly recoveryState: 'after'
}

export interface StudioMediaUndoResult {
  readonly changedPaths: readonly string[]
  readonly preservedMediaPaths: readonly string[]
}

export interface StudioMediaAdoptionWorkspaceOptions {
  readonly fs: IFileSystem
  readonly projectId: string
  readonly workspaceId?: string
  readonly hostCapabilities: readonly JointHostCapability[]
  readonly assertCurrent?: () => void
  readonly inspectImage?: typeof inspectCreativeImage
  readonly inspectVoice?: typeof inspectCreativeVoice
  readonly now?: () => string
}

function isValidUtcIso(value: unknown): value is string {
  return typeof value === 'string'
    && UTC_ISO_RE.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value.slice(0, 10)
}

function isSafeUnicodeMediaPath(path: string): boolean {
  if (!path || path.startsWith('/') || path.endsWith('/') || path.includes('\\') || CONTROL_CHAR_RE.test(path) || WINDOWS_DRIVE_RE.test(path))
    return false
  const segments = path.split('/')
  return segments.every(segment => segment.length > 0 && segment.trim() === segment && !RESERVED_SEGMENTS.has(segment.toLowerCase()))
}

function buildFileMap(entries: readonly { path: string, content: string }[]): AdvProjectFileMap {
  const result: Record<string, string> = Object.create(null)
  const sorted = [...entries].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
  for (const entry of sorted)
    result[entry.path] = entry.content
  return result
}

function assertAuditionConfirmation(
  candidate: AuthoringMediaCandidate,
  auditioned: MediaAuditionConfirmation | undefined,
): void {
  if (candidate.evidence.target.kind !== 'voice' || candidate.evidence.target.phase !== 'selected')
    return
  if (!auditioned
    || auditioned.takeId !== candidate.evidence.target.takeId
    || auditioned.sha256 !== candidate.evidence.sha256
    || !isValidUtcIso(auditioned.confirmedAt)) {
    throw new MediaLifecycleError(
      'invalid_voice',
      'Voice selection requires explicit author audition confirmation matching takeId and sha256',
    )
  }
}

/**
 * Decoupled Studio workspace for adopting, verifying, recovering, and conditionally undoing
 * immutable `AuthoringMediaCandidate` records via `commitStudioProjectFiles`.
 * Completely independent of `CreativeTeamRun`.
 */
export function createStudioMediaAdoptionWorkspace(options: StudioMediaAdoptionWorkspaceOptions) {
  const { fs, projectId, workspaceId, hostCapabilities, assertCurrent } = options
  const inspectImage = options.inspectImage ?? inspectCreativeImage
  const inspectVoice = options.inspectVoice ?? inspectCreativeVoice
  const now = options.now ?? (() => new Date().toISOString())

  async function snapshotFiles(scope: IFileSystem = fs): Promise<Record<string, string>> {
    assertCurrent?.()
    if (scope.refresh)
      await scope.refresh()
    assertCurrent?.()
    const files = buildFileMap(await scope.collectAllFiles())
    assertCurrent?.()
    return files
  }

  async function readSourceOrNull(scope: IFileSystem, path: string): Promise<string | null> {
    return await scope.exists(path) ? await scope.readFile(path) : null
  }

  async function assertIntegrity(candidate: AuthoringMediaCandidate, receipt?: MediaAdoptionReceipt): Promise<void> {
    const valid = await verifyMediaCandidateIntegrity(candidate, {
      expectedProjectId: projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
      ...(receipt !== undefined ? { receipt } : {}),
    })
    if (!valid)
      throw new MediaLifecycleError('invalid_authority', 'Media candidate integrity verification failed')
  }

  async function assertCompilesClean(scope: IFileSystem): Promise<void> {
    const files = await snapshotFiles(scope)
    const compiled = await compileProject({ id: projectId, files: { ...files } }, { allowEmptyAssetManifest: true })
    const errorDiag = compiled.diagnostics.find(item => item.severity === 'error')
    if (errorDiag)
      throw new MediaLifecycleError('invalid_catalog', `${errorDiag.code}: ${errorDiag.message}`)
  }

  async function verifyCandidateMediaBytes(candidate: AuthoringMediaCandidate, blob: Blob): Promise<void> {
    await assertIntegrity(candidate)
    const { evidence } = candidate
    if (blob.size !== evidence.bytes)
      throw new MediaLifecycleError('invalid_media', `Media byte size mismatch: expected ${evidence.bytes}, got ${blob.size}`)

    if (evidence.target.kind === 'image') {
      let decoded
      try {
        decoded = await inspectImage(blob)
      }
      catch (cause) {
        throw new MediaLifecycleError('invalid_media', 'Image decoding or format verification failed', { cause })
      }
      if (decoded.image.sha256 !== evidence.sha256
        || decoded.image.mimeType !== evidence.mimeType
        || decoded.image.width !== evidence.dimensions?.width
        || decoded.image.height !== evidence.dimensions?.height) {
        throw new MediaLifecycleError('invalid_media', 'Decoded image metadata does not match candidate evidence')
      }
      return
    }

    let decoded
    try {
      decoded = await inspectVoice(new File([blob], 'media.wav', { type: 'audio/wav' }))
    }
    catch (cause) {
      throw new MediaLifecycleError('invalid_media', 'Voice decoding or format verification failed', { cause })
    }
    if (decoded.sha256 !== evidence.sha256
      || evidence.durationSec === undefined
      || Math.abs(decoded.duration - evidence.durationSec) > 0.001) {
      throw new MediaLifecycleError('invalid_media', 'Decoded voice metadata does not match candidate evidence')
    }
  }

  async function inspectRecoveryState(
    candidate: AuthoringMediaCandidate,
    scope: IFileSystem = fs,
  ): Promise<MediaRecoveryState> {
    await assertIntegrity(candidate)
    let matchesBefore = 0
    let matchesAfter = 0
    for (const change of candidate.changes) {
      const actual = await readSourceOrNull(scope, change.path)
      if (actual === change.before)
        matchesBefore++
      else if (actual === change.after)
        matchesAfter++
      else
        return 'conflict'
    }
    if (matchesBefore === candidate.changes.length)
      return 'before'
    if (matchesAfter === candidate.changes.length)
      return 'after'
    return 'partial'
  }

  async function adopt(
    candidate: AuthoringMediaCandidate,
    input: { readonly blob?: Blob, readonly auditioned?: MediaAuditionConfirmation } = {},
  ): Promise<StudioMediaAdoptionResult> {
    assertCurrent?.()
    const currentFiles = await snapshotFiles()
    const reuse = await evaluateMediaCandidateReuse(candidate, currentFiles, {
      expectedProjectId: projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
    })
    if (reuse.status === 'stale') {
      throw new MediaLifecycleError(
        'source_conflict',
        `Media candidate is stale due to changed dependencies: ${reuse.changedDependencies.join(', ')}`,
      )
    }

    assertAuditionConfirmation(candidate, input.auditioned)

    const { evidence } = candidate
    const isVoiceSelection = evidence.target.kind === 'voice' && evidence.target.phase === 'selected'
    let mediaEntries: readonly StudioNativeMedia[] | undefined
    if (isVoiceSelection) {
      if (!(await fs.exists(evidence.mediaPath)))
        throw new MediaLifecycleError('invalid_media', `Registered voice binary is missing at ${evidence.mediaPath}`)
      const diskBlob = await fs.readBlob(evidence.mediaPath)
      await verifyCandidateMediaBytes(candidate, diskBlob)
    }
    else {
      let blob: Blob
      if (input.blob) {
        blob = input.blob
      }
      else if (await fs.exists(evidence.mediaPath)) {
        blob = await fs.readBlob(evidence.mediaPath)
      }
      else {
        throw new MediaLifecycleError('invalid_media', `Media binary bytes are required to adopt ${evidence.mediaPath}`)
      }
      await verifyCandidateMediaBytes(candidate, blob)
      mediaEntries = [{
        path: evidence.mediaPath,
        blob,
        sha256: evidence.sha256,
        bytes: evidence.bytes,
      }]
    }

    const receipt: MediaAdoptionReceipt = Object.freeze({
      candidateId: candidate.id,
      candidateFingerprint: candidate.fingerprint,
      projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
      adoptedAt: now(),
    })

    if (reuse.status === 'already_adopted') {
      return Object.freeze({
        receipt,
        changedPaths: Object.freeze([]),
        mediaPath: evidence.mediaPath,
        recoveryState: 'after',
      })
    }

    const operations: Record<string, 'create' | 'modify' | 'delete'> = Object.create(null)
    for (const change of candidate.changes)
      operations[change.path] = change.before === null ? 'create' : change.after === null ? 'delete' : 'modify'

    assertJointAuthority({
      capability: 'manual-import',
      tool: evidence.target.kind === 'image' ? 'adopt-media' : 'adopt-voice-take',
      artifactKind: evidence.target.kind === 'image' ? 'media-image' : 'media-voice-take',
      paths: candidate.changes.map(change => change.path),
      root: candidate.baseline.root,
      hostCapabilities,
    }, operations)

    const changes = candidate.changes.map(change => ({
      path: change.path,
      expected: change.before,
      content: change.after,
    }))

    await commitStudioProjectFiles(fs, changes, {
      assertCurrent,
      ...(mediaEntries ? { media: mediaEntries } : {}),
      acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
      acceptsMediaPath: isSafeUnicodeMediaPath,
      async validateCurrent(scope) {
        const latestFiles = await snapshotFiles(scope)
        const latestReuse = await evaluateMediaCandidateReuse(candidate, latestFiles, {
          expectedProjectId: projectId,
          ...(workspaceId !== undefined ? { workspaceId } : {}),
        })
        if (latestReuse.status !== 'reusable')
          throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
      },
      async validateAfter(scope) {
        await assertCompilesClean(scope)
      },
    })

    return Object.freeze({
      receipt,
      changedPaths: Object.freeze(candidate.changes.map(change => change.path)),
      mediaPath: evidence.mediaPath,
      recoveryState: 'after',
    })
  }

  async function undo(
    candidate: AuthoringMediaCandidate,
    receipt: MediaAdoptionReceipt,
  ): Promise<StudioMediaUndoResult> {
    assertCurrent?.()
    const currentFiles = await snapshotFiles()
    const undoPlan = await planMediaCandidateUndo(candidate, currentFiles, {
      expectedProjectId: projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
      receipt,
      hostCapabilities,
    })

    const changes = undoPlan.changes.map(change => ({
      path: change.path,
      expected: change.before,
      content: change.after,
    }))

    await commitStudioProjectFiles(fs, changes, {
      assertCurrent,
      acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
      acceptsMediaPath: isSafeUnicodeMediaPath,
      async validateCurrent(scope) {
        const latestFiles = await snapshotFiles(scope)
        await planMediaCandidateUndo(candidate, latestFiles, {
          expectedProjectId: projectId,
          ...(workspaceId !== undefined ? { workspaceId } : {}),
          receipt,
          hostCapabilities,
        })
      },
      async validateAfter(scope) {
        await assertCompilesClean(scope)
      },
    })

    return Object.freeze({
      changedPaths: Object.freeze(undoPlan.changes.map(change => change.path)),
      preservedMediaPaths: Object.freeze([...undoPlan.preservedMediaPaths]),
    })
  }

  return {
    verifyCandidateMediaBytes,
    inspectRecoveryState,
    adopt,
    undo,
  }
}
