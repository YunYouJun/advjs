import type { AdvAssetGenerationTask } from '@advjs/assets'
import type { AdvAssetEntry } from '@advjs/types'
import {
  acceptAdvAssetGenerationCandidate,
  advAssetGenerationTaskDirectory,
  cancelAdvAssetGenerationTask,
  createAdvAssetGenerationReceipt,
  planAdvAssetManifestUpsert,
  registerAdvAssetGenerationTask,
  rejectAdvAssetGenerationCandidate,
  validateAdvAssetGenerationTask,
} from '@advjs/assets'

export interface DiscoveredAssetGenerationTask {
  path: string
  task: AdvAssetGenerationTask
  validationErrors: string[]
}

export interface PlannedFileWrite {
  path: string
  expected: string | null
  content: string
}

const TASK_PATH_RE = /(?:^|\/)tasks\/(?:[^/]+\/task|[^/]+)\.json$/u

function isTaskLike(value: unknown): value is AdvAssetGenerationTask {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return false
  const record = value as Record<string, unknown>
  return record.schemaVersion === 1
    && typeof record.id === 'string'
    && typeof record.assetId === 'string'
    && Array.isArray(record.candidates)
}

/**
 * Discovers unified `@advjs/assets` generation tasks inside a project's file map.
 */
export function discoverAssetGenerationTasks(files: Record<string, string>): DiscoveredAssetGenerationTask[] {
  const discovered: DiscoveredAssetGenerationTask[] = []
  for (const [path, content] of Object.entries(files)) {
    if (!TASK_PATH_RE.test(path))
      continue
    let parsed: unknown
    try {
      parsed = JSON.parse(content)
    }
    catch {
      continue
    }
    if (!isTaskLike(parsed))
      continue
    const validationErrors: string[] = []
    try {
      validateAdvAssetGenerationTask(parsed)
    }
    catch (error) {
      validationErrors.push(error instanceof Error ? error.message : String(error))
    }
    discovered.push({ path, task: parsed, validationErrors })
  }
  return discovered.sort((a, b) => String(b.task.updatedAt ?? '').localeCompare(String(a.task.updatedAt ?? '')))
}

export function planTaskRejectionWrite(
  files: Record<string, string>,
  taskPath: string,
  task: AdvAssetGenerationTask,
  candidateId: string,
  reason: string,
  now = new Date().toISOString(),
): PlannedFileWrite {
  const next = rejectAdvAssetGenerationCandidate(task, candidateId, now, reason)
  return {
    path: taskPath,
    expected: files[taskPath] ?? null,
    content: `${JSON.stringify(next, null, 2)}\n`,
  }
}

export function planTaskAcceptanceWrite(
  files: Record<string, string>,
  taskPath: string,
  task: AdvAssetGenerationTask,
  candidateId: string,
  now = new Date().toISOString(),
): PlannedFileWrite {
  const next = acceptAdvAssetGenerationCandidate(task, candidateId, now)
  return {
    path: taskPath,
    expected: files[taskPath] ?? null,
    content: `${JSON.stringify(next, null, 2)}\n`,
  }
}

export function planTaskCancellationWrite(
  files: Record<string, string>,
  taskPath: string,
  task: AdvAssetGenerationTask,
  reason?: string,
  now = new Date().toISOString(),
): PlannedFileWrite {
  const next = cancelAdvAssetGenerationTask(task, now, reason)
  return {
    path: taskPath,
    expected: files[taskPath] ?? null,
    content: `${JSON.stringify(next, null, 2)}\n`,
  }
}

function assetKindForTask(kind: AdvAssetGenerationTask['kind']): AdvAssetEntry['kind'] {
  if (kind === 'background')
    return 'background'
  if (kind === 'cg')
    return 'cg'
  return 'tachie'
}

/**
 * Plans the atomic manifest + task + receipt writes to register an accepted candidate.
 */
export function planTaskRegistrationWrites(input: {
  files: Record<string, string>
  rootPath: string
  catalogId: string
  taskPath: string
  task: AdvAssetGenerationTask
  scenePath?: string
  characterPath?: string
  now?: string
}): PlannedFileWrite[] {
  const { files, rootPath, catalogId, taskPath, task } = input
  const now = input.now ?? new Date().toISOString()
  const accepted = task.candidates.find(candidate => candidate.status === 'accepted')
  if (!accepted)
    throw new Error(`Task "${task.id}" has no accepted candidate to register`)

  const assetEntry: AdvAssetEntry = {
    id: task.assetId,
    kind: assetKindForTask(task.kind),
    type: 'image',
    path: accepted.path,
    sha256: accepted.sha256,
    bytes: accepted.bytes,
    mimeType: accepted.mimeType,
    width: accepted.width,
    height: accepted.height,
    ...(task.characterId ? { characterId: task.characterId } : {}),
  }

  const manifestPlan = planAdvAssetManifestUpsert({
    files,
    rootPath,
    catalogId,
    asset: assetEntry,
    replaceExisting: true,
  })

  const receiptPath = `${advAssetGenerationTaskDirectory(task.id)}/receipt.json`
  const resolvedScenePath = input.scenePath
    ?? (task.kind === 'background' && task.sceneId ? `adv/scenes/${task.sceneId}.scene.md` : undefined)
  const resolvedCharacterPath = input.characterPath
    ?? ((task.kind === 'character' || task.kind === 'expression') && task.characterId ? `adv/characters/${task.characterId}.character.md` : undefined)

  const registeredTask = registerAdvAssetGenerationTask(task, {
    assetPath: accepted.path,
    manifestPath: rootPath,
    ...(resolvedScenePath ? { scenePath: resolvedScenePath } : {}),
    ...(resolvedCharacterPath ? { characterPath: resolvedCharacterPath } : {}),
    receiptPath,
    registeredAt: now,
  })
  const receipt = createAdvAssetGenerationReceipt(registeredTask)

  const writes: PlannedFileWrite[] = Object.entries(manifestPlan.writes).map(([path, content]) => ({
    path,
    expected: files[path] ?? null,
    content,
  }))
  writes.push({
    path: taskPath,
    expected: files[taskPath] ?? null,
    content: `${JSON.stringify(registeredTask, null, 2)}\n`,
  })
  writes.push({
    path: receiptPath,
    expected: files[receiptPath] ?? null,
    content: `${JSON.stringify(receipt, null, 2)}\n`,
  })
  return writes
}
