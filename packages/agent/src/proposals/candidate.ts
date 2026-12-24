import type { AgentProposal, AgentResult, AgentUsageSummary } from '../core/contracts'
import type { AgentWorkspaceIdentity } from './fingerprints'

export interface AgentProposalCandidate {
  taskId: string
  projectId?: string
  identity?: Partial<AgentWorkspaceIdentity>
  proposal: AgentProposal
  usage: AgentUsageSummary
}

export function toAgentProposalCandidate(
  result: AgentResult,
  projectId?: string,
  identity?: Partial<AgentWorkspaceIdentity>,
): AgentProposalCandidate | undefined {
  if (!result.proposal)
    return undefined
  return {
    taskId: result.taskId,
    ...(projectId ? { projectId } : {}),
    ...(identity ? { identity } : {}),
    proposal: result.proposal,
    usage: result.usage,
  }
}
