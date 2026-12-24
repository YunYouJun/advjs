import type { ProjectSourcePatch } from '@advjs/core'
import type { AdvProjectDiagnostic, AdvProjectFileMap } from '@advjs/types'
import type { AgentProposalCandidate } from './candidate'
import type { AgentProjectFileSystem } from './file-system'
import type { AgentWorkspaceIdentity } from './fingerprints'
import { applyProjectPatches, compileProject } from '@advjs/core'

export type AgentProposalReviewErrorCode
  = | 'baseline_conflict'
    | 'invalid_patch'
    | 'compile_failed'
    | 'write_failed'
    | 'rollback_failed'
    | 'undo_conflict'

export class AgentProposalReviewError extends Error {
  readonly code: AgentProposalReviewErrorCode
  readonly diagnostics: readonly AdvProjectDiagnostic[]

  constructor(
    code: AgentProposalReviewErrorCode,
    message: string,
    options: { cause?: unknown, diagnostics?: readonly AdvProjectDiagnostic[] } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'AgentProposalReviewError'
    this.code = code
    this.diagnostics = options.diagnostics ?? []
  }
}

export interface AgentProjectWorkspaceSnapshot {
  projectId: string
  revision: string
  canonicalRevision?: string
  identity?: Partial<AgentWorkspaceIdentity>
  files: Readonly<AdvProjectFileMap>
}

export interface AgentProjectWorkspaceCommit {
  before: AgentProjectWorkspaceSnapshot
  after: AgentProjectWorkspaceSnapshot
  changedPaths: readonly string[]
}

export interface AgentProjectWorkspace {
  commit: (patches: readonly ProjectSourcePatch[], expectedRevision: string) => Promise<AgentProjectWorkspaceCommit>
  restore: (files: Readonly<AdvProjectFileMap>, expectedRevision: string) => Promise<AgentProjectWorkspaceCommit>
  snapshot: () => Promise<AgentProjectWorkspaceSnapshot>
}

export interface AgentProposalFileReview {
  path: string
  before: string
  after: string
  operations: readonly string[]
}

export interface AgentProposalReview {
  candidate: AgentProposalCandidate
  baseline: AgentProjectWorkspaceSnapshot
  files: readonly AgentProposalFileReview[]
  validationDiagnostics: readonly AdvProjectDiagnostic[]
}

