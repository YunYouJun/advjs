<script setup lang="ts">
import type { MarkdownStoryProposalReview, StoryNodeDiffEntry, StoryNodeDiffStatus } from '@advjs/core'
import type { AdvProjectDiagnostic } from '@advjs/types'
import type { EditorProjectModel } from '../../../adapters/browser/project'
import type { ProjectFlowSource } from '../../../utils/project-flow'
import type { ProjectFlowViewEdge, ProjectFlowViewNode, ProjectFlowViewSelection } from '../../../utils/project-flow-view'
import type { ProjectWorkspace } from '../../../workspaces/project'
import { useAdvContext } from '@advjs/client'
import {
  buildStoryNodeContext,
  computeCanonicalProjectRevision,
  createMarkdownStoryProposalTemplate,
  reviewMarkdownStoryProposal,
} from '@advjs/core'
import { Toast } from '@advjs/gui'
import AGUIIconButton from '@advjs/gui/components/button/AGUIIconButton.vue'
import { Background } from '@vue-flow/background'
import { Controls } from '@vue-flow/controls'
import { getRectOfNodes, getTransformForBounds, Position, useNodesInitialized, useVueFlow, VueFlow } from '@vue-flow/core'
import { MiniMap } from '@vue-flow/minimap'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, shallowRef, useId, watch } from 'vue'
import { useProjectSourceNavigation } from '../../../composables/useProjectSourceNavigation'
import { useStoryMapPreview } from '../../../composables/useStoryMapPreview'
import { useEditorLayoutState } from '../../../extensions/layout-state'
import { projectFlowNodeSelection } from '../../../utils/project-flow-view'
import ProjectFlowAudioInspector from './ProjectFlowAudioInspector.vue'
import ProjectFlowDiagnostics from './ProjectFlowDiagnostics.vue'
import ProjectFlowNode from './ProjectFlowNode.vue'
import ProjectFlowProposalDrawer from './ProjectFlowProposalDrawer.vue'
import ProjectFlowQuickEdit from './ProjectFlowQuickEdit.vue'
import ProjectFlowRoutes from './ProjectFlowRoutes.vue'
import ProjectFlowToolbar from './ProjectFlowToolbar.vue'

import './styles'

const props = withDefaults(defineProps<{ visible?: boolean }>(), { visible: true })
const NativeFlowEditor = defineAsyncComponent(() => import('./NativeFlowEditor.vue'))
const { $adv } = useAdvContext()
const flowStore = useFlowStore()
const project = useProjectStore()
const fileStore = useFileStore()
const drafts = useProjectDrafts()
const layout = useEditorLayoutState()
const storyPreview = useStoryMapPreview()
const navigation = useProjectSourceNavigation()
const { locale } = useEditorLocale()
const zh = computed(() => locale.value === 'zh-CN')
const refreshError = shallowRef('')
const selectedRoutes = shallowRef<ProjectFlowViewEdge>()
const selectedAudio = shallowRef<ProjectFlowSource>()
const selectedQuickEdit = shallowRef<ProjectFlowViewNode>()
const quickEditSaving = shallowRef(false)
const proposalReview = shallowRef<MarkdownStoryProposalReview>()
const proposalWorkspace = shallowRef<ProjectWorkspace>()
const proposalModel = shallowRef<EditorProjectModel>()
const proposalError = shallowRef('')
const proposalApplying = shallowRef(false)
let proposalReviewGen = 0
let unmounted = false
// The view owns the renderer's effect scope; the Pinia store only owns graph data.
const flow = useVueFlow(useId())
const nodesInitialized = useNodesInitialized()
function graphMinZoom(width: number, height: number, bounds = getRectOfNodes(flow.getNodes.value)) {
  if (!width || !height || !bounds.width || !bounds.height)
    return 0.2
  // Large stories still need a complete overview before zooming into a chapter.
  return Math.min(0.2, width / (bounds.width * 1.25), height / (bounds.height * 1.25))
}
const controlClearance = 40
const minZoom = computed(() => graphMinZoom(flow.dimensions.value.width, Math.max(0, flow.dimensions.value.height - controlClearance)))
let generation = 0
let fitPending: { direction: 'LR' | 'TB', force: boolean } | undefined
let pendingCenterNodeId: string | undefined
let restoringViewport = true
let renderedKey = ''
// Ignore the old renderer's events while a different projection is mounting.
watch(() => ({ ...flow.viewport.value }), (viewport) => {
  if (!restoringViewport)
    flowStore.setViewport(viewport, renderedKey)
}, { flush: 'post' })
watch(() => props.visible, () => {
  generation++
  restoringViewport = true
  fitPending = undefined
  if (props.visible)
    void synchronizeView()
}, { flush: 'sync' })
watch(() => [project.workspace, project.project] as const, ([workspace, model]) => {
  if (!model?.files[selectedAudio.value?.path ?? ''])
    selectedAudio.value = undefined
  if (!model?.files[selectedQuickEdit.value?.source?.path ?? ''])
    selectedQuickEdit.value = undefined
  if (proposalReview.value && (workspace !== proposalWorkspace.value || model !== proposalModel.value)) {
    proposalReviewGen++
    proposalReview.value = undefined
    proposalWorkspace.value = undefined
    proposalModel.value = undefined
    proposalError.value = ''
  }
  else {
    proposalReviewGen++
  }
  refreshError.value = ''
  void flowStore.ensureProjectLoaded(model, workspace)
}, { immediate: true, flush: 'sync' })
watch(() => flowStore.revision, () => {
  selectedRoutes.value = undefined
  void synchronizeView()
}, { flush: 'sync' })
onBeforeUnmount(() => {
  unmounted = true
  proposalReviewGen++
  generation++
  fitPending = undefined
})

