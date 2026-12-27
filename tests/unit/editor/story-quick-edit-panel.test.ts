// @vitest-environment jsdom

import type { ProjectFileChange } from '../../../editor/core/app/workspaces/project'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import ProjectFlowQuickEdit from '../../../editor/core/app/components/system/flow/ProjectFlowQuickEdit.vue'
import { buildProjectFlow } from '../../../editor/core/app/utils/project-flow'
import { compileProject } from '../../../packages/core/src/project'

const stores = vi.hoisted(() => ({
  project: {} as unknown,
  file: { isDirty: false, openedFilePath: '', handleExternalChange: vi.fn() },
  drafts: { dirty: false },
}))
vi.mock('../../../editor/core/app/stores/useProjectStore', () => ({ useProjectStore: () => stores.project }))
vi.mock('../../../editor/core/app/stores/useFileStore', () => ({ useFileStore: () => stores.file }))
vi.mock('../../../editor/core/app/stores/useProjectDrafts', () => ({ useProjectDrafts: () => stores.drafts }))

const path = 'adv/chapters/start.adv.md'
const source = '@小雨\r\n原句。 {#line_01937f5a-6b2c-7a80-8b01-123456789abc}\r\n\r\n- 继续\r\n- 返回\r\n\r\n> 雨停了。\r\n'
const wrappers: Array<{ unmount: () => void }> = []
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  stores.file.isDirty = false
  stores.drafts.dirty = false
  vi.clearAllMocks()
})

async function edit(label: string, content = source, readOnly = false) {
  const files = {
    'adv.config.json': '{"root":"adv","format":"adv-md"}',
    'adv/characters/rain.character.md': '---\nid: rain\nname: 小雨\n---',
    [path]: content,
  }
  const compilation = await compileProject({ files })
  expect(compilation.diagnostics).toEqual([])
  const model = { files, compilation }
  const graph = await buildProjectFlow(model)
  const node = graph.nodes.find(item => item.label === label)!
  expect(node).toBeDefined()
  const readDocuments = vi.fn(async () => ({ files }))
  const writeProjectFiles = vi.fn(async (changes: ProjectFileChange[]) => ({ files: { ...files, [path]: changes[0]!.content } }))
  const project = reactive({ project: model, workspace: { writeFiles: readOnly ? undefined : vi.fn(), readDocuments }, writeProjectFiles })
  stores.project = project
  stores.file.openedFilePath = path
  const wrapper = mount(ProjectFlowQuickEdit, { props: { node, zh: true, dialog: true } })
  wrappers.push(wrapper)
  const save = wrapper.get('[data-testid="flow-quick-edit-save"]')
  return { wrapper, save, readDocuments, writeProjectFiles, project, files }
}

describe('story quick edit panel', () => {
  it('commits only the dialogue text, syncs the open source and requests playtest after the write', async () => {
    const { wrapper, project, writeProjectFiles } = await edit('原句。')
    const text = wrapper.get('[data-testid="flow-quick-edit-text"]')
    expect((text.element as HTMLInputElement).value).toBe('原句。')
    await text.setValue('改写。')
    await wrapper.get('button.theme-primary').trigger('click')
    const next = source.replace('原句。', '改写。')
    await vi.waitFor(() => expect(wrapper.emitted('saved')).toEqual([[true]]), { timeout: 5000 })
    expect(writeProjectFiles).toHaveBeenCalledExactlyOnceWith([{ path, expected: source, content: next }], project.workspace, 'node')
    expect(stores.file.handleExternalChange).toHaveBeenCalledWith(path, next)
  })

  it('edits the second unlinked choice without creating a jump or changing its sibling', async () => {
    const { wrapper, save, writeProjectFiles } = await edit('返回')
    await wrapper.get('[data-testid="flow-quick-edit-label"]').setValue('稍后再来')
    await save.trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('saved')).toEqual([[false]]), { timeout: 5000 })
    expect(writeProjectFiles.mock.calls[0]![0]).toEqual([{ path, expected: source, content: source.replace('返回', '稍后再来') }])
  })

  it('disables editing in a read-only workspace and explains it in English', async () => {
    const { wrapper, save, writeProjectFiles } = await edit('原句。', source, true)
    await wrapper.setProps({ zh: false })
    expect(wrapper.get('[role="status"]').text()).toContain('read-only')
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(save.attributes('disabled')).toBeDefined()
    expect(writeProjectFiles).not.toHaveBeenCalled()
  })

  it('rejects structural edits, clears the stale error and preserves narration markup on retry', async () => {
    const { wrapper, save, writeProjectFiles, project } = await edit('雨停了。')
    const input = wrapper.get('input')
    await input.setValue('## 新标题')
    await save.trigger('click')
    expect(wrapper.get('[role="alert"]').text()).toContain('源码')
    expect(writeProjectFiles).not.toHaveBeenCalled()
    await input.setValue('雨又下了。')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await save.trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('saved')).toEqual([[false]]), { timeout: 5000 })
    expect(writeProjectFiles).toHaveBeenCalledExactlyOnceWith([
      { path, expected: source, content: source.replace('> 雨停了。', '> 雨又下了。') },
    ], project.workspace, 'entry')
  })

  it.each(['source', 'form'])('guards an unsaved %s draft and keeps edits visible', async (kind) => {
    stores.file.isDirty = kind === 'source'
    stores.drafts.dirty = kind === 'form'
    const { wrapper, save, writeProjectFiles } = await edit('雨停了。')
    await wrapper.get('input').setValue('雨又下了。')
    expect(wrapper.get('[role="status"]').text()).toContain('未保存')
    expect(save.attributes('disabled')).toBeDefined()
    expect(writeProjectFiles).not.toHaveBeenCalled()
  })

  it('blocks a file changed on disk before project refresh and preserves the submitted value', async () => {
    const { wrapper, save, files, readDocuments, writeProjectFiles } = await edit('原句。')
    readDocuments.mockResolvedValueOnce({ files: { ...files, [path]: '外部修改' } })
    await wrapper.get('input').setValue('本地修改')
    await save.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('源文件已被修改')
    expect(wrapper.get('input').element.value).toBe('本地修改')
    expect(writeProjectFiles).not.toHaveBeenCalled()
    expect(wrapper.emitted('saved')).toBeUndefined()
  })

  it('leaves multi-line speech intact for the source editor', async () => {
    const { wrapper, save } = await edit('第一句。\n第二句。', '@小雨\n第一句。\n第二句。')
    expect(wrapper.get('[role="alert"]').text()).toContain('源码')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(save.attributes('disabled')).toBeDefined()
  })
})
