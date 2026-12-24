import type { AgentProjectWorkspace, AgentProjectWorkspaceCommit, AgentProjectWorkspaceSnapshot, AgentWorkspaceIdentity } from '@advjs/agent'
import type { ProjectSourcePatch } from '@advjs/core'
import type { AdvProjectFileMap } from '@advjs/types'
import type { IFileSystem } from './fs'
import { AgentProposalReviewError, computeAgentProjectRevision, computeCanonicalProjectRevision } from '@advjs/agent'
import { applyProjectPatches, compileProject } from '@advjs/core'
import { commitStudioProjectFiles } from './nativeProjectMutation'

const SAFE_PROJECT_TEXT_PATH = /^[\w./-]+$/

function isSafeProposalPath(path: string): boolean {
  if (!path || !SAFE_PROJECT_TEXT_PATH.test(path))
    return false
  if (/^(?:[a-z]+:|\/)/i.test(path) || path.includes('\\'))
    return false
  const segments = path.split('/')
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.toLowerCase() === '.git' || segment.toLowerCase() === 'node_modules'))
    return false
  return path === 'adv.config.json' || path.startsWith('adv/') || /^(?:README|ASSETS|LICENSE)\.md$/.test(path)
}

function fileMap(entries: readonly { content: string, path: string }[]): AdvProjectFileMap {
  return Object.fromEntries(
    entries
      .map(entry => [entry.path, entry.content] as const)
      .sort(([left], [right]) => left.localeCompare(right, 'en')),
  )
}

function matchesExpectedRevision(snapshot: AgentProjectWorkspaceSnapshot, expectedRevision: string): boolean {
  return snapshot.revision === expectedRevision
    || (snapshot.canonicalRevision !== undefined && snapshot.canonicalRevision === expectedRevision)
}

async function assertZeroErrorCompile(projectId: string, files: Readonly<AdvProjectFileMap>): Promise<void> {
  const result = await compileProject({ id: projectId, files })
  const errors = result.diagnostics.filter(item => item.severity === 'error')
  if (errors.length > 0) {
    throw new AgentProposalReviewError(
      'compile_failed',
      'The proposal fails the zero-error project compilation gate.',
      { diagnostics: errors },
    )
  }
}

function mapCommitError(
  cause: unknown,
  conflictCode: 'baseline_conflict' | 'undo_conflict',
): AgentProposalReviewError {
  if (cause instanceof AgentProposalReviewError)
    return cause
  const message = cause instanceof Error ? cause.message : String(cause)
  if (message.includes('ADV_STUDIO_ROLLBACK_SOURCE_CHANGED') || message.includes('ADV_STUDIO_ROLLBACK_FAILED')) {
    return new AgentProposalReviewError(
      'rollback_failed',
      'The project could not be safely restored after a failed write.',
      { cause },
    )
  }
  if (message.includes('ADV_STUDIO_SOURCE_CONFLICT')) {
    return new AgentProposalReviewError(
      conflictCode,
      conflictCode === 'undo_conflict'
        ? 'The project changed after the proposal was applied.'
        : 'The project changed while the proposal was being applied.',
      { cause },
    )
  }
  return new AgentProposalReviewError(
    'write_failed',
    'The proposal could not be written to the project workspace.',
    { cause },
  )
}

/**
 * Adapts Studio's filesystem to a revision-checked workspace backed by
 * `commitStudioProjectFiles` (write queue, exact-byte CAS, flush barrier, and non-destructive rollback).
 */
export function createTransactionalStudioAgentWorkspace(
  fs: IFileSystem,
  projectId: string,
  options: {
    assertCurrent?: () => void
    identity?: Partial<AgentWorkspaceIdentity>
  } = {},
): AgentProjectWorkspace {
  async function snapshot(scope: IFileSystem = fs): Promise<AgentProjectWorkspaceSnapshot> {
    options.assertCurrent?.()
    if (scope.refresh)
      await scope.refresh()
    options.assertCurrent?.()
    const files = fileMap(await scope.collectAllFiles())
    const [revision, canonicalRevision] = await Promise.all([
      computeAgentProjectRevision(files),
      computeCanonicalProjectRevision(files),
    ])
    options.assertCurrent?.()
    return {
      projectId,
      revision,
      canonicalRevision,
      ...(options.identity ? { identity: { ...options.identity, projectId } } : { identity: { projectId } }),
      files,
    }
  }

  async function commit(
    patches: readonly ProjectSourcePatch[],
    expectedRevision: string,
  ): Promise<AgentProjectWorkspaceCommit> {
    const before = await snapshot()
    if (!matchesExpectedRevision(before, expectedRevision)) {
      throw new AgentProposalReviewError(
        'baseline_conflict',
        'The project changed after this proposal was generated.',
      )
    }
    let applied
    try {
      applied = applyProjectPatches(before.files, patches)
    }
    catch (cause) {
      throw new AgentProposalReviewError(
        'invalid_patch',
        'The proposal contains an invalid project patch.',
        { cause },
      )
    }
    await assertZeroErrorCompile(projectId, applied.files)
    const changes = applied.changedPaths.map(path => ({
      path,
      expected: before.files[path] ?? null,
      content: applied.files[path] ?? null,
    }))
    try {
      await commitStudioProjectFiles(fs, changes, {
        assertCurrent: options.assertCurrent,
        acceptsPath: isSafeProposalPath,
        async validateCurrent(scope) {
          const current = await snapshot(scope)
          if (!matchesExpectedRevision(current, expectedRevision))
            throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
        },
      })
    }
    catch (cause) {
      throw mapCommitError(cause, 'baseline_conflict')
    }
    const after = await snapshot()
    return { before, after, changedPaths: applied.changedPaths }
  }

  async function restore(
    files: Readonly<AdvProjectFileMap>,
    expectedRevision: string,
  ): Promise<AgentProjectWorkspaceCommit> {
    const before = await snapshot()
    if (!matchesExpectedRevision(before, expectedRevision)) {
      throw new AgentProposalReviewError(
        'undo_conflict',
        'The project changed after the proposal was applied.',
      )
    }
    const nextFiles = { ...before.files }
    const changedPaths: string[] = []
    for (const [path, content] of Object.entries(files)) {
      if (!(path in before.files) || before.files[path] === content)
        continue
      nextFiles[path] = content
      changedPaths.push(path)
    }
    changedPaths.sort((left, right) => left.localeCompare(right, 'en'))
    await assertZeroErrorCompile(projectId, nextFiles)
    const changes = changedPaths.map(path => ({
      path,
      expected: before.files[path] ?? null,
      content: nextFiles[path] ?? null,
    }))
    try {
      await commitStudioProjectFiles(fs, changes, {
        assertCurrent: options.assertCurrent,
        acceptsPath: isSafeProposalPath,
        async validateCurrent(scope) {
          const current = await snapshot(scope)
          if (!matchesExpectedRevision(current, expectedRevision))
            throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
        },
      })
    }
    catch (cause) {
      throw mapCommitError(cause, 'undo_conflict')
    }
    const after = await snapshot()
    return { before, after, changedPaths }
  }

  return { commit, restore, snapshot }
}
