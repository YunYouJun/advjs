import type { ProjectFlowViewNode } from '../utils/project-flow-view'
import { buildStoryNodeContext } from '@advjs/core'
import { Toast } from '@advjs/gui'
import { computed } from 'vue'
import { useFlowStore } from '../stores/flow'
import { useProjectStore } from '../stores/useProjectStore'
import { useEditorLocale } from './useEditorLocale'

/** Copy the saved source window and the exact choice identity from either story view. */
export function useStoryNodeContext() {
  const project = useProjectStore()
  const flowStore = useFlowStore()
  const { locale } = useEditorLocale()
  const zh = computed(() => locale.value === 'zh-CN')

  async function copyNodeContext(node: ProjectFlowViewNode) {
    const model = project.project
    if (!model || flowStore.loading)
      return
    try {
      const context = await buildStoryNodeContext({
        files: model.files,
        compilation: model.compilation,
        chapterId: node.chapterId,
        nodeId: node.kind === 'chapter' ? undefined : node.address?.nodeId,
        choiceId: node.choiceId,
        sourcePath: node.kind === 'chapter' ? undefined : node.source?.path,
        sourceLine: node.kind === 'chapter' ? undefined : node.source?.line,
      })
      if (project.project !== model || flowStore.loading)
        return
      if (!navigator.clipboard?.writeText)
        throw new Error(zh.value ? '当前环境不支持剪贴板写入。' : 'Clipboard write is unavailable.')
      await navigator.clipboard.writeText(context.markdown)
      const location = context.sourceWindow
        ? `${context.sourceWindow.path}:${context.sourceWindow.startLine}-${context.sourceWindow.endLine}`
        : context.anchor.chapterId
      Toast({
        title: zh.value ? '已复制 AI 上下文' : 'AI context copied',
        description: `${location} · ${context.projectRevision.slice(0, 19)}`,
        type: 'success',
      })
    }
    catch (cause) {
      Toast({
        title: zh.value ? '无法复制 AI 上下文' : 'Could not copy AI context',
        description: cause instanceof Error ? cause.message : String(cause),
        type: 'error',
      })
    }
  }

  return { copyNodeContext }
}
