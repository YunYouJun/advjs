import type { AdvAssetGenerationTask } from '@advjs/assets'
import type { AdvAssetEntry } from '@advjs/types'
import {
  acceptAdvAssetGenerationCandidate,
  cancelAdvAssetGenerationTask,
  createAdvAssetGenerationReceipt,
  planAdvAssetManifestUpsert,
  registerAdvAssetGenerationTask,
  rejectAdvAssetGenerationCandidate,
  validateAdvAssetGenerationTask,
} from '@advjs/assets'
import { applyProjectPatches } from '@advjs/core'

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
const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

function isTaskLike(value: unknown): value is AdvAssetGenerationTask {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return false
  const record = value as Record<string, unknown>
  return record.schemaVersion === 1
    && typeof record.id === 'string'
    && typeof record.assetId === 'string'
    && Array.isArray(record.candidates)
}

function joinProjectPath(...parts: string[]): string {
  return parts
    .map(part => part.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')
}

function dirnamePath(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

export function extensionForAsset(mimeType: string | undefined, fallbackPath?: string): string {
  const normalizedMime = mimeType?.trim().toLowerCase()
  if (normalizedMime && MIME_EXTENSIONS[normalizedMime])
    return MIME_EXTENSIONS[normalizedMime]
  const match = fallbackPath?.match(/\.([a-z0-9]+)$/iu)
  return match ? match[1].toLowerCase() : 'png'
}

export function computePublishedAssetRelativePath(
  task: AdvAssetGenerationTask,
  digest: string,
  extension: string,
): string {
  const shortHash = digest.slice(0, 12)
  if (task.kind === 'background') {
    const sceneId = task.sceneId || task.assetId.replace(/^background\//u, '')
    return `backgrounds/${sceneId}.${shortHash}.${extension}`
  }
  if (task.kind === 'cg') {
    const cgId = task.cgId || task.assetId.replace(/^cg\//u, '')
    return `cg/${cgId}.${shortHash}.${extension}`
  }
  const characterId = task.characterId || task.assetId.replace(/^character\//u, '')
  const expression = task.expression ?? 'default'
  return `characters/${characterId}/${expression}.${shortHash}.${extension}`
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array
    ? bytes
    : new Uint8Array(bytes)
  const copy = new Uint8Array(view.byteLength)
  copy.set(view)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Finds an existing manifest entry for `assetId` inside a schema v2 root or included fragment.
 */
export function findExistingManifestAsset(
  files: Readonly<Record<string, string>>,
  rootPath: string,
  assetId: string,
): AdvAssetEntry | undefined {
  const rootContent = files[rootPath]
  if (!rootContent)
    return undefined
  try {
    const root = JSON.parse(rootContent) as Record<string, unknown>
    if (root.schemaVersion !== 2)
      return undefined
    if (Array.isArray(root.assets)) {
      return (root.assets as AdvAssetEntry[]).find(item => item?.id === assetId)
    }
    if (Array.isArray(root.includes)) {
      const baseDir = dirnamePath(rootPath)
      for (const include of root.includes) {
        if (typeof include !== 'string')
          continue
        const fragmentContent = files[joinProjectPath(baseDir, include)]
        if (!fragmentContent)
          continue
        const fragment = JSON.parse(fragmentContent) as Record<string, unknown>
        if (Array.isArray(fragment.assets)) {
          const found = (fragment.assets as AdvAssetEntry[]).find(item => item?.id === assetId)
          if (found)
            return found
        }
      }
    }
  }
  catch {
    return undefined
  }
  return undefined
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
  return 'character'
}

/**
 * Plans the atomic manifest + scene frontmatter + task + receipt writes to register an accepted candidate.
 * The caller must verify and publish the candidate bytes to `assetProjectPath` before committing these writes.
 */
export function planTaskRegistrationWrites(input: {
  files: Record<string, string>
  rootPath: string
  catalogId: string
  taskPath: string
  task: AdvAssetGenerationTask
  assetRelativePath: string
  assetProjectPath: string
  receiptPath?: string
  scenePath?: string
  characterPath?: string
  replaceExisting?: boolean
  now?: string
}): PlannedFileWrite[] {
  const { files, rootPath, catalogId, taskPath, task, assetRelativePath, assetProjectPath } = input
  const now = input.now ?? new Date().toISOString()
  const accepted = task.candidates.find(candidate => candidate.status === 'accepted')
  if (!accepted)
    throw new Error(`Task "${task.id}" has no accepted candidate to register`)
  if (!assetRelativePath || assetRelativePath.includes('.adv/generated/tasks/'))
    throw new Error(`Asset manifest path must be published under the asset profile root, not "${assetRelativePath}"`)

  const assetEntry: AdvAssetEntry = {
    id: task.assetId,
    kind: assetKindForTask(task.kind),
    type: 'image',
    path: assetRelativePath,
    sha256: accepted.sha256,
    bytes: accepted.bytes,
    mimeType: accepted.mimeType,
    width: accepted.width,
    height: accepted.height,
    ...(task.kind === 'background' && task.sceneId ? { sceneId: task.sceneId } : {}),
    ...(task.characterId ? { characterId: task.characterId } : {}),
    ...(task.expression ? { expression: task.expression } : {}),
    source: {
      type: 'generated',
      model: accepted.executor.model ?? accepted.executor.id,
      promptVersion: task.promptVersion,
      createdAt: accepted.createdAt,
    },
  }

  const manifestPlan = planAdvAssetManifestUpsert({
    files,
    rootPath,
    catalogId,
    asset: assetEntry,
    replaceExisting: input.replaceExisting ?? false,
  })

  const rootDir = dirnamePath(rootPath)
  const receiptPath = input.receiptPath ?? joinProjectPath(rootDir, 'generations', `${task.id}.json`)
  const resolvedScenePath = input.scenePath && files[input.scenePath] !== undefined ? input.scenePath : undefined
  const resolvedCharacterPath = input.characterPath && files[input.characterPath] !== undefined ? input.characterPath : undefined

  const registeredTask = registerAdvAssetGenerationTask(task, {
    assetPath: assetProjectPath,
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
  if (task.kind === 'background' && resolvedScenePath) {
    const patchedScene = applyProjectPatches(files, [{
      kind: 'frontmatter-set',
      path: resolvedScenePath,
      key: 'assetId',
      value: task.assetId,
    }]).files[resolvedScenePath]
    writes.push({
      path: resolvedScenePath,
      expected: files[resolvedScenePath] ?? null,
      content: patchedScene,
    })
  }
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
