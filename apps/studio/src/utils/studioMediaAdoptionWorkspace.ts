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

export interface StudioMediaRecoveryResult {
  readonly destination: 'before' | 'after'
  readonly changedPaths: readonly string[]
  readonly preservedMediaPaths: readonly string[]
  readonly recoveryState: 'before' | 'after'
}

export interface StudioMediaAdoptionWorkspaceOptions {
  readonly fs: IFileSystem
  readonly projectId: string
  readonly workspaceId?: string
  readonly hostCapabilities: readonly JointHostCapability[]
  /** Authoritative server allowlist required when adopting `managed-job` candidates. */
  readonly allowedCapabilities?: readonly string[]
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

function sameFileMap(left: Readonly<Record<string, string>>, right: Readonly<Record<string, string>>): boolean {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length)
    return false
  for (const key of leftKeys) {
    if (!Object.hasOwn(right, key) || left[key] !== right[key])
      return false
  }
  return true
}

function cloneAndFreezePlain<T>(value: T, depth = 0): T {
  if (depth > 24)
    throw new MediaLifecycleError('invalid_input', 'Candidate exceeds maximum nesting depth')
  if (value === null || typeof value !== 'object')
    return value
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (let i = 0; i < value.length; i++) {
      const desc = Object.getOwnPropertyDescriptor(value, String(i))
      if (!desc || 'get' in desc || 'set' in desc)
        throw new MediaLifecycleError('invalid_input', 'Candidate array contains missing or accessor element')
      out.push(cloneAndFreezePlain(desc.value, depth + 1))
    }
    return Object.freeze(out) as unknown as T
  }
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null)
    throw new MediaLifecycleError('invalid_input', 'Candidate must contain only plain objects')
  const out: Record<string, unknown> = Object.create(null)
  for (const name of Object.getOwnPropertyNames(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, name)
    if (!desc)
      continue
    if ('get' in desc || 'set' in desc)
      throw new MediaLifecycleError('invalid_input', `Candidate contains accessor property: ${name}`)
    if (desc.enumerable)
      out[name] = cloneAndFreezePlain(desc.value, depth + 1)
  }
  return Object.freeze(out) as T
}

