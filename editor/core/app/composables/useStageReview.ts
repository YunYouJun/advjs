import type { StageLayoutDiagnostics } from '@advjs/core'
import type { RuntimeAddress } from '@advjs/types'
import type { ProjectSourcePosition } from '../stores/useMonacoStore'
import { useAdvContext } from '@advjs/client'
import { inspectAndAnalyzeStageDom } from '@advjs/core'
import { computed, ref, shallowRef } from 'vue'
import { useProjectSourceNavigation } from './useProjectSourceNavigation'

export type StageReviewViewportPreset = 'live' | 'desktop' | 'mobile'

export interface SourceNodeLocation {
  path: string
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
}

/**
 * Resolves a compiled runtime address (`chapterId#nodeId`) back to its saved source file location.
 */
export function resolveStageCursorSource(
  sourceMapNodes: Record<string, SourceNodeLocation> | undefined,
  address: RuntimeAddress | null | undefined,
): ProjectSourcePosition | null {
  if (!sourceMapNodes || !address)
    return null
  const key = `${address.chapterId}#${address.nodeId}`
  const found = sourceMapNodes[key]
  if (!found?.path)
    return null
  return {
    path: found.path,
    line: found.line,
    column: found.column,
  }
}

export function useStageReview() {
  const project = useProjectStore()
  const { $adv } = useAdvContext()
  const sourceNav = useProjectSourceNavigation()

  const viewportPreset = ref<StageReviewViewportPreset>('live')
  const diagnostics = shallowRef<StageLayoutDiagnostics | null>(null)
  const inspectedAddress = shallowRef<RuntimeAddress | null>(null)
  const inspectedAt = ref<string>('')

  const inspectedSource = computed<ProjectSourcePosition | null>(() => {
    const nodes = project.project?.compilation.sourceMap?.nodes as Record<string, SourceNodeLocation> | undefined
    return resolveStageCursorSource(nodes, inspectedAddress.value)
  })

  const errorCount = computed(() => diagnostics.value?.warnings.filter(w => w.severity === 'error').length ?? 0)
  const warningCount = computed(() => diagnostics.value?.warnings.filter(w => w.severity === 'warning').length ?? 0)

  function inspect(container: ParentNode | null): StageLayoutDiagnostics | null {
    if (!container)
      return null
    const runtimeState = $adv.store?.state ?? $adv.runtime?.state?.value
    const status = typeof runtimeState?.status === 'string' ? runtimeState.status : 'playing'
    const cursor = runtimeState?.cursor
    const result = inspectAndAnalyzeStageDom(container, status)
    diagnostics.value = result
    inspectedAddress.value = cursor ? { chapterId: cursor.chapterId, nodeId: cursor.nodeId } : null
    inspectedAt.value = new Date().toISOString()
    return result
  }

  async function locateSource(): Promise<boolean> {
    if (!inspectedSource.value)
      return false
    return await sourceNav.navigate(inspectedSource.value)
  }

  function clear() {
    diagnostics.value = null
    inspectedAddress.value = null
    inspectedAt.value = ''
  }

  return {
    viewportPreset,
    diagnostics,
    inspectedAddress,
    inspectedSource,
    errorCount,
    warningCount,
    inspectedAt,
    navigationError: sourceNav.error,
    inspect,
    locateSource,
    clear,
  }
}
