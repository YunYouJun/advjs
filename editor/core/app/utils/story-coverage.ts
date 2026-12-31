import type { exploreStoryRoutes } from '@advjs/core/authoring'
import type { AdvProjectCompileResult } from '@advjs/types'
import type { ProjectFlowViewNode } from './project-flow-view'
import { runtimeAddressKey } from '@advjs/core/runtime'

export type CoverageReport = Pick<Awaited<ReturnType<typeof exploreStoryRoutes>>, 'nodes' | 'choices' | 'ends' | 'attempted' | 'interrupted' | 'omitted'>
export type CoverageInput = Pick<AdvProjectCompileResult['project'], 'program'> & {
  variables: AdvProjectCompileResult['project']['game'][string]
  locations: AdvProjectCompileResult['sourceMap']['nodes']
}
export type CoverageMessage = { report: CoverageReport } | { error: string }
export type CoverageMark = 'hit' | keyof CoverageReport['nodes']['reasons']

export function coverageIndex(report: CoverageReport) {
  const index = new Map<string, CoverageMark>()
  for (const group of [report.nodes, report.choices]) {
    for (const key of group.covered)
      index.set(key, 'hit')
    for (const [reason, keys] of Object.entries(group.reasons)) {
      for (const key of keys)
        index.set(key, reason as CoverageMark)
    }
  }
  return index
}

export function nodeCoverage(node: ProjectFlowViewNode, index?: ReadonlyMap<string, CoverageMark>) {
  if (!index || !node.address || node.overflow || (node.kind !== 'choice' && node.kind !== 'story'))
    return
  const address = runtimeAddressKey(node.address)
  return index.get(node.choiceId ? `${address}/${node.choiceId}` : address)
}

const labels: Record<CoverageMark, [string, string]> = {
  hit: ['已走过', 'Visited'],
  locked: ['本次未解锁', 'Locked in observed states'],
  unreachable: ['静态不可达', 'Statically unreachable'],
  unknown: ['可达性未知', 'Unknown reachability'],
  untested: ['未走到', 'Not visited'],
}

export function coverageLabel(mark: CoverageMark, zh: boolean) {
  return labels[mark][zh ? 0 : 1]
}