async function synchronizeView() {
  const current = ++generation
  restoringViewport = true
  fitPending = undefined
  if (!props.visible || !flowStore.visibleNodes.length)
    return
  await nextTick()
  if (!props.visible || current !== generation)
    return
  if (flowStore.requiresFit) {
    void fitAfterLayout()
    return
  }
  const key = flowStore.currentView?.key ?? ''
  await flow.setViewport({ ...flowStore.viewport })
  if (props.visible && current === generation) {
    renderedKey = key
    restoringViewport = false
    if (pendingCenterNodeId) {
      const targetId = pendingCenterNodeId
      pendingCenterNodeId = undefined
      void centerNode(targetId)
    }
  }
}

async function fitAfterLayout(direction: 'LR' | 'TB' = flowStore.direction, force = false) {
  if (!props.visible || !flowStore.visibleNodes.length)
    return
  const current = ++generation
  const key = flowStore.currentView?.key ?? ''
  restoringViewport = true
  fitPending = { direction, force }
  await nextTick()
  if (props.visible && current === generation && nodesInitialized.value && flowStore.visibleNodes.length) {
    fitPending = undefined
    flowStore.layoutGraph(direction, flow.findNode, force)
    await nextTick()
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    if (!props.visible || current !== generation)
      return
    const fitted = await fitVisibleNodes()
    if (!props.visible || current !== generation)
      return
    renderedKey = key
    if (fitted)
      flowStore.didFit()
    restoringViewport = false
    if (pendingCenterNodeId) {
      const targetId = pendingCenterNodeId
      pendingCenterNodeId = undefined
      void centerNode(targetId)
    }
  }
}
flow.onNodesInitialized(() => {
  if (fitPending)
    void fitAfterLayout(fitPending.direction, fitPending.force)
})

function layoutGraph(direction: 'LR' | 'TB' = flowStore.direction, force = false) {
  void fitAfterLayout(direction, force)
}

async function fitVisibleNodes() {
  const canvas = flow.viewportRef.value
  if (!props.visible || !flowStore.visibleNodes.length || !canvas?.offsetWidth || !canvas.offsetHeight)
    return false
  const nodes = flow.getNodes.value.filter(node => !node.hidden && node.dimensions.width && node.dimensions.height)
  if (!nodes.length)
    return false
  const bounds = getRectOfNodes(nodes)
  // ResizeObserver can report the previous panel size during the layout frame.
  // Fit to the current canvas without changing the renderer's dimensions.
  const width = canvas.offsetWidth
  // Leave the bottom control strip clear, including in a 320px chapter view.
  const height = Math.max(1, canvas.offsetHeight - controlClearance)
  const key = flowStore.currentView?.key
  await flow.setViewport(getTransformForBounds(bounds, width, height, graphMinZoom(width, height, bounds), 1.25, 0.1))
  flowStore.setViewport(flow.viewport.value, key)
  return true
}

async function fitResizedCanvas() {
  const current = generation
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  if (!restoringViewport && current === generation)
    await fitVisibleNodes()
}

