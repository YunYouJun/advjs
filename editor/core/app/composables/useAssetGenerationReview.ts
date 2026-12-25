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

  async function acceptCandidate(candidateId: string) {
    return await runWrites((files, entry) => [planTaskAcceptanceWrite(files, entry.path, entry.task, candidateId)])
  }

  async function rejectCandidate(candidateId: string, reason = 'Rejected in Editor review') {
    return await runWrites((files, entry) => [planTaskRejectionWrite(files, entry.path, entry.task, candidateId, reason)])
  }

  async function cancelTask(reason = 'Cancelled in Editor review') {
    return await runWrites((files, entry) => [planTaskCancellationWrite(files, entry.path, entry.task, reason)])
  }

  async function registerAccepted(options: { replaceExisting?: boolean } = {}) {
    const files = projectStore.project?.files
    const entry = selectedEntry.value
    const workspace = projectStore.workspace
    if (!files || !entry || entry.validationErrors.length)
      return false
    const accepted = entry.task.candidates.find(candidate => candidate.status === 'accepted')
    if (!accepted) {
      error.value = `Task "${entry.task.id}" has no accepted candidate to register`
      return false
    }
    if (!workspace?.readAsset || !workspace?.importAsset) {
      error.value = 'Current workspace does not support publishing candidate asset bytes.'
      return false
    }
    const existing = findExistingManifestAsset(files, manifestRootPath(), entry.task.assetId)
    if (existing && !options.replaceExisting) {
      error.value = `Asset "${entry.task.assetId}" already exists (${existing.path}). Confirm replacement explicitly to overwrite it.`
      return false
    }

    busy.value = true
    error.value = ''
    try {
      const blob = await workspace.readAsset(accepted.path)
      const buffer = await blob.arrayBuffer()
      const digest = await sha256Hex(buffer)
      if (digest !== accepted.sha256 || buffer.byteLength !== accepted.bytes) {
        throw new Error(`Candidate changed after ingestion: ${accepted.path}`)
      }
      const extension = extensionForAsset(accepted.mimeType || blob.type, accepted.path)
      const assetRelativePath = computePublishedAssetRelativePath(entry.task, digest, extension)
      const rootDir = contentRootDir()
      const assetProjectPath = `${rootDir}/assets/${assetRelativePath}`

      const sourceMap = projectStore.project?.compilation.sourceMap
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
        rootPath: manifestRootPath(),
        catalogId: projectStore.project?.compilation.project.assets?.id ?? projectStore.project?.compilation.project.id ?? 'project',
        taskPath: entry.path,
        task: entry.task,
        assetRelativePath,
        assetProjectPath,
        scenePath,
        characterPath,
        replaceExisting: options.replaceExisting ?? false,
      })

      await workspace.importAsset(assetProjectPath, new Blob([buffer], { type: accepted.mimeType || blob.type || 'image/png' }))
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
