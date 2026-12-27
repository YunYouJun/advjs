// @vitest-environment jsdom

import type { ProjectFlowGraph } from '../../../editor/core/app/utils/project-flow'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import AEViewStoryLine from '../../../editor/core/app/components/panel/view/AEViewStoryLine.vue'
import { useFlowStore } from '../../../editor/core/app/stores/flow'

const mocks = vi.hoisted(() => ({
  adv: {} as any,
  project: {} as any,
  navigate: vi.fn(async () => true),
  previewAt: vi.fn(async () => true),
  previewPending: { value: false },
  previewReason: { value: '' },
  previewError: { value: '' },
  select: vi.fn(),
  navigationError: { value: '' },
  navigationBusy: { value: false },
  locale: { value: 'zh-CN' },
  buildProjectFlow: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('@advjs/client', () => ({ useAdvContext: () => ({ $adv: mocks.adv }) }))
vi.mock('@advjs/gui', () => ({ Toast: mocks.toast }))
vi.mock('../../../editor/core/app/extensions/layout-state', () => ({ useEditorLayoutState: () => ({ select: mocks.select }) }))
vi.mock('../../../editor/core/app/composables/useStoryMapPreview', () => ({
  useStoryMapPreview: () => ({
    previewAt: mocks.previewAt,
    pending: mocks.previewPending,
    available: { value: !mocks.previewReason.value },
    unavailableReason: mocks.previewReason,
    error: mocks.previewError,
  }),
}))
vi.mock('../../../editor/core/app/stores/useProjectStore', () => ({ useProjectStore: () => mocks.project }))
vi.mock('../../../editor/core/app/composables/useEditorLocale', () => ({ useEditorLocale: () => ({ locale: ref(mocks.locale.value) }) }))
vi.mock('../../../editor/core/app/composables/useProjectSourceNavigation', () => ({
  useProjectSourceNavigation: () => ({ navigate: mocks.navigate, error: mocks.navigationError, busy: mocks.navigationBusy }),
}))
vi.mock('../../../editor/core/app/utils/project-flow', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../editor/core/app/utils/project-flow')>()
  return {
    ...original,
    createProjectFlowBuilder: () => ({
      buildProjectFlow: mocks.buildProjectFlow,
      clear: vi.fn(),
      stats: { sourceHits: 0, sourceMisses: 0, cachedChapters: 0 },
    }),
  }
})

function sampleGraph(): ProjectFlowGraph {
  return {
    status: 'ready',
    nodes: [
      { id: 'chapter:ch1', chapterId: 'ch1', kind: 'chapter', label: '第一章', diagnostics: [], reachability: 'reachable', isEntry: true, conditional: false, source: { path: 'adv/chapters/ch1.adv.md', line: 1, column: 1 } },
      { id: 'story:ch1:n1', chapterId: 'ch1', kind: 'story', runtimeKind: 'narration', label: '开场旁白', address: { chapterId: 'ch1', nodeId: 'n1' }, source: { path: 'adv/chapters/ch1.adv.md', line: 3, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: true, conditional: false },
      { id: 'chapter:ch2', chapterId: 'ch2', kind: 'chapter', label: '第二章', diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false, source: { path: 'adv/chapters/ch2.adv.md', line: 1, column: 1 } },
      { id: 'story:ch2:n2', chapterId: 'ch2', kind: 'story', runtimeKind: 'dialog', label: '重逢对白', address: { chapterId: 'ch2', nodeId: 'n2' }, source: { path: 'adv/chapters/ch2.adv.md', line: 5, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false },
    ],
    edges: [
      { id: 'e1', source: 'chapter:ch1', target: 'story:ch1:n1', kind: 'chapter-entry', conditional: false, crossChapter: false },
      { id: 'e2', source: 'story:ch1:n1', target: 'story:ch2:n2', kind: 'jump', conditional: false, crossChapter: true },
    ],
    chapters: [
      { id: 'ch1', title: '第一章', sourcePaths: ['adv/chapters/ch1.adv.md'], nodeIds: ['story:ch1:n1'], entryNodeId: 'story:ch1:n1', reachability: 'reachable' },
      { id: 'ch2', title: '第二章', sourcePaths: ['adv/chapters/ch2.adv.md'], nodeIds: ['story:ch2:n2'], entryNodeId: 'story:ch2:n2', reachability: 'reachable' },
    ],
    diagnostics: [],
    counts: { chapters: 2, storyNodes: 2, choices: 0, reachable: 2, unreachable: 0, unknown: 0 },
  }
}

let pinia: ReturnType<typeof createPinia>
const wrappers: Array<{ unmount: () => void }> = []

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  mocks.navigate.mockClear()
  mocks.select.mockClear()
  mocks.previewAt.mockClear()
  mocks.previewPending = ref(false)
  mocks.previewReason.value = ''
  mocks.previewError.value = ''
  mocks.toast.mockClear()
  mocks.buildProjectFlow.mockReset()
  mocks.navigationError.value = ''
  mocks.locale.value = 'zh-CN'
  mocks.adv = reactive({
    store: { state: { cursor: { chapterId: 'ch2', nodeId: 'n2.dialog-2' } } },
    gameConfig: { value: { chapters: [] } },
  })
  mocks.project = reactive({
    workspace: { id: 'ws-1' },
    project: { files: { 'adv/chapters/ch1.adv.md': '# ch1' } },
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  disposePinia(pinia)
})

describe('story line view', () => {
  it('renders all chapters from flowStore.graph and highlights the active chapter and node', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-storyline-id="chapter:ch1"]').exists()).toBe(true)
    expect(wrapper.find('[data-storyline-id="chapter:ch2"]').exists()).toBe(true)
    expect(wrapper.find('[data-storyline-id="chapter:ch2"]').classes()).toContain('is-active-node')
    expect(wrapper.find('[data-storyline-id="story:ch2:n2"]').exists()).toBe(true)
    expect(wrapper.find('[data-storyline-id="story:ch2:n2"]').classes()).toContain('is-active-dialog')
  })

  it('syncs flowStore chapter and navigates source when selecting a story node', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    const flowStore = useFlowStore()
    const selectChapterSpy = vi.spyOn(flowStore, 'selectChapter')

    await wrapper.find('[data-storyline-id="story:ch2:n2"]').trigger('click')
    await flushPromises()

    expect(selectChapterSpy).toHaveBeenCalledWith('ch2')
    expect(mocks.navigate).toHaveBeenCalledWith({ path: 'adv/chapters/ch2.adv.md', line: 5, column: 1 })
    expect(mocks.previewAt).not.toHaveBeenCalled()
  })

  it('moves the current playback marker without changing the selected source or the node icons', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()

    const dialogue = wrapper.get('[data-storyline-id="story:ch2:n2"]')
    await dialogue.trigger('click')
    expect(dialogue.attributes('aria-current')).toBe('step')
    expect(dialogue.find('[data-story-icon="dialog"]').exists()).toBe(true)

    mocks.adv.store.state.cursor = { chapterId: 'ch1', nodeId: 'n1' }
    await nextTick()
    expect(dialogue.attributes('aria-current')).toBeUndefined()
    expect(dialogue.attributes('aria-selected')).toBe('true')
    expect(dialogue.find('button .i-ri-play-line').exists()).toBe(true)
    const current = wrapper.get('[aria-current="step"]')
    expect(current.get('[data-story-icon]').attributes('data-story-icon')).toBe('narration')
    expect(current.find('button .i-ri-play-fill').exists()).toBe(true)
  })

  it('opens only the exact dialogue in Game without selecting the row or navigating the source', async () => {
    const graph = sampleGraph()
    const dialogue = { ...graph.nodes[3]!, id: 'story:ch2:n2.dialog-2', address: { chapterId: 'ch2', nodeId: 'n2.dialog-2' }, label: '第二句' }
    graph.nodes.push(dialogue)
    graph.chapters[1]!.nodeIds.push(dialogue.id)
    mocks.adv.store.state.cursor = { chapterId: 'ch1', nodeId: 'n1' }
    mocks.buildProjectFlow.mockResolvedValue(graph)
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()

    const chapter = wrapper.get('[data-storyline-id="chapter:ch2"]')
    expect(chapter.find('button').exists()).toBe(false)
    await chapter.trigger('click')
    const row = wrapper.get('[data-storyline-id="story:ch2:n2.dialog-2"]')
    await row.get('button[aria-label="从此处试玩：第二句"]').trigger('click')
    await flushPromises()

    expect(mocks.previewAt).toHaveBeenCalledExactlyOnceWith(dialogue.address, 'adv/chapters/ch2.adv.md')
    expect(mocks.select).toHaveBeenCalledExactlyOnceWith('main', 'advjs.core/game')
    expect(row.attributes('aria-selected')).toBe('false')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('explains unavailable preview without disabling source navigation', async () => {
    mocks.previewReason.value = '桌面隔离预览暂不支持节点跳测。'
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()

    const row = wrapper.get('[data-storyline-id="story:ch2:n2"]')
    expect(wrapper.get('[role="status"]').text()).toBe(mocks.previewReason.value)
    expect(row.get('button').attributes('title')).toBe(mocks.previewReason.value)
    expect(row.get('button').attributes('disabled')).toBeDefined()
    await row.trigger('click')
    expect(mocks.navigate).toHaveBeenCalledOnce()
    expect(mocks.previewAt).not.toHaveBeenCalled()
  })

  it('disables plugin activities and omits the action without a runtime address', async () => {
    const graph = sampleGraph()
    graph.nodes[3] = { ...graph.nodes[3]!, runtimeKind: 'quiz/play' }
    graph.nodes[1] = { ...graph.nodes[1]!, address: undefined }
    mocks.buildProjectFlow.mockResolvedValue(graph)
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()

    const action = wrapper.get('[data-storyline-id="story:ch2:n2"] button')
    expect(action.attributes('disabled')).toBeDefined()
    expect(action.attributes('title')).toContain('插件活动')
    await wrapper.get('[data-storyline-id="chapter:ch1"]').trigger('click')
    expect(wrapper.get('[data-storyline-id="story:ch1:n1"]').find('button').exists()).toBe(false)
  })

  it('blocks concurrent requests and reports a failed jump without switching tabs', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    mocks.previewPending.value = true
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    const row = wrapper.get('[data-storyline-id="story:ch2:n2"]')
    expect(row.get('button').attributes('disabled')).toBeDefined()
    await row.trigger('click')
    expect(mocks.navigate).not.toHaveBeenCalled()

    mocks.previewPending.value = false
    await nextTick()
    mocks.previewError.value = 'No playable node'
    mocks.previewAt.mockResolvedValueOnce(false)
    await row.get('button').trigger('click')
    await flushPromises()
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', description: 'No playable node' }))
    expect(mocks.select).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('syncs flowStore chapter when selecting a chapter node without navigating source', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    const flowStore = useFlowStore()
    const selectChapterSpy = vi.spyOn(flowStore, 'selectChapter')

    await wrapper.find('[data-storyline-id="chapter:ch1"]').trigger('click')
    await flushPromises()

    expect(selectChapterSpy).toHaveBeenCalledWith('ch1')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('renders an empty state when no project or chapters are available', async () => {
    mocks.project.project = undefined
    mocks.project.workspace = undefined
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()

    expect(wrapper.find('.ae-storyline-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('打开项目后查看章节与剧情大纲。')
  })

  it('highlights only the parent story node when choice items share its address', async () => {
    const graph = sampleGraph()
    mocks.buildProjectFlow.mockResolvedValue({
      ...graph,
      nodes: [
        ...graph.nodes,
        { id: 'story:ch2:q1', chapterId: 'ch2', kind: 'story', runtimeKind: 'choices', label: '选择', address: { chapterId: 'ch2', nodeId: 'q1' }, source: { path: 'adv/chapters/ch2.adv.md', line: 8, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false },
        { id: 'choice:ch2:q1:a', chapterId: 'ch2', kind: 'choice', label: '选项 A', address: { chapterId: 'ch2', nodeId: 'q1' }, source: { path: 'adv/chapters/ch2.adv.md', line: 9, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false },
        { id: 'choice:ch2:q1:b', chapterId: 'ch2', kind: 'choice', label: '选项 B', address: { chapterId: 'ch2', nodeId: 'q1' }, source: { path: 'adv/chapters/ch2.adv.md', line: 10, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false },
      ],
      chapters: [
        graph.chapters[0]!,
        { ...graph.chapters[1]!, nodeIds: ['story:ch2:n2', 'story:ch2:q1', 'choice:ch2:q1:a', 'choice:ch2:q1:b'] },
      ],
    })
    mocks.adv.store.state.cursor = { chapterId: 'ch2', nodeId: 'q1' }
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    const active = wrapper.findAll('.is-active-dialog')
    expect(active).toHaveLength(1)
    expect(active[0]!.attributes('data-storyline-id')).toBe('story:ch2:q1')
    expect(active[0]!.find('button').exists()).toBe(true)
    expect(wrapper.findAll('[data-storyline-kind="choice"] button[aria-label^="从此处试玩"]')).toHaveLength(0)
    expect(wrapper.findAll('[data-storyline-kind="choice"] button[aria-label^="更多操作"]')).toHaveLength(2)
  })

  it('prefers exact expanded dialogue match over base story node', async () => {
    const graph = sampleGraph()
    mocks.buildProjectFlow.mockResolvedValue({
      ...graph,
      nodes: [
        ...graph.nodes,
        { id: 'story:ch2:n2.dialog-2', chapterId: 'ch2', kind: 'story', runtimeKind: 'dialog', label: '第二句', address: { chapterId: 'ch2', nodeId: 'n2.dialog-2' }, source: { path: 'adv/chapters/ch2.adv.md', line: 6, column: 1 }, diagnostics: [], reachability: 'reachable', isEntry: false, conditional: false },
      ],
      chapters: [
        graph.chapters[0]!,
        { ...graph.chapters[1]!, nodeIds: ['story:ch2:n2', 'story:ch2:n2.dialog-2'] },
      ],
    })
    mocks.adv.store.state.cursor = { chapterId: 'ch2', nodeId: 'n2.dialog-2' }
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    const active = wrapper.findAll('.is-active-dialog')
    expect(active).toHaveLength(1)
    expect(active[0]!.attributes('data-storyline-id')).toBe('story:ch2:n2.dialog-2')
  })

  it('blocks navigation while the project flow graph is refreshing', async () => {
    mocks.buildProjectFlow.mockResolvedValue(sampleGraph())
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    const flowStore = useFlowStore()
    flowStore.loading = true
    await nextTick()
    expect(wrapper.get('[data-storyline-id="story:ch2:n2"] button').attributes('disabled')).toBeDefined()
    const selectChapterSpy = vi.spyOn(flowStore, 'selectChapter')

    await wrapper.find('[data-storyline-id="story:ch2:n2"]').trigger('click')
    await flushPromises()

    expect(selectChapterSpy).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('does not leak previous project chapters from gameConfig when an open project graph is invalid or empty', async () => {
    mocks.adv.gameConfig.value.chapters = [{ id: 'stale', title: '旧项目章节', nodes: [{ id: 'old-node', type: 'narration' }] }]
    mocks.buildProjectFlow.mockResolvedValue({
      status: 'invalid',
      nodes: [],
      edges: [],
      chapters: [],
      diagnostics: [{ code: 'ERR', severity: 'error', message: 'broken' }],
      counts: { chapters: 0, storyNodes: 0, choices: 0, reachable: 0, unreachable: 0, unknown: 0 },
    })
    const wrapper = mount(AEViewStoryLine)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()

    expect(wrapper.find('[data-storyline-id="chapter:stale"]').exists()).toBe(false)
    expect(wrapper.find('.ae-storyline-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('项目编译未通过，请先修复诊断。')
  })
})
