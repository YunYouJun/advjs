<script setup lang="ts">
import { AdvGameLoadStatusEnum } from '@advjs/client'
import AGUIButton from '@advjs/gui/components/button/AGUIButton.vue'
import { usePreviewFileChanges } from '../../composables/usePreviewFileChanges'
import { useStageReview } from '../../composables/useStageReview'
import { useEditorLayoutState } from '../../extensions/layout-state'
import AECopyErrorButton from '../error/AECopyErrorButton.vue'
import StageReviewPanel from './StageReviewPanel.vue'
import '../../../../../themes/theme-default/styles'

const props = withDefaults(defineProps<{ visible?: boolean }>(), { visible: true })
const desktop = import.meta.client && !!window.advDesktop
const AELoadOnlineConfigFileDialog = defineAsyncComponent(() => import('../dialogs/AELoadOnlineConfigFileDialog.vue'))

const { locale } = useI18n()
const zh = computed(() => locale.value === 'zh-CN')
const pending = ref(false)
const previewError = ref('')
const previewErrorDetails = shallowRef<unknown>()

async function runPreviewAction(action: () => Promise<unknown>) {
  if (pending.value)
    return
  pending.value = true
  previewError.value = ''
  previewErrorDetails.value = undefined
  try {
    await action()
  }
  catch (error) {
    previewError.value = error instanceof Error ? error.message : String(error)
    previewErrorDetails.value = error
  }
  finally {
    pending.value = false
  }
}

const gameStore = useGameStore()
const fileStore = useFileStore()
const projectStore = useProjectStore()
const layout = useEditorLayoutState()
const show = computed(() => gameStore.client.loadStatus >= AdvGameLoadStatusEnum.CONFIG_LOADED)
const empty = computed(() => !projectStore.project && (desktop || !show.value))

const stageContainer = ref<HTMLElement | null>(null)
const reviewOpen = ref(false)
const stageReview = useStageReview()

const previewFrameClass = computed(() => {
  if (!reviewOpen.value || stageReview.viewportPreset.value === 'live')
    return 'is-live'
  return stageReview.viewportPreset.value === 'mobile' ? 'is-mobile' : 'is-desktop'
})

let pendingInspectToken = 0
let activeResizeObserver: ResizeObserver | undefined

function cancelPendingInspect() {
  pendingInspectToken++
  activeResizeObserver?.disconnect()
  activeResizeObserver = undefined
}

async function waitForSettledLayout(token: number): Promise<boolean> {
  await nextTick()
  if (token !== pendingInspectToken)
    return false
  const frameEl = stageContainer.value?.querySelector<HTMLElement>('.preview-stage-frame')
  if (frameEl && typeof ResizeObserver !== 'undefined') {
    await new Promise<void>((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let observer: ResizeObserver | undefined
      const finish = () => {
        if (settled)
          return
        settled = true
        if (timer)
          clearTimeout(timer)
        observer?.disconnect()
        if (activeResizeObserver === observer)
          activeResizeObserver = undefined
        resolve()
      }
      observer = new ResizeObserver(() => {
        if (timer)
          clearTimeout(timer)
        timer = setTimeout(finish, 60)
      })
      activeResizeObserver = observer
      observer.observe(frameEl)
      timer = setTimeout(finish, 120)
    })
  }
  if (token !== pendingInspectToken)
    return false
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  }
  return token === pendingInspectToken
}

async function runStageInspect() {
  cancelPendingInspect()
  const token = pendingInspectToken
  if (!await waitForSettledLayout(token))
    return
  stageReview.inspect(stageContainer.value)
}

async function toggleStageReview() {
  reviewOpen.value = !reviewOpen.value
  if (reviewOpen.value)
    await runStageInspect()
  else
    cancelPendingInspect()
}

async function changeViewportPreset(preset: 'live' | 'desktop' | 'mobile') {
  stageReview.viewportPreset.value = preset
  await runStageInspect()
}

onBeforeUnmount(cancelPendingInspect)

async function showProjectPanel() {
  if (document.fullscreenElement)
    await document.exitFullscreen()
  layout.select('navigation', 'advjs.core/project')
  await nextTick()
  document.querySelector<HTMLElement>('[data-editor-region="navigation"] [role="tab"][data-state="active"]')?.focus()
}

async function startSourcePreview() {
  if (projectStore.project)
    await gameStore.loadGameFromConfig(projectStore.project.previewConfig)
}

proxyLog()

const { hasFileChanges } = usePreviewFileChanges({
  visible: () => props.visible,
  directory: () => projectStore.workspaceMode === 'browser' ? projectStore.rootDir?.handle as FileSystemDirectoryHandle | undefined : undefined,
})

async function refreshPreview() {
  hasFileChanges.value = false
  await projectStore.refreshProject()
}
</script>

