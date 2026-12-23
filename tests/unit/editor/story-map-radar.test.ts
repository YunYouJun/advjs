// @vitest-environment jsdom

import type { ProjectFlowViewNode } from '../../../editor/core/app/utils/project-flow-view'
import { Position } from '@vue-flow/core'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import ProjectFlowNode from '../../../editor/core/app/components/system/flow/ProjectFlowNode.vue'
import ProjectFlowToolbar from '../../../editor/core/app/components/system/flow/ProjectFlowToolbar.vue'

vi.mock('@vue-flow/core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@vue-flow/core')>()
  return {
    ...original,
    Handle: { template: '<span />' },
  }
})

const sampleNode: ProjectFlowViewNode = {
  id: 'story:ch1:n1',
  chapterId: 'ch1',
  kind: 'story',
  runtimeKind: 'narration',
  label: '开场旁白',
  address: { chapterId: 'ch1', nodeId: 'n1' },
  source: { path: 'adv/chapters/ch1.adv.md', line: 3, column: 1 },
  diagnostics: [],
  reachability: 'reachable',
  isEntry: true,
  conditional: false,
}

describe('story map radar UI', () => {
  it('highlights playing node with text badge and preserves audio button alongside action menu', () => {
    const wrapper = mount(ProjectFlowNode, {
      props: {
        data: sampleNode,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        zh: true,
        busy: false,
        active: true,
        canPlaytest: true,
      },
      global: {
        stubs: {
          AGUIDropdownMenu: {
            props: ['data'],
            template: '<div data-testid="menu-stub"><button v-for="(item, idx) in data.children" :key="idx" :data-testid="\'menu-item-\' + idx" @click="item.onClick()">{{ item.label }}</button><slot name="trigger" /></div>',
          },
        },
      },
    })

    expect(wrapper.find('.project-flow-node').classes()).toContain('is-playing')
    expect(wrapper.find('[data-testid="flow-node-playing"]').text()).toBe('当前播放')
    expect(wrapper.find('button[title^="音频属性"]').exists()).toBe(true)
    wrapper.find('[data-testid="menu-item-0"]').trigger('click')
    expect(wrapper.emitted('playtest')).toHaveLength(1)
    wrapper.find('[data-testid="menu-item-1"]').trigger('click')
    expect(wrapper.emitted('quickEdit')).toHaveLength(1)
    wrapper.find('[data-testid="menu-item-2"]').trigger('click')
    expect(wrapper.emitted('copyContext')).toHaveLength(1)
  })

  it('exposes copy AI context action on chapter and choice nodes without playtest item', async () => {
    const choiceWrapper = mount(ProjectFlowNode, {
      props: {
        data: { ...sampleNode, id: 'choice:ch1:n1:a', kind: 'choice', choiceId: 'a', label: '选项 A' },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        zh: true,
        busy: false,
      },
      global: {
        stubs: {
          AGUIDropdownMenu: {
            props: ['data'],
            template: '<div data-testid="menu-stub"><button v-for="(item, idx) in data.children" :key="idx" :data-testid="\'menu-item-\' + idx" @click="item.onClick()">{{ item.label }}</button><slot name="trigger" /></div>',
          },
        },
      },
    })
    expect(choiceWrapper.text()).toContain('复制 AI 上下文')
    expect(choiceWrapper.text()).not.toContain('从此处试玩')
    await choiceWrapper.find('[data-testid="menu-item-0"]').trigger('click')
    expect(choiceWrapper.emitted('quickEdit')).toHaveLength(1)
    await choiceWrapper.find('[data-testid="menu-item-1"]').trigger('click')
    expect(choiceWrapper.emitted('copyContext')).toHaveLength(1)
  })

  it('enables locate-playing toolbar button only when canLocatePlaying is true', async () => {
    const disabledWrapper = mount(ProjectFlowToolbar, {
      props: {
        direction: 'LR',
        zh: true,
        busy: false,
        available: true,
        canLocatePlaying: false,
      },
    })
    expect(disabledWrapper.find('[data-testid="flow-locate-playing"]').attributes('disabled')).toBeDefined()

    const enabledWrapper = mount(ProjectFlowToolbar, {
      props: {
        direction: 'LR',
        zh: true,
        busy: false,
        available: true,
        canLocatePlaying: true,
      },
    })
    const btn = enabledWrapper.find('[data-testid="flow-locate-playing"]')
    expect(btn.attributes('disabled')).toBeUndefined()
    await btn.trigger('click')
    expect(enabledWrapper.emitted('locatePlaying')).toHaveLength(1)
  })
})