export interface AppliedAgentProposal {
  taskId: string
  projectId: string
  beforeRevision: string
  afterRevision: string
  changedPaths: readonly string[]
  undoFiles: Readonly<AdvProjectFileMap>
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object')
    return value
  if (!Object.isFrozen(value))
    Object.freeze(value)
  if (Array.isArray(value)) {
    for (const item of value)
      deepFreeze(item)
  }
  else {
    for (const key of Object.keys(value as Record<string, unknown>))
      deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

async function validateNoBlockingDiagnostics(
  projectId: string,
  after: Readonly<AdvProjectFileMap>,
): Promise<readonly AdvProjectDiagnostic[]> {
  const proposed = await compileProject({ id: projectId, files: after })
  const errors = proposed.diagnostics.filter(item => item.severity === 'error')
  if (errors.length > 0) {
    throw new AgentProposalReviewError(
      'compile_failed',
      'The proposal fails the zero-error project compilation gate.',
      { diagnostics: errors },
    )
  }
  return proposed.diagnostics
}

export async function computeAgentProjectRevision(files: Readonly<AdvProjectFileMap>): Promise<string> {
  const entries = Object.entries(files).sort(([left], [right]) => left.localeCompare(right, 'en'))
  const canonical = JSON.stringify(entries)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  const hex = Array.from(
    new Uint8Array(digest),
    byte => byte.toString(16).padStart(2, '0'),
  ).join('')
  return `sha256:${hex}`
}

function fileMap(entries: readonly { content: string, path: string }[]): AdvProjectFileMap {
  return Object.fromEntries(
    entries
      .map(entry => [entry.path, entry.content] as const)
      .sort(([left], [right]) => left.localeCompare(right, 'en')),
  )
}

async function rollback(
  fs: AgentProjectFileSystem,
  paths: readonly string[],
  beforeFiles: Readonly<AdvProjectFileMap>,
  writtenFiles: Readonly<AdvProjectFileMap>,
): Promise<void> {
  for (const path of [...paths].reverse()) {
    const current = await fs.readFile(path)
    if (current !== writtenFiles[path])
      throw new Error(`Rollback blocked because file changed externally: ${path}`)
    await fs.writeFile(path, beforeFiles[path])
  }
}

/** Adapts Studio's active filesystem to a revision-checked project workspace. */
export function createStudioAgentProjectWorkspace(
  fs: AgentProjectFileSystem,
  projectId: string,
): AgentProjectWorkspace {
  async function snapshot(): Promise<AgentProjectWorkspaceSnapshot> {
    const files = fileMap(await fs.collectAllFiles())
    return {
      projectId,
      revision: await computeAgentProjectRevision(files),
      files,
    }
  }

  async function writeChangedFiles(
    before: AgentProjectWorkspaceSnapshot,
    nextFiles: Readonly<AdvProjectFileMap>,
    changedPaths: readonly string[],
    conflictCode: 'baseline_conflict' | 'undo_conflict',
  ): Promise<AgentProjectWorkspaceCommit> {
    const written: string[] = []
    try {
      for (const path of changedPaths) {
        const current = await fs.readFile(path)
        if (current !== before.files[path]) {
          throw new AgentProposalReviewError(
            conflictCode,
            'The project changed while the proposal was being applied.',
          )
        }
        await fs.writeFile(path, nextFiles[path])
        written.push(path)
      }
    }
    catch (cause) {
      try {
        await rollback(fs, written, before.files, nextFiles)
      }
      catch (rollbackCause) {
        throw new AgentProposalReviewError(
          'rollback_failed',
          'The project could not be restored after a failed write.',
          { cause: rollbackCause },
        )
      }
      if (cause instanceof AgentProposalReviewError)
        throw cause
      throw new AgentProposalReviewError(
        'write_failed',
        'The proposal could not be written. The original files were restored.',
        { cause },
      )
    }
    const after = await snapshot()
    return { before, after, changedPaths }
  }

  async function commit(
    patches: readonly ProjectSourcePatch[],
    expectedRevision: string,
  ): Promise<AgentProjectWorkspaceCommit> {
    const before = await snapshot()
    if (before.revision !== expectedRevision) {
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
    await validateNoBlockingDiagnostics(projectId, applied.files)
    return writeChangedFiles(before, applied.files, applied.changedPaths, 'baseline_conflict')
  }

  async function restore(
    files: Readonly<AdvProjectFileMap>,
    expectedRevision: string,
  ): Promise<AgentProjectWorkspaceCommit> {
    const before = await snapshot()
    if (before.revision !== expectedRevision) {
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
    await validateNoBlockingDiagnostics(projectId, nextFiles)
    return writeChangedFiles(before, nextFiles, changedPaths, 'undo_conflict')
  }

  return { commit, restore, snapshot }
}

export class AgentProposalReviewService {
  readonly #workspace: AgentProjectWorkspace

  constructor(workspace: AgentProjectWorkspace) {
    this.#workspace = workspace
  }

  async review(candidate: AgentProposalCandidate): Promise<AgentProposalReview> {
    const frozenCandidate = deepFreeze(cloneJson(candidate))
    const baseline = deepFreeze(cloneJson(await this.#workspace.snapshot()))
    if (frozenCandidate.projectId && frozenCandidate.projectId !== baseline.projectId) {
      throw new AgentProposalReviewError(
        'baseline_conflict',
        'This proposal belongs to another project.',
      )
    }
    if (frozenCandidate.identity && baseline.identity) {
      for (const field of ['accountId', 'applicationId', 'workspaceId', 'projectId'] as const) {
        const expected = frozenCandidate.identity[field]
        const actual = baseline.identity[field]
        if (expected !== undefined && actual !== undefined && expected !== actual) {
          throw new AgentProposalReviewError(
            'baseline_conflict',
            `This proposal belongs to another ${field}.`,
          )
        }
      }
    }
    const expectedRevision = frozenCandidate.proposal.projectRevision
    const matchesLegacy = expectedRevision === baseline.revision
    const matchesCanonical = baseline.canonicalRevision !== undefined && expectedRevision === baseline.canonicalRevision
    if (!matchesLegacy && !matchesCanonical) {
      throw new AgentProposalReviewError(
        'baseline_conflict',
        'The project changed after this proposal was generated.',
      )
    }
    let applied
    try {
      applied = applyProjectPatches(baseline.files, frozenCandidate.proposal.patches)
    }
    catch (cause) {
      throw new AgentProposalReviewError(
        'invalid_patch',
        'The proposal contains an invalid project patch.',
        { cause },
      )
    }
    const diagnostics = await validateNoBlockingDiagnostics(
      baseline.projectId,
      applied.files,
    )
    return deepFreeze({
      candidate: frozenCandidate,
      baseline,
      files: applied.changedPaths.map(path => ({
        path,
        before: baseline.files[path],
        after: applied.files[path],
        operations: frozenCandidate.proposal.patches
          .filter(patch => patch.path === path)
          .map(patch => patch.kind === 'raw-text' ? patch.kind : `${patch.kind}:${patch.key}`),
      })),
      validationDiagnostics: cloneJson(diagnostics),
    })
  }

  async apply(review: AgentProposalReview): Promise<AppliedAgentProposal> {
    const candidateRevision = review.candidate.proposal.projectRevision
    const expectedRevision = review.baseline.canonicalRevision === candidateRevision
      ? review.baseline.canonicalRevision
      : review.baseline.revision
    const committed = await this.#workspace.commit(
      review.candidate.proposal.patches,
      expectedRevision,
    )
    return {
      taskId: review.candidate.taskId,
      projectId: committed.before.projectId,
      beforeRevision: committed.before.revision,
      afterRevision: committed.after.revision,
      changedPaths: committed.changedPaths,
      undoFiles: Object.fromEntries(
        committed.changedPaths.map(path => [path, committed.before.files[path]]),
      ),
    }
  }

  async undo(applied: AppliedAgentProposal): Promise<AgentProjectWorkspaceSnapshot> {
    const current = await this.#workspace.snapshot()
    if (applied.projectId && current.projectId !== applied.projectId) {
      throw new AgentProposalReviewError(
        'undo_conflict',
        'This applied proposal belongs to another project.',
      )
    }
    const restored = await this.#workspace.restore(applied.undoFiles, applied.afterRevision)
    return restored.after
  }
}
