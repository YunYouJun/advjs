import type { AgentCapabilityId, AgentCapabilityInputMap, AuthoringMode, AuthoringModeStatus } from '@advjs/agent'
import type { AdvProjectFileMap } from '@advjs/types'
import {
  computeAgentProjectRevision,
  listAvailableAuthoringModes,
  resolveAuthoringModeCapability,
  selectManagedAgentProjectFiles,
} from '@advjs/agent'
import { storeToRefs } from 'pinia'
import { ref, toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../stores/useAuthStore'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'
import { useStudioStore } from '../stores/useStudioStore'
import { useProjectContent } from './useProjectContent'

export type ManagedAuthoringStartErrorCode
  = | 'service_unavailable'
    | 'generation_disabled'
    | 'reconcile_required'
    | 'task_active'
    | 'mode_unregistered'
    | 'capability_not_allowed'
    | 'project_unavailable'
    | 'saved_source_required'
    | 'invalid_input'
    | 'start_failed'

export class ManagedAuthoringStartError extends Error {
  constructor(readonly code: ManagedAuthoringStartErrorCode, options: { cause?: unknown } = {}) {
    super(code, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'ManagedAuthoringStartError'
  }
}

function entriesToFileMap(entries: readonly { content: string, path: string }[]): AdvProjectFileMap {
  return Object.fromEntries(
    entries
      .map(entry => [entry.path, entry.content] as const)
      .sort(([left], [right]) => left.localeCompare(right, 'en')),
  )
}

function clientRequestId(): string {
  return globalThis.crypto.randomUUID()
}

/**
 * Starts one of Studio's server-managed authoring capabilities (or a controlled
 * `AuthoringMode` mapped onto them) against the saved project baseline.
 * Unregistered modes always fail closed with no direct client model fallback.
 */
export function useManagedAuthoring() {
  const authStore = useAuthStore()
  const managedStore = useManagedAgentStore()
  const studioStore = useStudioStore()
  const projectContent = useProjectContent()
  const { locale } = useI18n()
  const {
    isConfigured,
    isGenerationEnabled,
    serverCapabilities,
    canStartTask,
    hasActiveTask,
    requiresReconcile,
    activeMode,
  } = storeToRefs(managedStore)
  const isSubmitting = ref(false)
  const errorCode = ref<ManagedAuthoringStartErrorCode>()

  function clearError(): void {
    errorCode.value = undefined
  }

  function resolveEffectiveCapabilities(requested?: readonly string[]): readonly string[] | undefined {
    const configured = serverCapabilities.value
    if (configured !== undefined && requested !== undefined)
      return configured.filter(capability => requested.includes(capability))
    return configured ?? requested
  }

  function listModes(capabilities?: readonly string[]): AuthoringModeStatus[] {
    return listAvailableAuthoringModes(resolveEffectiveCapabilities(capabilities))
  }

  async function start<K extends AgentCapabilityId>(
    capability: K,
    input: AgentCapabilityInputMap[K],
    options: { serverCapabilities?: readonly string[] } = {},
  ): Promise<string> {
    clearError()
    if (!isConfigured.value)
      throw setError('service_unavailable')
    if (!isGenerationEnabled.value)
      throw setError('generation_disabled')
    if (requiresReconcile.value)
      throw setError('reconcile_required')
    if (hasActiveTask.value || !canStartTask.value)
      throw setError('task_active')

    // Caller-supplied allowlists may narrow but never override the store's configured allowlist (#12).
    const allowedCapabilities = resolveEffectiveCapabilities(options.serverCapabilities)
    if (allowedCapabilities !== undefined && !allowedCapabilities.includes(capability))
      throw setError('mode_unregistered', new Error(`Capability "${capability}" is not enabled on Managed v2.`))

    const project = studioStore.currentProject
    if (!project || project.source === 'cos')
      throw setError('project_unavailable')

    const initiatedProjectRef = toRaw(project)
    const initiatedProjectId = project.projectId
    const initiatedDirHandle = project.dirHandle ? toRaw(project.dirHandle) : undefined
    const initiatedFs = projectContent.getFs()
    const initiatedAccountId = authStore.userId
    const initiatedConnectionGeneration = managedStore.getConnectionGeneration()
    const assertSameContext = (expectedFs = initiatedFs) => {
      if (
        authStore.userId !== initiatedAccountId
        || managedStore.getConnectionGeneration() !== initiatedConnectionGeneration
      ) {
        throw new ManagedAuthoringStartError('service_unavailable')
      }
      if (!isGenerationEnabled.value)
        throw new ManagedAuthoringStartError('generation_disabled')
      const liveCapabilities = resolveEffectiveCapabilities(options.serverCapabilities)
      if (liveCapabilities !== undefined && !liveCapabilities.includes(capability))
        throw new ManagedAuthoringStartError('mode_unregistered', { cause: new Error(`Capability "${capability}" is not enabled on Managed v2.`) })
      const currentProject = studioStore.currentProject
      if (
        !currentProject
        || currentProject.source === 'cos'
        || toRaw(currentProject) !== initiatedProjectRef
        || currentProject.projectId !== initiatedProjectId
        || (currentProject.dirHandle ? toRaw(currentProject.dirHandle) : undefined) !== initiatedDirHandle
      ) {
        throw new ManagedAuthoringStartError('project_unavailable')
      }
      if (expectedFs !== null && projectContent.getFs() !== expectedFs)
        throw new ManagedAuthoringStartError('project_unavailable')
    }

    isSubmitting.value = true
    try {
      await projectContent.whenReady()
      assertSameContext(initiatedFs)
      const fs = projectContent.getFs()
      if (!fs)
        throw new ManagedAuthoringStartError('project_unavailable')
      const allFiles = entriesToFileMap(await fs.collectAllFiles())
      assertSameContext(fs)
      let files: AdvProjectFileMap
      try {
        files = selectManagedAgentProjectFiles(capability, input, allFiles)
      }
      catch (cause) {
        throw new ManagedAuthoringStartError('saved_source_required', { cause })
      }
      const revision = await computeAgentProjectRevision(allFiles)
      assertSameContext(fs)
      return await managedStore.startTask({
        capability,
        clientRequestId: clientRequestId(),
        input,
        locale: locale.value,
        project: {
          id: initiatedProjectId,
          revision,
          files,
        },
      })
    }
    catch (cause) {
      if (cause instanceof ManagedAuthoringStartError) {
        errorCode.value = cause.code
        throw cause
      }
      throw setError('start_failed', cause)
    }
    finally {
      isSubmitting.value = false
    }
  }

  async function startForMode<K extends AgentCapabilityId>(
    mode: AuthoringMode,
    input: AgentCapabilityInputMap[K],
    options: { capability?: K, serverCapabilities?: readonly string[] } = {},
  ): Promise<string> {
    clearError()
    const effectiveCapabilities = resolveEffectiveCapabilities(options.serverCapabilities)
    const resolution = resolveAuthoringModeCapability(mode, {
      ...options,
      ...(effectiveCapabilities === undefined ? {} : { serverCapabilities: effectiveCapabilities }),
    })
    if (!resolution.ok) {
      throw setError(
        resolution.reason === 'capability_not_allowed' ? 'capability_not_allowed' : 'mode_unregistered',
        new Error(resolution.message),
      )
    }
    return await start(
      resolution.capability,
      input as AgentCapabilityInputMap[typeof resolution.capability],
      effectiveCapabilities === undefined ? {} : { serverCapabilities: effectiveCapabilities },
    )
  }

  function setError(code: ManagedAuthoringStartErrorCode, cause?: unknown): ManagedAuthoringStartError {
    errorCode.value = code
    return new ManagedAuthoringStartError(code, { cause })
  }

  return {
    isConfigured,
    isGenerationEnabled,
    canStartTask,
    hasActiveTask,
    requiresReconcile,
    activeMode,
    isSubmitting,
    errorCode,
    clearError,
    listModes,
    start,
    startForMode,
  }
}