function navigateTo(selection: ProjectFlowViewSelection) {
  flowStore.navigateTo(selection)
}
function showDetails(chapterId?: string) {
  chapterId ? flowStore.showDetails(chapterId) : flowStore.showAll()
}
function inspectEdge({ edge }: { edge: { data?: ProjectFlowViewEdge } }) {
  selectedRoutes.value = edge.data
}
function inspectNode(node: ProjectFlowViewNode) {
  const related = flowStore.currentView?.edges.filter(edge => edge.source === node.id || edge.target === node.id) ?? []
  const first = related[0]
  if (!first)
    return
  const routes = [...new Map(related.flatMap(edge => edge.routes).map(route => [route.edge.id, route])).values()]
  selectedRoutes.value = { ...first, id: `routes:${node.id}`, routes }
}

async function refreshData() {
  refreshError.value = ''
  try {
    await project.refreshProject()
  }
  catch (cause) { refreshError.value = cause instanceof Error ? cause.message : String(cause) }
}

async function openSource(source?: ProjectFlowSource) {
  if (source && !flowStore.loading) {
    const opened = await navigation.navigate(source)
    if (!opened && navigation.error.value) {
      Toast({ title: zh.value ? '无法定位源码' : 'Could not open source', description: navigation.error.value, type: 'error' })
    }
  }
}
function openDiagnostic(item: AdvProjectDiagnostic) {
  if (item.path)
    void openSource({ path: item.path, line: item.line ?? 1, column: item.column ?? 1 })
}

async function centerNode(nodeId: string) {
  if (!props.visible)
    return
  const node = flow.findNode(nodeId)
  if (!node || !node.dimensions.width || !node.dimensions.height)
    return
  const x = node.position.x + node.dimensions.width / 2
  const y = node.position.y + node.dimensions.height / 2
  const zoom = Math.max(flow.viewport.value.zoom, 0.85)
  await flow.setCenter(x, y, { zoom })
  flowStore.setViewport(flow.viewport.value, flowStore.currentView?.key)
}

