import type { DiscoveredAssetGenerationTask, PlannedFileWrite } from '../utils/asset-generation-review'
import { compareAdvAssetGenerationCandidates } from '@advjs/assets'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useProjectStore } from '../stores/useProjectStore'
import {
  discoverAssetGenerationTasks,
  planTaskAcceptanceWrite,
  planTaskCancellationWrite,
  planTaskRegistrationWrites,
  planTaskRejectionWrite,
} from '../utils/asset-generation-review'

export {
  discoverAssetGenerationTasks,
  planTaskAcceptanceWrite,
  planTaskCancellationWrite,
  planTaskRegistrationWrites,
  planTaskRejectionWrite,
}
export type { DiscoveredAssetGenerationTask, PlannedFileWrite }

export function useAssetGenerationReview() {
  const projectStore = useProjectStore()
  const selectedTaskId = ref('')
  const busy = ref(false)
  const error = ref('')
  const previewUrls = ref<Record<string, string>>({})
  const ownedObjectUrls: string[] = []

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

  function releasePreviewUrls() {
    while (ownedObjectUrls.length) {
      const url = ownedObjectUrls.pop()
      if (url && typeof URL.revokeObjectURL === 'function')
        URL.revokeObjectURL(url)
    }
  }

  watch(selectedEntry, async (entry) => {
    releasePreviewUrls()
    const next: Record<string, string> = {}
    if (entry && typeof projectStore.projectAssetUrl === 'function') {
      await Promise.all(entry.task.candidates.map(async (candidate) => {
        try {
          const url = await projectStore.projectAssetUrl(candidate.path)
          if (url) {
            next[candidate.id] = url
            if (url.startsWith('blob:'))
              ownedObjectUrls.push(url)
          }
        }
        catch {
          // Leave missing thumbnail empty so card still shows metadata and actions.
        }
      }))
    }
    previewUrls.value = next
  }, { immediate: true })

  onScopeDispose(releasePreviewUrls)

  function manifestRootPath(): string {
    try {
      const config = JSON.parse(projectStore.project?.files['adv.config.json'] ?? '{}')
      return `${String(config.root ?? './adv').replace(/^\.\//u, '')}/assets.json`
    }
    catch {
      return 'adv/assets.json'
    }
  }

  async function runWrites(factory: (files: Record<string, string>, entry: DiscoveredAssetGenerationTask) => PlannedFileWrite[]) {
    const files = projectStore.project?.files
    const entry = selectedEntry.value
    if (!files || !entry)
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

  async function registerAccepted() {
    const catalogId = projectStore.project?.compilation.project.assets?.id ?? 'project'
    return await runWrites((files, entry) => planTaskRegistrationWrites({
      files,
      rootPath: manifestRootPath(),
      catalogId,
      taskPath: entry.path,
      task: entry.task,
    }))
  }

  return {
    tasks,
    selectedTaskId,
    selectedEntry,
    comparison,
    previewUrls,
    busy,
    error,
    acceptCandidate,
    rejectCandidate,
    cancelTask,
    registerAccepted,
  }
}
