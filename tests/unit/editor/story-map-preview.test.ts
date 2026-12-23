// @vitest-environment jsdom

import type { AdvGameConfig } from '@advjs/types'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, reactive, ref } from 'vue'
import { useStoryMapPreview } from '../../../editor/core/app/composables/useStoryMapPreview'
import { compileProject } from '../../../packages/core/src/project'
import { createAdvRuntime } from '../../../packages/core/src/runtime/headless'

const mocks = vi.hoisted(() => ({
  project: {} as any,
  game: {} as any,
  context: {} as any,
  locale: { value: 'zh-CN' },
}))

vi.mock('@advjs/core', async () => ({ ...await import('../../../packages/core/src/project'), ...await import('../../../packages/core/src/runtime/headless') }))
vi.mock('@advjs/client', () => ({ useAdvContext: () => ({ $adv: mocks.context }) }))
vi.mock('../../../editor/core/app/stores/useProjectStore', () => ({ useProjectStore: () => mocks.project }))
vi.mock('../../../editor/core/app/stores/useGameStore', () => ({ useGameStore: () => mocks.game }))
vi.mock('../../../editor/core/app/composables/useEditorLocale', () => ({ useEditorLocale: () => ({ locale: ref(mocks.locale.value) }) }))

const wrappers: Array<{ unmount: () => void }> = []