function captureAuditionConfirmation(value: MediaAuditionConfirmation | undefined): MediaAuditionConfirmation | undefined {
  if (value === undefined)
    return undefined
  return cloneAndFreezePlain(value)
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
  const { fs, projectId, workspaceId, hostCapabilities, allowedCapabilities, assertCurrent } = options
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
    if (candidate.workspaceId !== undefined && candidate.workspaceId !== workspaceId)
      throw new MediaLifecycleError('invalid_authority', 'Candidate workspaceId does not match workspace identity')
    if (workspaceId !== undefined && candidate.workspaceId !== workspaceId)
      throw new MediaLifecycleError('invalid_authority', 'Workspace requires matching candidate workspaceId')
    const valid = await verifyMediaCandidateIntegrity(candidate, {
      expectedProjectId: projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
      ...(receipt !== undefined ? { receipt } : {}),
    })
    if (!valid)
      throw new MediaLifecycleError('invalid_authority', 'Media candidate integrity verification failed')
  }

  function assertCandidateAuthority(
    candidate: AuthoringMediaCandidate,
    operations: Readonly<Record<string, 'create' | 'modify' | 'delete'>>,
  ): void {
    const isManaged = candidate.origin.kind === 'managed-job'
    assertJointAuthority({
      capability: isManaged ? 'dispatch-media-job' : 'manual-import',
      ...(isManaged ? { allowedCapabilities } : {}),
      tool: candidate.evidence.target.kind === 'image' ? 'adopt-media' : 'adopt-voice-take',
      artifactKind: candidate.evidence.target.kind === 'image' ? 'media-image' : 'media-voice-take',
      paths: candidate.changes.map(change => change.path),
      root: candidate.baseline.root,
      hostCapabilities,
    }, operations)
  }

  function buildOperations(
    candidate: AuthoringMediaCandidate,
    inverse = false,
  ): Record<string, 'create' | 'modify' | 'delete'> {
    const operations: Record<string, 'create' | 'modify' | 'delete'> = Object.create(null)
    for (const change of candidate.changes) {
      if (inverse)
        operations[change.path] = change.before === null ? 'delete' : 'modify'
      else
        operations[change.path] = change.before === null ? 'create' : change.after === null ? 'delete' : 'modify'
    }
    return operations
  }

  async function assertCompilesClean(files: Readonly<Record<string, string>>): Promise<void> {
    const compiled = await compileProject({ id: projectId, files: { ...files } }, { allowEmptyAssetManifest: true })
    const errorDiag = compiled.diagnostics.find(item => item.severity === 'error')
    if (errorDiag)
      throw new MediaLifecycleError('invalid_catalog', `${errorDiag.code}: ${errorDiag.message}`)
  }

  function assertReadDependenciesIntact(
    candidate: AuthoringMediaCandidate,
    files: Readonly<Record<string, string>>,
  ): void {
    const changePaths = new Set(candidate.changes.map(change => change.path))
    for (const path of Object.keys(candidate.baseline.dependencies)) {
      if (changePaths.has(path))
        continue
      const expected = candidate.baseline.dependencies[path]
      const actual = Object.hasOwn(files, path) ? files[path]! : null
      if (actual !== expected)
        throw new MediaLifecycleError('source_conflict', `Candidate read dependency changed: ${path}`)
    }
  }

  async function verifyDecodedBytes(candidate: AuthoringMediaCandidate, blob: Blob): Promise<void> {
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

  async function verifyCandidateMediaBytes(rawCandidate: AuthoringMediaCandidate, blob: Blob): Promise<void> {
    const candidate = cloneAndFreezePlain(rawCandidate)
    await assertIntegrity(candidate)
    await verifyDecodedBytes(candidate, blob)
  }

  async function inspectPersistedBinaryState(
    candidate: AuthoringMediaCandidate,
    scope: IFileSystem,
  ): Promise<'valid' | 'missing' | 'invalid'> {
    if (!(await scope.exists(candidate.evidence.mediaPath)))
      return 'missing'
    try {
      const blob = await scope.readBlob(candidate.evidence.mediaPath)
      await verifyDecodedBytes(candidate, blob)
      return 'valid'
    }
    catch {
      return 'invalid'
    }
  }

  async function inspectRecoveryStateInternal(
    candidate: AuthoringMediaCandidate,
    scope: IFileSystem,
  ): Promise<MediaRecoveryState> {
    await assertIntegrity(candidate)
    const files = await snapshotFiles(scope)
    try {
      assertReadDependenciesIntact(candidate, files)
    }
    catch {
      return 'conflict'
    }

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

    const binaryState = await inspectPersistedBinaryState(candidate, scope)
    if (binaryState === 'invalid')
      return 'conflict'
    if (matchesAfter === candidate.changes.length)
      return binaryState === 'valid' ? 'after' : 'partial'
    return 'partial'
  }

  async function inspectRecoveryState(
    rawCandidate: AuthoringMediaCandidate,
    scope: IFileSystem = fs,
  ): Promise<MediaRecoveryState> {
    const candidate = cloneAndFreezePlain(rawCandidate)
    return await inspectRecoveryStateInternal(candidate, scope)
  }

  function buildReceipt(candidate: AuthoringMediaCandidate): MediaAdoptionReceipt {
    const adoptedAt = now()
    if (!isValidUtcIso(adoptedAt))
      throw new MediaLifecycleError('invalid_input', `Invalid adoption receipt timestamp: ${String(adoptedAt)}`)
    return Object.freeze({
      candidateId: candidate.id,
      candidateFingerprint: candidate.fingerprint,
      projectId,
      ...(workspaceId !== undefined ? { workspaceId } : {}),
      adoptedAt,
    })
  }

  async function adopt(
    rawCandidate: AuthoringMediaCandidate,
    input: { readonly blob?: Blob, readonly auditioned?: MediaAuditionConfirmation } = {},
  ): Promise<StudioMediaAdoptionResult> {
    assertCurrent?.()
    // Capture immutable snapshots before the first await to prevent TOCTOU mutations (M7).
    const candidate = cloneAndFreezePlain(rawCandidate)
    const auditioned = captureAuditionConfirmation(input.auditioned)
    const inputBlob = input.blob
    await assertIntegrity(candidate)
    assertAuditionConfirmation(candidate, auditioned)
    const receipt = buildReceipt(candidate)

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

    const operations = buildOperations(candidate, false)
    assertCandidateAuthority(candidate, operations)

    const { evidence } = candidate
    const isVoiceSelection = evidence.target.kind === 'voice' && evidence.target.phase === 'selected'

    // Serialized read-only confirmation for already-adopted candidates (M5): never trust inputBlob.
    if (reuse.status === 'already_adopted') {
      await commitStudioProjectFiles(fs, [], {
        assertCurrent,
        acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
        acceptsMediaPath: isSafeUnicodeMediaPath,
        async validateCurrent(scope) {
          assertCandidateAuthority(candidate, operations)
          const latestFiles = await snapshotFiles(scope)
          const latestReuse = await evaluateMediaCandidateReuse(candidate, latestFiles, {
            expectedProjectId: projectId,
            ...(workspaceId !== undefined ? { workspaceId } : {}),
          })
          if (latestReuse.status !== 'already_adopted')
            throw new MediaLifecycleError('source_conflict', 'Adopted candidate source state changed during confirmation')
          assertReadDependenciesIntact(candidate, latestFiles)
          if (!(await scope.exists(evidence.mediaPath)))
            throw new MediaLifecycleError('invalid_media', `Adopted media binary is missing at ${evidence.mediaPath}`)
          const persistedBlob = await scope.readBlob(evidence.mediaPath)
          await verifyDecodedBytes(candidate, persistedBlob)
          await assertCompilesClean(latestFiles)
        },
      })
      return Object.freeze({
        receipt,
        changedPaths: Object.freeze([]),
        mediaPath: evidence.mediaPath,
        recoveryState: 'after',
      })
    }

    let mediaEntries: readonly StudioNativeMedia[] | undefined
    if (!isVoiceSelection) {
      let blob: Blob
      if (inputBlob)
        blob = inputBlob
      else if (await fs.exists(evidence.mediaPath))
        blob = await fs.readBlob(evidence.mediaPath)
      else
        throw new MediaLifecycleError('invalid_media', `Media binary bytes are required to adopt ${evidence.mediaPath}`)
      await verifyDecodedBytes(candidate, blob)
      mediaEntries = [{
        path: evidence.mediaPath,
        blob,
        sha256: evidence.sha256,
        bytes: evidence.bytes,
      }]
    }

    const changes = candidate.changes.map(change => ({
      path: change.path,
      expected: change.before,
      content: change.after,
    }))

    let entrySnapshot: Record<string, string> | undefined
    await commitStudioProjectFiles(fs, changes, {
      assertCurrent,
      ...(mediaEntries ? { media: mediaEntries } : {}),
      acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
      acceptsMediaPath: isSafeUnicodeMediaPath,
      async validateCurrent(scope) {
        const latestFiles = await snapshotFiles(scope)
        // On rollback compensation (2nd+ invocation), require full entry snapshot equality
        // so we never delete media referenced by a concurrent author edit (M1).
        if (entrySnapshot !== undefined) {
          if (!sameFileMap(entrySnapshot, latestFiles))
            throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
          return
        }
        assertCandidateAuthority(candidate, operations)
        const latestReuse = await evaluateMediaCandidateReuse(candidate, latestFiles, {
          expectedProjectId: projectId,
          ...(workspaceId !== undefined ? { workspaceId } : {}),
        })
        if (latestReuse.status !== 'reusable')
          throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
        // Verify registered WAV inside the locked scope before mutating ledger (M3).
        if (isVoiceSelection) {
          if (!(await scope.exists(evidence.mediaPath)))
            throw new MediaLifecycleError('invalid_media', `Registered voice binary is missing at ${evidence.mediaPath}`)
          const diskBlob = await scope.readBlob(evidence.mediaPath)
          await verifyDecodedBytes(candidate, diskBlob)
        }
        // Compile projected destination before writing any bytes (S2).
        const projected: Record<string, string> = { ...latestFiles }
        for (const change of candidate.changes) {
          if (change.after === null)
            delete projected[change.path]
          else
            projected[change.path] = change.after
        }
        await assertCompilesClean(projected)
        entrySnapshot = latestFiles
      },
      async validateAfter(scope) {
        const persistedFiles = await snapshotFiles(scope)
        // Verify exact persisted destination bytes, dependencies, binary, and compile (M2).
        for (const change of candidate.changes) {
          const actual = Object.hasOwn(persistedFiles, change.path) ? persistedFiles[change.path]! : null
          if (actual !== change.after)
            throw new MediaLifecycleError('source_conflict', `Persisted file mismatch after adoption: ${change.path}`)
        }
        assertReadDependenciesIntact(candidate, persistedFiles)
        if (!(await scope.exists(evidence.mediaPath)))
          throw new MediaLifecycleError('invalid_media', `Persisted media binary missing after adoption: ${evidence.mediaPath}`)
        const persistedBlob = await scope.readBlob(evidence.mediaPath)
        await verifyDecodedBytes(candidate, persistedBlob)
        await assertCompilesClean(persistedFiles)
      },
    })

    return Object.freeze({
      receipt,
      changedPaths: Object.freeze(candidate.changes.map(change => change.path)),
      mediaPath: evidence.mediaPath,
      recoveryState: 'after',
    })
  }

  async function recover(
    rawCandidate: AuthoringMediaCandidate,
    destination: 'before' | 'after',
    input: { readonly blob?: Blob, readonly auditioned?: MediaAuditionConfirmation } = {},
  ): Promise<StudioMediaRecoveryResult> {
    assertCurrent?.()
    const candidate = cloneAndFreezePlain(rawCandidate)
    const auditioned = captureAuditionConfirmation(input.auditioned)
    const inputBlob = input.blob
    await assertIntegrity(candidate)

    const initialState = await inspectRecoveryStateInternal(candidate, fs)
    if (initialState === 'conflict')
      throw new MediaLifecycleError('source_conflict', 'Cannot recover media candidate from a conflicted state')

    const { evidence } = candidate
    const operations = buildOperations(candidate, destination === 'before')
    assertCandidateAuthority(candidate, operations)

    if (destination === 'after') {
      assertAuditionConfirmation(candidate, auditioned)
      const isVoiceSelection = evidence.target.kind === 'voice' && evidence.target.phase === 'selected'
      let mediaEntries: readonly StudioNativeMedia[] | undefined
      if (!isVoiceSelection && !(await fs.exists(evidence.mediaPath))) {
        if (!inputBlob)
          throw new MediaLifecycleError('invalid_media', `Media binary bytes are required to recover ${evidence.mediaPath}`)
        await verifyDecodedBytes(candidate, inputBlob)
        mediaEntries = [{
          path: evidence.mediaPath,
          blob: inputBlob,
          sha256: evidence.sha256,
          bytes: evidence.bytes,
        }]
      }
      const pendingChanges: Array<{ path: string, expected: string | null, content: string | null }> = []
      const preFiles = await snapshotFiles()
      for (const change of candidate.changes) {
        const actual = Object.hasOwn(preFiles, change.path) ? preFiles[change.path]! : null
        if (actual === change.before)
          pendingChanges.push({ path: change.path, expected: change.before, content: change.after })
        else if (actual !== change.after)
          throw new MediaLifecycleError('source_conflict', `Cannot recover modified file: ${change.path}`)
      }
      let entrySnapshot: Record<string, string> | undefined
      await commitStudioProjectFiles(fs, pendingChanges, {
        assertCurrent,
        ...(mediaEntries ? { media: mediaEntries } : {}),
        acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
        acceptsMediaPath: isSafeUnicodeMediaPath,
        async validateCurrent(scope) {
          const latestFiles = await snapshotFiles(scope)
          if (entrySnapshot !== undefined) {
            if (!sameFileMap(entrySnapshot, latestFiles))
              throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
            return
          }
          assertCandidateAuthority(candidate, operations)
          if (await inspectRecoveryStateInternal(candidate, scope) === 'conflict')
            throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
          if (!mediaEntries) {
            if (!(await scope.exists(evidence.mediaPath)))
              throw new MediaLifecycleError('invalid_media', `Missing media binary for recovery: ${evidence.mediaPath}`)
            await verifyDecodedBytes(candidate, await scope.readBlob(evidence.mediaPath))
          }
          const projected: Record<string, string> = { ...latestFiles }
          for (const change of candidate.changes) {
            if (change.after === null)
              delete projected[change.path]
            else
              projected[change.path] = change.after
          }
          await assertCompilesClean(projected)
          entrySnapshot = latestFiles
        },
        async validateAfter(scope) {
          const persistedFiles = await snapshotFiles(scope)
          for (const change of candidate.changes) {
            const actual = Object.hasOwn(persistedFiles, change.path) ? persistedFiles[change.path]! : null
            if (actual !== change.after)
              throw new MediaLifecycleError('source_conflict', `Recovery to after did not persist: ${change.path}`)
          }
          assertReadDependenciesIntact(candidate, persistedFiles)
          if (!(await scope.exists(evidence.mediaPath)))
            throw new MediaLifecycleError('invalid_media', `Missing media binary after recovery: ${evidence.mediaPath}`)
          await verifyDecodedBytes(candidate, await scope.readBlob(evidence.mediaPath))
          await assertCompilesClean(persistedFiles)
        },
      })
      return Object.freeze({
        destination: 'after',
        changedPaths: Object.freeze(pendingChanges.map(change => change.path)),
        preservedMediaPaths: Object.freeze([evidence.mediaPath]),
        recoveryState: 'after',
      })
    }

    // Recover to 'before': never deletes binary media.
    const preFiles = await snapshotFiles()
    const revertChanges: Array<{ path: string, expected: string | null, content: string | null }> = []
    for (const change of candidate.changes) {
      const actual = Object.hasOwn(preFiles, change.path) ? preFiles[change.path]! : null
      if (actual === change.after)
        revertChanges.push({ path: change.path, expected: change.after, content: change.before })
      else if (actual !== change.before)
        throw new MediaLifecycleError('source_conflict', `Cannot revert modified file: ${change.path}`)
    }
    await commitStudioProjectFiles(fs, revertChanges, {
      assertCurrent,
      acceptsPath: (path: string) => isSafeVerifierWritePath(path, candidate.baseline.root),
      acceptsMediaPath: isSafeUnicodeMediaPath,
      async validateCurrent(scope) {
        assertCandidateAuthority(candidate, operations)
        if (await inspectRecoveryStateInternal(candidate, scope) === 'conflict')
          throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
        const latestFiles = await snapshotFiles(scope)
        const projected: Record<string, string> = { ...latestFiles }
        for (const change of candidate.changes) {
          if (change.before === null)
            delete projected[change.path]
          else
            projected[change.path] = change.before
        }
        await assertCompilesClean(projected)
      },
      async validateAfter(scope) {
        const persistedFiles = await snapshotFiles(scope)
        for (const change of candidate.changes) {
          const actual = Object.hasOwn(persistedFiles, change.path) ? persistedFiles[change.path]! : null
          if (actual !== change.before)
            throw new MediaLifecycleError('source_conflict', `Recovery to before did not persist: ${change.path}`)
        }
        await assertCompilesClean(persistedFiles)
      },
    })
    return Object.freeze({
      destination: 'before',
      changedPaths: Object.freeze(revertChanges.map(change => change.path)),
      preservedMediaPaths: Object.freeze([evidence.mediaPath]),
      recoveryState: 'before',
    })
  }

  async function undo(
    rawCandidate: AuthoringMediaCandidate,
    rawReceipt: MediaAdoptionReceipt,
  ): Promise<StudioMediaUndoResult> {
    assertCurrent?.()
    const candidate = cloneAndFreezePlain(rawCandidate)
    const receipt = cloneAndFreezePlain(rawReceipt)
    await assertIntegrity(candidate, receipt)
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
        const persistedFiles = await snapshotFiles(scope)
        for (const change of undoPlan.changes) {
          const actual = Object.hasOwn(persistedFiles, change.path) ? persistedFiles[change.path]! : null
          if (actual !== change.after)
            throw new MediaLifecycleError('source_conflict', `Undo did not persist cleanly for ${change.path}`)
        }
        await assertCompilesClean(persistedFiles)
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
    recover,
    undo,
  }
}
