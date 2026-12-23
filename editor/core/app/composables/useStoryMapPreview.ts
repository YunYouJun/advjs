import type { RuntimeAddress, RuntimeProgram } from '@advjs/types'
import { useAdvContext } from '@advjs/client'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useGameStore } from '../stores/useGameStore'
import { useProjectStore } from '../stores/useProjectStore'
import { createPreviewSnapshotAtAddress, resolvePlayableCursor } from '../utils/story-preview-address'
import { useEditorLocale } from './useEditorLocale'

/** Jump into an isolated playtest session positioned at a compiled Story Map address. */
export function useStoryMapPreview() {
  const project = useProjectStore()
  const game = useGameStore()
  const { $adv } = useAdvContext()
  const { locale } = useEditorLocale()
  const zh = computed(() => locale.value === 'zh-CN')
  const pending = ref(false)
  const error = ref('')
  const lastCursor = shallowRef<RuntimeAddress>()
  let sequence = 0
  let unmounted = false

  const unavailableReason = computed(() => {
    if (typeof window !== 'undefined' && window.advDesktop)
      return zh.value ? '桌面隔离预览暂不支持节点跳测；请直接打开「游戏」预览。' : 'Isolated desktop preview does not support node jump yet; open Game preview directly.'
    if (!project.project?.previewConfig)
      return zh.value ? '请先打开可预览的项目。' : 'Open a previewable project first.'
    if (game.curAdapter !== 'default')
      return zh.value ? '节点跳测需要使用默认游戏配置适配器。' : 'Node playtest requires the default game config adapter.'
    if (!project.project.compilation.project.program || project.project.compilation.diagnostics.some(issue => issue.severity === 'error'))
      return zh.value ? '项目存在编译错误，请先修复后再试玩节点。' : 'Fix compilation errors before playtesting a node.'
    return ''
  })
  const available = computed(() => !unavailableReason.value)

  watch(() => [project.workspace, project.project] as const, () => {
    sequence++
    pending.value = false
    error.value = ''
    lastCursor.value = undefined
  }, { flush: 'sync' })

  onBeforeUnmount(() => {
    unmounted = true
    sequence++
  })

  async function previewAt(address: RuntimeAddress, sourcePath = ''): Promise<boolean> {
    if (!available.value) {
      error.value = unavailableReason.value
      return false
    }
    // Strip any Vue Flow reactive proxy before passing the address downstream.
    const plainAddress: RuntimeAddress = { chapterId: address.chapterId, nodeId: address.nodeId }
    const request = ++sequence
    const workspace = project.workspace
    const model = project.project!
    const isCurrent = () => !unmounted && request === sequence && workspace === project.workspace && model === project.project

    pending.value = true
    error.value = ''
    lastCursor.value = undefined
    try {
      // Preflight unsupported plugin-activity jumps BEFORE replacing the active preview session.
      const compiledProgram = model.compilation.project.program
      const plainVariables = model.previewConfig.variables
        ? JSON.parse(JSON.stringify(model.previewConfig.variables))
        : {}
      if (compiledProgram) {
        const plainCompiled = JSON.parse(JSON.stringify(compiledProgram)) as RuntimeProgram
        const preflight = resolvePlayableCursor(plainCompiled, plainAddress, plainVariables)
        const preflightNode = plainCompiled.chapters[preflight.cursor.chapterId]?.nodes[preflight.cursor.nodeId]
        if (preflightNode?.kind.includes('/')) {
          throw new Error(`ADV_FLOW_PREVIEW_UNSUPPORTED_NODE: Jumping directly into plugin activity node "${preflightNode.kind}" is not supported; choose a preceding story node.`)
        }
      }
      // Load first so the snapshot matches the installed program id/hash.
      const loaded = await game.loadGameFromConfig(model.previewConfig, {
        isCurrent,
        start: false,
        persistence: false,
      })
      if (!loaded || !isCurrent())
        return false
      const program = $adv.store.program as RuntimeProgram | undefined
      if (!program)
        throw new Error('ADV_FLOW_PREVIEW_PROGRAM_MISSING: The game did not initialize')
      // Unwrap any Pinia/Vue reactive proxies before cloning into runtime snapshot state.
      const plainProgram = JSON.parse(JSON.stringify(program)) as RuntimeProgram
      const plainOrigin = JSON.parse(JSON.stringify($adv.runtime.snapshot()))
      const restored = createPreviewSnapshotAtAddress(plainProgram, plainOrigin, plainAddress, plainVariables)
      $adv.runtime.restore(restored.snapshot)
      lastCursor.value = restored.cursor
      const warnings = restored.diagnostics.map(item => item.message).filter(Boolean)
      game.flowDraftPreview = {
        kind: 'story-map',
        path: sourcePath,
        ...restored.cursor,
        ...(warnings.length ? { warnings } : {}),
      }
      return true
    }
    catch (failure) {
      if (isCurrent())
        error.value = failure instanceof Error ? failure.message : String(failure)
      return false
    }
    finally {
      if (request === sequence)
        pending.value = false
    }
  }

  return { available, unavailableReason, pending, error, lastCursor, previewAt }
}
