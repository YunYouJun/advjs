import type { ProjectFlowNode } from '../utils/project-flow'
import { Toast } from '@advjs/gui'
import { useEditorLayoutState } from '../extensions/layout-state'
import { useEditorLocale } from './useEditorLocale'
import { useStoryMapPreview } from './useStoryMapPreview'

type PlaytestNode = Pick<ProjectFlowNode, 'address' | 'source' | 'runtimeKind'>

/** The story tree and the map open the same isolated preview in the Game tab. */
export function useStoryNodePlaytest() {
  const preview = useStoryMapPreview()
  const layout = useEditorLayoutState()
  const { locale } = useEditorLocale()

  function reasonFor(node: PlaytestNode) {
    if (!preview.available.value)
      return preview.unavailableReason.value
    if (node.runtimeKind?.includes('/')) {
      return locale.value === 'zh-CN'
        ? '无法直接试玩插件活动，请从前一个剧情节点开始。'
        : 'Start from a preceding story node to playtest a plugin activity.'
    }
    return ''
  }

  async function playtestNode(node: PlaytestNode) {
    if (!node.address || preview.pending.value || reasonFor(node))
      return
    if (await preview.previewAt(node.address, node.source?.path ?? '')) {
      layout.select('main', 'advjs.core/game')
    }
    else if (preview.error.value) {
      Toast({
        title: locale.value === 'zh-CN' ? '无法从该节点试玩' : 'Could not playtest from node',
        description: preview.error.value,
        type: 'error',
      })
    }
  }

  return { pending: preview.pending, unavailableReason: preview.unavailableReason, reasonFor, playtestNode }
}