<template>
  <section v-if="empty" class="preview-empty" :aria-label="zh ? '游戏预览' : 'Game preview'">
    <div class="preview-empty-content">
      <span class="i-ri-gamepad-line preview-empty-icon" aria-hidden="true" />
      <h2>{{ zh ? '暂无可预览的游戏' : 'No game to preview' }}</h2>
      <p>{{ zh ? '请先在「项目」面板创建或打开项目。' : 'Create or open a project in the Project panel.' }}</p>
      <AGUIButton icon="i-ri-folder-open-line" @click="showProjectPanel">
        {{ zh ? '前往项目' : 'Go to Project' }}
      </AGUIButton>
    </div>
  </section>
  <AEDesktopGamePreview v-else-if="desktop" :visible="visible" />
  <template v-else>
    <div class="flex flex-col h-full w-full">
      <div v-if="gameStore.flowDraftPreview" class="preview-draft-toolbar" data-testid="flow-draft-preview-banner">
        <span v-if="gameStore.flowDraftPreview.kind === 'story-map'">{{ zh ? '节点跳测中 · 使用初始变量，不重放前序分支动作 · 试玩存档仅当前会话有效' : 'Node playtest · uses initial variables without replaying prior branch actions · saves are session-only' }}<template v-if="gameStore.flowDraftPreview.warnings?.length"> · {{ gameStore.flowDraftPreview.warnings[0] }}</template></span>
        <span v-else>{{ zh ? 'Flow 草稿试玩 · 未写入源文件 · 试玩存档仅当前会话有效' : 'Flow draft preview · source unchanged · saves are session-only' }}</span>
        <AGUIButton icon="i-ri-node-tree" @click="layout.select('main', 'advjs.core/flow-editor')">
          {{ gameStore.flowDraftPreview.kind === 'story-map' ? (zh ? '返回流程图' : 'Return to Story Map') : (zh ? '返回 Flow 编辑' : 'Return to Flow') }}
        </AGUIButton>
      </div>
      <div v-if="show" class="preview-review-toolbar">
        <span class="preview-toolbar-spacer" />
        <AGUIButton
          icon="i-ri-layout-line"
          data-testid="toggle-stage-review"
          :aria-pressed="reviewOpen"
          @click="toggleStageReview"
        >
          {{ zh ? '舞台体检' : 'Stage Review' }}
        </AGUIButton>
      </div>
      <div ref="stageContainer" class="preview-stage-host" :class="previewFrameClass">
        <!-- Shortcuts only while the preview has focus, so editor typing and F5 stay with the editor. -->
        <AdvGame v-if="show" class="preview-stage-frame h-full w-full" key-controls="focus" />
        <div v-else class="preview-start">
          <AGUIButton theme="primary" :loading="pending" @click="runPreviewAction(startSourcePreview)">
            {{ zh ? '启动项目预览' : 'Start source preview' }}
          </AGUIButton>
        </div>
        <div v-if="hasFileChanges && show" class="preview-update">
          <span>{{ zh ? '项目文件已更新' : 'Project files changed' }}</span>
          <AGUIButton icon="i-ri-refresh-line" :loading="pending" @click="runPreviewAction(refreshPreview)">
            {{ zh ? '刷新预览' : 'Refresh preview' }}
          </AGUIButton>
        </div>
        <div v-if="previewError" class="preview-error" role="alert">
          <p>{{ previewError }}</p>
          <AECopyErrorButton source="Game preview" :error="previewErrorDetails ?? previewError" />
        </div>
      </div>
      <StageReviewPanel
        v-if="show && reviewOpen"
        :diagnostics="stageReview.diagnostics.value"
        :viewport-preset="stageReview.viewportPreset.value"
        :inspected-address="stageReview.inspectedAddress.value"
        :inspected-source="stageReview.inspectedSource.value"
        :navigation-error="stageReview.navigationError.value"
        :zh="zh"
        @update:viewport-preset="changeViewportPreset"
        @inspect="runStageInspect"
        @locate="stageReview.locateSource()"
        @close="reviewOpen = false"
      />
    </div>
  </template>
  <AELoadOnlineConfigFileDialog v-if="!desktop && fileStore.onlineAdvConfigFileDialogOpen" />
</template>

<style scoped>
.preview-draft-toolbar {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-2);
  font-size: 12px;
}
.preview-review-toolbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-panel-title);
}
.preview-toolbar-spacer {
  flex: 1;
}
.preview-stage-host {
  display: flex;
  flex: 1;
  min-height: 0;
  width: 100%;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: auto;
  background: var(--agui-c-bg);
}
.preview-stage-host.is-desktop .preview-stage-frame {
  width: min(100%, 1280px);
  height: auto;
  max-height: 100%;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--agui-c-border);
}
.preview-stage-host.is-mobile .preview-stage-frame {
  height: min(100%, 844px);
  width: auto;
  max-width: 100%;
  aspect-ratio: 390 / 844;
  flex: none;
  border: 1px solid var(--agui-c-border);
}
.preview-empty {
  display: flex;
  height: 100%;
  min-height: 0;
  padding: 16px;
  overflow: auto;
  color: var(--agui-c-text-1);
}
.preview-empty-content {
  max-width: 320px;
  margin: auto;
  text-align: center;
}
.preview-empty-icon {
  display: inline-block;
  width: 24px;
  height: 24px;
  color: var(--agui-c-text-2);
}
.preview-empty-content h2 {
  margin: 8px 0 4px;
  font-size: 13px;
  font-weight: 600;
}
.preview-empty-content p {
  margin: 0 0 12px;
  color: var(--agui-c-text-2);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.preview-start {
  padding: 12px;
}
.preview-update {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 24px);
  padding: 4px 8px;
  border: 1px solid var(--agui-c-divider);
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-text-1);
  font-size: 12px;
}
.preview-error {
  position: absolute;
  inset-inline: 12px;
  bottom: 44px;
  padding: 8px;
  background: var(--agui-c-bg-panel);
  color: var(--agui-c-danger-text);
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>