const activeChapterId = computed(() => $adv.store?.state?.cursor?.chapterId ?? '')
const activeNodeId = computed(() => $adv.store?.state?.cursor?.nodeId ?? '')
const activeBaseNodeId = computed(() => activeNodeId.value.split('.dialog-')[0] ?? '')
const activeGraphNodeId = computed<string | undefined>(() => {
  if (!activeNodeId.value || !flowStore.graph)
    return undefined
  const candidates = flowStore.graph.nodes.filter(node =>
    node.kind === 'story' && node.address && (!activeChapterId.value || node.address.chapterId === activeChapterId.value),
  )
  const exact = candidates.find(node => node.address?.nodeId === activeNodeId.value)
  if (exact)
    return exact.id
  return candidates.find(node => node.address?.nodeId === activeBaseNodeId.value)?.id
})
// Highlight at most ONE visible node in the current projection (prefer exact story node over its chapter/section aggregate).
const visiblePlayingNodeId = computed<string | undefined>(() => {
  const targetId = activeGraphNodeId.value
  if (!targetId)
    return undefined
  const visible = flowStore.visibleNodes
  if (visible.some(item => item.id === targetId))
    return targetId
  const section = visible.find(item => item.data?.kind === 'section' && item.data.aggregate?.nodeIds.includes(targetId))
  if (section)
    return section.id
  const chapter = visible.find(item => item.data?.kind === 'chapter' && Boolean(activeChapterId.value) && item.data.chapterId === activeChapterId.value)
  return chapter?.id
})
function isNodeActive(node: ProjectFlowViewNode) {
  return Boolean(visiblePlayingNodeId.value && node.id === visiblePlayingNodeId.value)
}
function locatePlayingNode() {
  if (!flowStore.graph || !activeGraphNodeId.value)
    return
  const targetSelection = projectFlowNodeSelection(flowStore.graph, activeGraphNodeId.value)
  const previousKey = flowStore.currentView?.key
  pendingCenterNodeId = activeGraphNodeId.value
  flowStore.navigateTo(targetSelection)
  if (flowStore.currentView?.key === previousKey && !restoringViewport) {
    const targetId = pendingCenterNodeId
    pendingCenterNodeId = undefined
    void centerNode(targetId)
  }
}
async function playtestNode(node: ProjectFlowViewNode) {
  if (!node.address)
    return
  const ok = await storyPreview.previewAt(node.address, node.source?.path ?? '')
  if (ok) {
    layout.select('main', 'advjs.core/game')
    return
  }
  if (storyPreview.error.value) {
    Toast({
      title: zh.value ? '无法从该节点试玩' : 'Could not playtest from node',
      description: storyPreview.error.value,
      type: 'error',
    })
  }
}
async function copyNodeContext(node: ProjectFlowViewNode) {
  if (!project.project || flowStore.loading)
    return
  try {
    const context = await buildStoryNodeContext({
      files: project.project.files,
      compilation: project.project.compilation,
      chapterId: node.chapterId,
      nodeId: node.kind === 'chapter' ? undefined : node.address?.nodeId,
      choiceId: node.choiceId,
      sourcePath: node.kind === 'chapter' ? undefined : node.source?.path,
      sourceLine: node.kind === 'chapter' ? undefined : node.source?.line,
    })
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

const DIFF_PRIORITY: Record<StoryNodeDiffStatus, number> = {
  ambiguous: 4,
  modified: 3,
  added: 2,
  removed: 1,
}
const diffByChapterAndNode = computed(() => {
  const byNode = new Map<string, StoryNodeDiffStatus>()
  const byChapter = new Map<string, StoryNodeDiffStatus>()
  const review = proposalReview.value
  if (!review)
    return { byNode, byChapter }
  const setMax = (map: Map<string, StoryNodeDiffStatus>, key: string, status: StoryNodeDiffStatus) => {
    const prev = map.get(key)
    if (!prev || DIFF_PRIORITY[status] > DIFF_PRIORITY[prev])
      map.set(key, status)
  }
  for (const entry of review.nodeChanges) {
    setMax(byChapter, entry.chapterId, entry.status)
    // Only highlight saved graph nodes that have a baseline identity (never map candidate-only IDs onto unrelated saved nodes).
    if (entry.beforeNodeId)
      setMax(byNode, `${entry.chapterId}#${entry.beforeNodeId}`, entry.status)
  }
  return { byNode, byChapter }
})
function nodeDiffStatus(node: ProjectFlowViewNode): StoryNodeDiffStatus | undefined {
  if (!proposalReview.value)
    return undefined
  if (node.kind === 'chapter')
    return diffByChapterAndNode.value.byChapter.get(node.chapterId)
  if (node.kind === 'story' && node.address)
    return diffByChapterAndNode.value.byNode.get(`${node.address.chapterId}#${node.address.nodeId}`)
  return undefined
}
async function copyProposalTemplate() {
  if (!project.project)
    return
  proposalError.value = ''
  try {
    const template = await createMarkdownStoryProposalTemplate(project.project.files)
    if (!navigator.clipboard?.writeText)
      throw new Error(zh.value ? '当前环境不支持剪贴板写入。' : 'Clipboard write is unavailable.')
    await navigator.clipboard.writeText(JSON.stringify(template, null, 2))
    Toast({
      title: zh.value ? '已复制基线提案模板' : 'Proposal template copied',
      description: template.projectRevision.slice(0, 19),
      type: 'success',
    })
  }
  catch (cause) {
    proposalError.value = cause instanceof Error ? cause.message : String(cause)
  }
}
async function runProposalReview(raw: string) {
  if (!project.project || !project.workspace)
    return
  const gen = ++proposalReviewGen
  const targetWorkspace = project.workspace
  const targetModel = project.project
  const isCurrent = () => !unmounted && gen === proposalReviewGen && project.workspace === targetWorkspace && project.project === targetModel
  proposalError.value = ''
  try {
    const reviewed = await reviewMarkdownStoryProposal({
      files: targetModel.files,
      compilation: targetModel.compilation,
      proposal: raw,
    })
    if (!isCurrent())
      return
    proposalReview.value = reviewed
    proposalWorkspace.value = targetWorkspace
    proposalModel.value = targetModel
    void fitResizedCanvas()
  }
  catch (cause) {
    if (!isCurrent())
      return
    proposalReview.value = undefined
    proposalWorkspace.value = undefined
    proposalModel.value = undefined
    proposalError.value = cause instanceof Error ? cause.message : String(cause)
  }
}
function invalidateProposalReview() {
  proposalReviewGen++
  proposalReview.value = undefined
  proposalWorkspace.value = undefined
  proposalModel.value = undefined
  proposalError.value = ''
}
function clearProposalReview() {
  invalidateProposalReview()
  void fitResizedCanvas()
}
async function applyProposalReview() {
  const review = proposalReview.value
  const targetWorkspace = proposalWorkspace.value
  if (!review || !review.canApply || proposalApplying.value || quickEditSaving.value || !project.project || !project.workspace || !targetWorkspace)
    return
  const gen = proposalReviewGen
  proposalError.value = ''
  if (project.workspace !== targetWorkspace) {
    proposalError.value = zh.value
      ? '当前打开的项目工作区已切换，请重新审阅后再写入。'
      : 'The active workspace changed. Re-review the proposal before applying.'
    return
  }
  if (fileStore.isDirty || drafts.dirty) {
    proposalError.value = zh.value
      ? '存在未保存的本地草稿，请先保存或放弃草稿后再采纳变更。'
      : 'Unsaved local drafts exist. Save or discard drafts before applying this proposal.'
    return
  }
  proposalApplying.value = true
  try {
    const freshFiles = targetWorkspace.readDocuments
      ? (await targetWorkspace.readDocuments()).files
      : project.project.files
    const currentRevision = await computeCanonicalProjectRevision(freshFiles)
    if (unmounted || gen !== proposalReviewGen || project.workspace !== targetWorkspace) {
      proposalError.value = zh.value
        ? '审阅状态或工作区在校验期间发生变化，已中止写入。'
        : 'Review state or workspace changed during verification; apply aborted.'
      return
    }
    if (fileStore.isDirty || drafts.dirty) {
      proposalError.value = zh.value
        ? '校验期间产生了未保存的本地草稿，已中止写入。'
        : 'Unsaved local drafts appeared during verification; apply aborted.'
      return
    }
    if (currentRevision !== review.projectRevision) {
      proposalError.value = zh.value
        ? `基线修订已漂移（当前 ${currentRevision.slice(0, 15)}，审阅基线 ${review.projectRevision.slice(0, 15)}），请重新审阅。`
        : `Project revision drifted (current ${currentRevision.slice(0, 15)}, reviewed ${review.projectRevision.slice(0, 15)}). Please re-review.`
      return
    }
    const writes = review.writes.map(item => ({ path: item.path, expected: item.expected, content: item.content }))
    const updated = await project.writeProjectFiles(writes, targetWorkspace)
    if (!updated || unmounted || project.workspace !== targetWorkspace)
      return
    // Refresh an open clean Monaco document from the actual saved snapshot.
    const openedMatch = writes.find(item => item.path === fileStore.openedFilePath)
    if (openedMatch)
      await fileStore.handleExternalChange(openedMatch.path, updated.files[openedMatch.path] ?? openedMatch.content)
    invalidateProposalReview()
    Toast({
      title: zh.value ? '已采纳并写入提案' : 'Proposal applied',
      description: zh.value ? `已更新 ${writes.length} 个章节文件` : `Updated ${writes.length} chapter file(s)`,
      type: 'success',
    })
    void fitResizedCanvas()
  }
  catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    proposalError.value = message
    Toast({
      title: zh.value ? '写入提案失败' : 'Failed to apply proposal',
      description: message,
      type: 'error',
    })
  }
  finally {
    proposalApplying.value = false
  }
}
function locateDiffEntry(entry: StoryNodeDiffEntry) {
  if (flowStore.graph) {
    const candidate = (entry.beforeNodeId
      ? flowStore.graph.nodes.find(node =>
          node.kind === 'story'
          && node.address?.chapterId === entry.chapterId
          && node.address.nodeId === entry.beforeNodeId,
        )
      : undefined)
    ?? flowStore.graph.nodes.find(node => node.kind === 'chapter' && node.chapterId === entry.chapterId)
    if (candidate) {
      const targetSelection = projectFlowNodeSelection(flowStore.graph, candidate.id)
      const previousKey = flowStore.currentView?.key
      pendingCenterNodeId = candidate.id
      flowStore.navigateTo(targetSelection)
      if (flowStore.currentView?.key === previousKey && !restoringViewport) {
        const targetId = pendingCenterNodeId
        pendingCenterNodeId = undefined
        void centerNode(targetId)
      }
      return
    }
  }
  if (entry.source)
    void openSource(entry.source)
}

const sourcePosition = computed(() => flowStore.direction === 'LR' ? Position.Right : Position.Bottom)
const targetPosition = computed(() => flowStore.direction === 'LR' ? Position.Left : Position.Top)
const busy = computed(() => navigation.busy.value || flowStore.loading || storyPreview.pending.value || proposalApplying.value || quickEditSaving.value)
const displayEdges = computed(() => flowStore.visibleEdges.map((edge) => {
  const data = edge.data as ProjectFlowViewEdge | undefined
  if (zh.value || !data || data.routes.length <= 1)
    return edge
  return { ...edge, label: data.summary ? `Summary of ${data.routes.length} transitions` : `${data.routes.length} transitions` }
}))
</script>

<template>
  <NativeFlowEditor v-if="project.project?.compilation.project.format === 'flow'" :visible="visible" />
  <section v-else class="advjs-flow-editor" :aria-label="zh ? '项目流程图' : 'Project story graph'" :aria-busy="flowStore.loading">
    <ProjectFlowToolbar
      :graph="flowStore.graph" :view="flowStore.currentView" :direction="flowStore.direction" :zh="zh" :busy="busy" :available="!!project.project" :can-locate-playing="Boolean(activeGraphNodeId)"
      @navigate="navigateTo" @back="flowStore.back" @refresh="refreshData" @layout="layoutGraph" @details="showDetails" @page="flowStore.setPage" @locate-playing="locatePlayingNode"
    />
    <p v-if="flowStore.graph" class="flow-summary" data-flow-summary>
      <span>{{ flowStore.graph.counts.chapters }} {{ zh ? '章节' : 'chapters' }} · {{ flowStore.graph.counts.choices }} {{ zh ? '选项' : 'choices' }}</span>
      <span v-if="flowStore.currentView">{{ zh ? '当前显示' : 'Visible' }} {{ flowStore.visibleNodes.length }} {{ zh ? '节点' : 'nodes' }}</span>
      <span>{{ zh ? '静态可达' : 'Statically reachable' }} {{ flowStore.graph.counts.reachable }} / {{ flowStore.graph.counts.storyNodes + flowStore.graph.counts.choices }}</span>
      <span v-if="flowStore.graph.counts.unreachable">{{ zh ? '不可达' : 'Unreachable' }} {{ flowStore.graph.counts.unreachable }}</span>
      <span v-if="flowStore.graph.counts.unknown">{{ zh ? '未知' : 'Unknown' }} {{ flowStore.graph.counts.unknown }}</span>
    </p>
    <p v-if="navigation.error.value || refreshError || flowStore.error" class="flow-message flow-error" role="alert">
      {{ navigation.error.value || refreshError || flowStore.error }}
    </p>
    <p v-if="flowStore.loading" class="flow-message" role="status">
      {{ zh ? '正在更新项目流程图…' : 'Updating story graph…' }}
    </p>
    <p v-else-if="!project.project" class="flow-message" role="status">
      {{ zh ? '打开项目后查看章节与分支关系。' : 'Open a project to view its chapters and branches.' }}
    </p>
    <p v-else-if="flowStore.graph?.status === 'invalid'" class="flow-message" role="status">
      {{ zh ? '项目编译未通过，先定位并修复诊断；当前只展示可确认的章节。' : 'Compilation failed. Open the diagnostics to fix the project; only known chapters are shown.' }}
    </p>
    <p v-else-if="flowStore.graph?.status === 'empty'" class="flow-message" role="status">
      {{ zh ? '项目尚无可展示的剧情节点。' : 'No story nodes are available in this project.' }}
    </p>
    <VueFlow
      v-if="flowStore.visibleNodes.length"
      :id="flow.id"
      :nodes="flowStore.visibleNodes"
      :edges="displayEdges"
      :default-viewport="flowStore.viewport"
      class="flow-canvas"
      :min-zoom="minZoom"
      :max-zoom="4"
      :nodes-draggable="false"
      :nodes-connectable="false"
      :elements-selectable="false"
      @edge-click="inspectEdge"
    >
      <Background pattern-color="var(--agui-c-divider)" :gap="16" />

      <MiniMap v-if="visible && flowStore.visibleNodes.length > 10" mask-color="var(--agui-c-divider-light)" node-color="var(--agui-c-text-2)" />

      <Controls position="bottom-left" :show-interactive="false">
        <template #control-zoom-in>
          <AGUIIconButton class="vue-flow__controls-zoomin" icon="i-ri-add-line" :title="zh ? '放大' : 'Zoom in'" :disabled="flowStore.viewport.zoom >= 4" @click="flow.zoomIn()" />
        </template>
        <template #control-zoom-out>
          <AGUIIconButton class="vue-flow__controls-zoomout" icon="i-ri-subtract-line" :title="zh ? '缩小' : 'Zoom out'" :disabled="flowStore.viewport.zoom <= minZoom" @click="flow.zoomOut()" />
        </template>
        <template #control-fit-view>
          <AGUIIconButton class="vue-flow__controls-fitview" icon="i-ri-focus-3-line" :title="zh ? '显示全部节点' : 'Fit visible nodes'" @click="fitVisibleNodes" />
        </template>
      </Controls>
      <template #node-project-story="{ data }">
        <ProjectFlowNode :data="data" :source-position="sourcePosition" :target-position="targetPosition" :zh="zh" :busy="busy" :active="isNodeActive(data)" :diff-status="nodeDiffStatus(data)" :can-playtest="storyPreview.available.value" :playtest-reason="storyPreview.unavailableReason.value" @open="openSource(data.source)" @expand="flowStore.expandNode(data)" @inspect="inspectNode(data)" @audio="selectedQuickEdit = undefined; selectedAudio = data.source" @quick-edit="selectedAudio = undefined; selectedQuickEdit = data" @playtest="playtestNode(data)" @copy-context="copyNodeContext(data)" />
      </template>
    </VueFlow>
    <ProjectFlowAudioInspector :source="selectedAudio" :zh="zh" :busy="busy" @close="selectedAudio = undefined; fitResizedCanvas()" />
    <ProjectFlowQuickEdit :node="selectedQuickEdit" :zh="zh" :write-blocked="proposalApplying || flowStore.loading" @saving-change="quickEditSaving = $event" @close="selectedQuickEdit = undefined; fitResizedCanvas()" />
    <ProjectFlowRoutes :edge="selectedRoutes" :zh="zh" :busy="busy" @open="openSource" @navigate="navigateTo" @close="selectedRoutes = undefined; fitResizedCanvas()" @toggle="fitResizedCanvas" />
    <ProjectFlowDiagnostics :diagnostics="flowStore.graph?.diagnostics ?? []" :zh="zh" :busy="busy" @open="openDiagnostic" @toggle="fitResizedCanvas" />
    <ProjectFlowProposalDrawer :zh="zh" :busy="busy" :available="!!project.project" :review="proposalReview" :applying="proposalApplying" :error="proposalError" @copy-template="copyProposalTemplate" @review="runProposalReview" @apply="applyProposalReview" @clear="clearProposalReview" @input-change="invalidateProposalReview" @locate="locateDiffEntry" @toggle="fitResizedCanvas" />
  </section>
</template>

<style scoped>
.advjs-flow-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  container-type: inline-size;
  background: var(--agui-c-bg-soft);
  color: var(--agui-c-text-1);
}
.flow-canvas {
  flex: 1;
  min-height: 100px;
}
.flow-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin: 0;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--agui-c-text-2);
  border-bottom: 1px solid var(--agui-c-divider);
}
.flow-message {
  padding: 8px;
  margin: 0;
  font-size: 12px;
  overflow-wrap: anywhere;
  color: var(--agui-c-text-2);
}
.flow-error {
  color: var(--agui-c-danger-text);
}
:deep(.vue-flow__edge-path) {
  stroke: var(--agui-c-text-2);
}
:deep(.project-flow-edge-conditional .vue-flow__edge-path) {
  stroke-dasharray: 4 3;
}
:deep(.project-flow-edge-summary .vue-flow__edge-path) {
  stroke-dasharray: 2 4;
}
:deep(.vue-flow__edge-text) {
  fill: var(--agui-c-text-1);
  font-size: 12px;
}
:deep(.vue-flow__edge-textbg) {
  fill: var(--agui-c-bg-panel);
}
:deep(.vue-flow__controls) {
  display: flex;
  background: var(--agui-c-bg-panel);
  box-shadow: none;
  border: 1px solid var(--agui-c-divider);
}
:deep(.vue-flow__minimap) {
  background: var(--agui-c-bg-panel);
  border: 1px solid var(--agui-c-divider);
}
@container (max-width: 520px) {
  :deep(.vue-flow__minimap) {
    display: none;
  }
}
</style>