async function buildModel() {
  const files = {
    'adv.config.json': JSON.stringify({ id: 'story-map-preview', root: 'adv' }),
    'adv/settings/game.json': JSON.stringify({
      title: 'Story Map Preview',
      entryChapterId: 'ch1',
      variables: { flag: true },
      chapters: [
        { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
        { id: 'ch2', sources: ['chapters/ch2.adv.md'] },
      ],
    }),
    'adv/scenes/hall.md': '---\nid: hall\nname: Hall\nsrc: /img/hall.svg\n---\n',
    'adv/chapters/ch1.adv.md': '# Ch1 {#start}\n\n> Opening.\n\n- [Next](ch2#entry)\n',
    'adv/chapters/ch2.adv.md': '# Ch2 {#entry}\n\n```json\n{ "type": "background", "name": "hall" }\n```\n\n## Hall {#line}\n\n> Inside hall.\n',
  }
  const compilation = await compileProject({ files })
  return {
    files,
    compilation,
    previewConfig: {
      title: 'Story Map Preview',
      variables: { flag: true },
      scenes: [{ id: 'hall', name: 'Hall', src: '/img/hall.svg' }],
      chapters: compilation.project.chapters,
    } as unknown as AdvGameConfig,
  }
}

function mountComposable() {
  let api!: ReturnType<typeof useStoryMapPreview>
  const wrapper = mount(defineComponent({
    setup() {
      api = useStoryMapPreview()
      return () => null
    },
  }))
  wrappers.push(wrapper)
  return api
}

beforeEach(async () => {
  const model = await buildModel()
  mocks.locale.value = 'zh-CN'
  mocks.project = reactive({
    workspace: { id: 'ws-1' },
    project: model,
  })
  const runtime = createAdvRuntime({ program: model.compilation.project.program! })
  mocks.context = {
    store: { program: undefined as any },
    runtime,
  }
  mocks.game = reactive({
    curAdapter: 'default',
    flowDraftPreview: undefined as any,
    loadGameFromConfig: vi.fn(async (_config: AdvGameConfig, options: { isCurrent: () => boolean, start: boolean, persistence: boolean }) => {
      if (!options.isCurrent())
        return false
      // Simulate fresh runtime installation with a different program id/hash.
      const installedProgram = { ...model.compilation.project.program!, id: 'adv-browser:story-map-preview', hash: 'browser-hash' }
      mocks.context.store.program = installedProgram
      mocks.context.runtime = createAdvRuntime({ program: installedProgram })
      return true
    }),
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  delete (window as any).advDesktop
  vi.restoreAllMocks()
})

describe('useStoryMapPreview', () => {
  it('loads game before building snapshot so installed program hash matches and restores stage', async () => {
    const api = mountComposable()
    const narration = Object.values(mocks.project.project.compilation.project.program!.chapters.ch2!.nodes)
      .find((node: any) => node.kind === 'narration') as any
    const callOrder: string[] = []
    mocks.game.loadGameFromConfig.mockImplementationOnce(async (_config: AdvGameConfig, options: any) => {
      callOrder.push('loadGameFromConfig')
      if (!options.isCurrent())
        return false
      const installedProgram = { ...mocks.project.project.compilation.project.program!, id: 'adv-browser:story-map-preview', hash: 'browser-hash' }
      mocks.context.store.program = installedProgram
      const rt = createAdvRuntime({ program: installedProgram })
      const origRestore = rt.restore.bind(rt)
      rt.restore = (snapshot) => {
        callOrder.push('runtime.restore')
        return origRestore(snapshot)
      }
      mocks.context.runtime = rt
      return true
    })

    const ok = await api.previewAt(reactive({ chapterId: 'ch2', nodeId: narration.id }), 'adv/chapters/ch2.adv.md')
    expect(ok, api.error.value).toBe(true)
    expect(callOrder).toEqual(['loadGameFromConfig', 'runtime.restore'])
    expect(mocks.game.loadGameFromConfig).toHaveBeenCalledWith(
      mocks.project.project.previewConfig,
      expect.objectContaining({ start: false, persistence: false }),
    )
    expect(mocks.context.runtime.state.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
    expect(mocks.context.runtime.state.stage.background).toBe('hall')
    expect(mocks.game.flowDraftPreview).toEqual({
      kind: 'story-map',
      path: 'adv/chapters/ch2.adv.md',
      chapterId: 'ch2',
      nodeId: narration.id,
      warnings: [`No scene anchor precedes ch2#${narration.id}; preview starts from an empty stage`],
    })
  })

  it('rejects stale async requests when a newer previewAt starts mid-flight', async () => {
    const api = mountComposable()
    const narration = Object.values(mocks.project.project.compilation.project.program!.chapters.ch2!.nodes)
      .find((node: any) => node.kind === 'narration') as any
    let resolveFirst!: (value: boolean) => void
    mocks.game.loadGameFromConfig.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve
    }))

    const first = api.previewAt({ chapterId: 'ch2', nodeId: 'entry' })
    const second = await api.previewAt({ chapterId: 'ch2', nodeId: narration.id })
    resolveFirst(true)

    expect(second).toBe(true)
    expect(await first).toBe(false)
    expect(api.lastCursor.value).toEqual({ chapterId: 'ch2', nodeId: narration.id })
  })

  it('disables playtest under isolated desktop preview without calling loadGameFromConfig', async () => {
    ;(window as any).advDesktop = {}
    const api = mountComposable()
    expect(api.available.value).toBe(false)
    expect(api.unavailableReason.value).toContain('桌面隔离预览')
    expect(await api.previewAt({ chapterId: 'ch2', nodeId: 'entry' })).toBe(false)
    expect(mocks.game.loadGameFromConfig).not.toHaveBeenCalled()
  })

  it('blocks playtest when the project compilation contains errors', async () => {
    mocks.project.project = {
      ...mocks.project.project,
      compilation: {
        ...mocks.project.project.compilation,
        diagnostics: [{ code: 'ERR', severity: 'error', message: 'broken' }],
      },
    }
    const api = mountComposable()
    expect(api.available.value).toBe(false)
    expect(await api.previewAt({ chapterId: 'ch2', nodeId: 'entry' })).toBe(false)
    expect(mocks.game.loadGameFromConfig).not.toHaveBeenCalled()
  })

  it('rejects plugin activity jumps BEFORE calling loadGameFromConfig', async () => {
    const baseProgram = mocks.project.project.compilation.project.program!
    mocks.project.project = {
      ...mocks.project.project,
      compilation: {
        ...mocks.project.project.compilation,
        project: {
          ...mocks.project.project.compilation.project,
          program: {
            ...baseProgram,
            chapters: {
              ...baseProgram.chapters,
              ch2: {
                ...baseProgram.chapters.ch2!,
                nodes: {
                  ...baseProgram.chapters.ch2!.nodes,
                  mini: { id: 'mini', kind: 'quiz/play', data: {} },
                },
              },
            },
          },
        },
      },
    }
    const api = mountComposable()
    expect(await api.previewAt({ chapterId: 'ch2', nodeId: 'mini' })).toBe(false)
    expect(api.error.value).toContain('ADV_FLOW_PREVIEW_UNSUPPORTED_NODE')
    expect(mocks.game.loadGameFromConfig).not.toHaveBeenCalled()
  })
})
