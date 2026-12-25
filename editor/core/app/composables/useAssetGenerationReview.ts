import type { DiscoveredAssetGenerationTask, PlannedFileWrite } from '../utils/asset-generation-review'
import { compareAdvAssetGenerationCandidates } from '@advjs/assets'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useProjectStore } from '../stores/useProjectStore'
import {
  computePublishedAssetRelativePath,
  discoverAssetGenerationTasks,
  extensionForAsset,
  findExistingManifestAsset,
  planTaskAcceptanceWrite,
  planTaskCancellationWrite,
  planTaskRegistrationWrites,
  planTaskRejectionWrite,
  sha256Hex,
} from '../utils/asset-generation-review'

export {
  computePublishedAssetRelativePath,
  discoverAssetGenerationTasks,
  extensionForAsset,
  findExistingManifestAsset,
  planTaskAcceptanceWrite,
  planTaskCancellationWrite,
  planTaskRegistrationWrites,
  planTaskRejectionWrite,
  sha256Hex,
}
export type { DiscoveredAssetGenerationTask, PlannedFileWrite }

export function useAssetGenerationReview() {
  const projectStore = useProjectStore()
  const selectedTaskId = ref('')
  const busy = ref(false)
  const error = ref('')
  const previewUrls = ref<Record<string, string>>({})
  const ownedObjectUrls: string[] = []
  let previewLoadToken = 0

  const tasks = computed(() => {
    const files = projectStore.project?.files
    return files ? discoverAssetGenerationTasks(files) : []
  })

  const selectedEntry = computed(() => {
    if (!tasks.value.length)
      return undefined
    return tasks.value.find(item => item.task.id === selectedTaskId.value) ?? tasks.value[0]
  })

  const comparison = computed(() => {
    const entry = selectedEntry.value
    if (!entry || entry.validationErrors.length)
      return null
    try {
      return compareAdvAssetGenerationCandidates(entry.task)
    }
    catch {
      return null
    }
  })

  function contentRootDir(): string {
    try {
      const config = JSON.parse(projectStore.project?.files['adv.config.json'] ?? '{}')
      return String(config.root ?? './adv').replace(/^\.\//u, '').replace(/\/+$/u, '') || 'adv'
    }
    catch {
      return 'adv'
    }
  }

  function manifestRootPath(): string {
    return `${contentRootDir()}/assets.json`
  }

  const existingManifestAsset = computed(() => {
    const files = projectStore.project?.files
    const entry = selectedEntry.value
    if (!files || !entry || entry.validationErrors.length)
      return undefined
    return findExistingManifestAsset(files, manifestRootPath(), entry.task.assetId)
  })

  function revokeUrl(url: string | undefined) {
    if (url && url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function')
      URL.revokeObjectURL(url)
  }

  function releasePreviewUrls() {
    while (ownedObjectUrls.length)
      revokeUrl(ownedObjectUrls.pop())
  }

  watch(selectedEntry, async (entry) => {
    const token = ++previewLoadToken
    releasePreviewUrls()
    previewUrls.value = {}
    if (!entry || entry.validationErrors.length || typeof projectStore.projectAssetUrl !== 'function')
      return

    const next: Record<string, string> = {}
    const loadedUrls: string[] = []
    await Promise.all(entry.task.candidates.map(async (candidate) => {
      try {
        const url = await projectStore.projectAssetUrl(candidate.path)
        if (url) {
          if (url.startsWith('blob:'))
            loadedUrls.push(url)
          next[candidate.id] = url
        }
      }
      catch {
        // Leave missing thumbnail empty so card still shows metadata and actions.
      }
    }))

    if (token !== previewLoadToken) {
      for (const url of loadedUrls)
        revokeUrl(url)
      return
    }
    ownedObjectUrls.push(...loadedUrls)
    previewUrls.value = next
  }, { immediate: true })

  onScopeDispose(() => {
    previewLoadToken++
    releasePreviewUrls()
  })

  async function runWrites(factory: (files: Record<string, string>, entry: DiscoveredAssetGenerationTask) => PlannedFileWrite[]) {
    const files = projectStore.project?.files
    const entry = selectedEntry.value
    if (!files || !entry || entry.validationErrors.length)
      return false
    busy.value = true
    error.value = ''
    try {
      const writes = factory(files, entry)
      await projectStore.writeProjectFiles(writes)
      return true
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
    finally {
      busy.value = false
    }
  }

  function localAssetRootDir(files: Readonly<Record<string, string>>, manifestPath: string): string {
    try {
      const parsed = JSON.parse(files[manifestPath] ?? '{}') as Record<string, unknown>
      const profiles = parsed.profiles as Record<string, Record<string, unknown>> | undefined
      const localRoot = profiles?.local?.provider === 'project' ? profiles.local.root : undefined
      if (typeof localRoot === 'string' && localRoot.trim())
        return localRoot.replace(/^\.\//u, '').replace(/\/+$/u, '')
    }
    catch {
      // Fall back to default content root assets directory.
    }
    return `${contentRootDir()}/assets`
  }

  async function verifyCandidateBlob(workspace: NonNullable<typeof projectStore.workspace>, candidate: { path: string, sha256: string, bytes: number }) {
    if (!workspace.readAsset)
      return undefined
    const blob = await workspace.readAsset(candidate.path)
    const buffer = await blob.arrayBuffer()
    const digest = await sha256Hex(buffer)
    if (digest !== candidate.sha256 || buffer.byteLength !== candidate.bytes)
      throw new Error(`Candidate changed after ingestion: ${candidate.path}`)
    return { blob, buffer, digest }
  }

  async function acceptCandidate(candidateId: string) {
    const files = projectStore.project?.files
    const entry = selectedEntry.value
    const workspace = projectStore.workspace
    if (!files || !entry || entry.validationErrors.length)
      return false
    const candidate = entry.task.candidates.find(item => item.id === candidateId)
    if (!candidate) {
      error.value = `Candidate not found: ${candidateId}`
      return false
    }
    busy.value = true
    error.value = ''
    try {
      if (workspace?.readAsset)
        await verifyCandidateBlob(workspace, candidate)
      const write = planTaskAcceptanceWrite(files, entry.path, entry.task, candidateId)
      await projectStore.writeProjectFiles([write], workspace)
      return true
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
    finally {
      busy.value = false
    }
  }

  async function rejectCandidate(candidateId: string, reason = 'Rejected in Editor review') {
    return await runWrites((files, entry) => [planTaskRejectionWrite(files, entry.path, entry.task, candidateId, reason)])
  }

  async function cancelTask(reason = 'Cancelled in Editor review') {
    return await runWrites((files, entry) => [planTaskCancellationWrite(files, entry.path, entry.task, reason)])
  }

  async function registerAccepted(options: { replaceExisting?: boolean } = {}) {
    const projectSnapshot = projectStore.project
    const files = projectSnapshot?.files
    const sourceMap = projectSnapshot?.compilation.sourceMap
    const projectId = projectSnapshot?.compilation.project.id
    const catalogId = projectSnapshot?.compilation.project.assets?.id ?? projectId ?? 'project'
    const entry = selectedEntry.value
    const workspace = projectStore.workspace
    if (!files || !entry || entry.validationErrors.length)
      return false
    if (projectId && entry.task.projectId !== projectId) {
      error.value = `Task belongs to project "${entry.task.projectId}", not "${projectId}".`
      return false
    }
    const accepted = entry.task.candidates.find(candidate => candidate.status === 'accepted')
    if (!accepted) {
      error.value = `Task "${entry.task.id}" has no accepted candidate to register`
      return false
    }
    if (!workspace?.readAsset || !workspace?.importAsset) {
      error.value = 'Current workspace does not support publishing candidate asset bytes.'
      return false
    }
    const manifestPath = manifestRootPath()
    const existing = findExistingManifestAsset(files, manifestPath, entry.task.assetId)
    if (existing && !options.replaceExisting) {
      error.value = `Asset "${entry.task.assetId}" already exists (${existing.path}). Confirm replacement explicitly to overwrite it.`
      return false
    }

    busy.value = true
    error.value = ''
    let importedAssetPath: string | undefined
    let importedBlob: Blob | undefined
    let metadataCommitted = false
    try {
      const verified = await verifyCandidateBlob(workspace, accepted)
      if (!verified)
        throw new Error(`Unable to read candidate asset: ${accepted.path}`)
      const { blob, buffer, digest } = verified
      const extension = extensionForAsset(accepted.mimeType || blob.type, accepted.path)
      const assetRelativePath = computePublishedAssetRelativePath(entry.task, digest, extension)
      const assetRoot = localAssetRootDir(files, manifestPath)
      const assetProjectPath = `${assetRoot}/${assetRelativePath}`

      const scenePath = entry.task.kind === 'background' && entry.task.sceneId
        ? sourceMap?.scenes?.[entry.task.sceneId]
        : undefined
      const characterPath = (entry.task.kind === 'character' || entry.task.kind === 'expression') && entry.task.characterId
        ? sourceMap?.characters?.[entry.task.characterId]
        : undefined

      if (entry.task.kind === 'background' && entry.task.sceneId && !scenePath) {
        throw new Error(`Scene source not found in project compilation: ${entry.task.sceneId}`)
      }

      const writes = planTaskRegistrationWrites({
        files,
        rootPath: manifestPath,
        catalogId,
        taskPath: entry.path,
        task: entry.task,
        assetRelativePath,
        assetProjectPath,
        scenePath,
        characterPath,
        replaceExisting: options.replaceExisting ?? false,
      })

      const publishedBlob = new Blob([buffer], { type: accepted.mimeType || blob.type || 'image/png' })
      // Reuse already-published identical bytes on retry instead of failing import.
      let alreadyPublishedIdentical = false
      try {
        const existingBlob = await workspace.readAsset(assetProjectPath)
        const existingBuffer = await existingBlob.arrayBuffer()
        if (existingBuffer.byteLength === buffer.byteLength && await sha256Hex(existingBuffer) === digest)
          alreadyPublishedIdentical = true
      }
      catch {
        // Not yet published; proceed to import below.
      }
      if (!alreadyPublishedIdentical) {
        await workspace.importAsset(assetProjectPath, publishedBlob)
        importedAssetPath = assetProjectPath
        importedBlob = publishedBlob
      }
      await projectStore.writeProjectFiles(writes, workspace)
      metadataCommitted = true
      return true
    }
    catch (cause) {
      if (!metadataCommitted && importedAssetPath && importedBlob && workspace.removeImportedAsset) {
        await workspace.removeImportedAsset(importedAssetPath, importedBlob).catch(() => {})
      }
      error.value = cause instanceof Error ? cause.message : String(cause)
      return false
    }
    finally {
      busy.value = false
    }
  }

  return {
    tasks,
    selectedTaskId,
    selectedEntry,
    comparison,
    existingManifestAsset,
    previewUrls,
    busy,
    error,
    acceptCandidate,
    rejectCandidate,
    cancelTask,
    registerAccepted,
  }
}
