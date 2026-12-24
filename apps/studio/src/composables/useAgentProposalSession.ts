import type { AgentTaskState } from '@advjs/agent'
import { storeToRefs } from 'pinia'
import { onBeforeUnmount, watch } from 'vue'
import { useAgentProposalStore } from '../stores/useAgentProposalStore'
import { useManagedAgentStore } from '../stores/useManagedAgentStore'
import { useStudioStore } from '../stores/useStudioStore'
import { createTransactionalStudioAgentWorkspace } from '../utils/studioAgentProposalWorkspace'
import { useProjectContent } from './useProjectContent'

function isOfferableForProject(
  current: AgentTaskState | undefined,
  activeProjectId: string,
): current is AgentTaskState & {
  proposal: NonNullable<AgentTaskState['proposal']>
  usage: NonNullable<AgentTaskState['usage']>
} {
  if (!current?.proposal || !current.usage)
    return false
  const sourceProjectId = current.snapshot?.projectId
  if (!sourceProjectId || sourceProjectId === 'project_unavailable')
    return false
  return sourceProjectId === activeProjectId
}

/** Connects completed managed task candidates to the active Studio workspace. */
export function useAgentProposalSession(): void {
  const managedStore = useManagedAgentStore()
  const proposalStore = useAgentProposalStore()
  const studioStore = useStudioStore()
  const projectContent = useProjectContent()
  const { task } = storeToRefs(managedStore)
  let generation = 0

  async function offerIfCurrent(
    current: AgentTaskState | undefined,
    activeProjectId: string,
    expectedGeneration: number,
  ): Promise<void> {
    if (expectedGeneration !== generation || studioStore.currentProject?.projectId !== activeProjectId)
      return
    if (!isOfferableForProject(current, activeProjectId))
      return
    await proposalStore.offer({
      taskId: current.taskId,
      projectId: current.snapshot!.projectId,
      identity: { projectId: current.snapshot!.projectId, taskId: current.taskId },
      proposal: current.proposal,
      usage: current.usage,
    })
  }

  watch(
    () => studioStore.currentProject?.projectId,
    async (projectId) => {
      generation += 1
      const currentGeneration = generation
      proposalStore.disconnect()
      if (!projectId)
        return
      await projectContent.whenReady()
      if (currentGeneration !== generation)
        return
      const fs = projectContent.getFs()
      if (!fs)
        return
      proposalStore.configure(
        createTransactionalStudioAgentWorkspace(fs, projectId, {
          assertCurrent: () => {
            if (currentGeneration !== generation || studioStore.currentProject?.projectId !== projectId)
              throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
          },
          identity: { projectId },
        }),
        { onWorkspaceChanged: projectContent.reload },
      )
      await offerIfCurrent(task.value, projectId, currentGeneration)
    },
    { immediate: true },
  )

  watch(task, async (current) => {
    const projectId = studioStore.currentProject?.projectId
    if (!projectId)
      return
    await offerIfCurrent(current, projectId, generation)
  }, { deep: false })

  onBeforeUnmount(() => {
    generation += 1
    proposalStore.disconnect()
  })
}
