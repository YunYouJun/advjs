// @vitest-environment jsdom

import type { MarkdownStoryProposalReview } from '@advjs/core'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ProjectFlowProposalDrawer from '../../../editor/core/app/components/system/flow/ProjectFlowProposalDrawer.vue'

function makeReview(overrides: Partial<MarkdownStoryProposalReview> = {}): MarkdownStoryProposalReview {
  return {
    schemaVersion: 1,
    projectRevision: `sha256:${'a'.repeat(64)}`,
    currentRevision: `sha256:${'a'.repeat(64)}`,
    afterRevision: `sha256:${'b'.repeat(64)}`,
    canApply: true,
    blockedReasons: [],
    beforeDiagnostics: [],
    afterDiagnostics: [],
    beforeErrorCount: 0,
    afterErrorCount: 0,
    warningDelta: 0,
    chapters: [{ chapterId: 'ch1', status: 'modified', added: 1, modified: 1, removed: 1, ambiguous: 1 }],
    nodeChanges: [
      { chapterId: 'ch1', nodeId: 'n1', kind: 'dialogue', status: 'added', changedFields: ['kind', 'data'], label: '新增台词' },
      { chapterId: 'ch1', nodeId: 'n2', kind: 'action', status: 'modified', changedFields: ['data'], label: 'variables/set' },
      { chapterId: 'ch1', nodeId: 'n3', kind: 'dialogue', status: 'removed', changedFields: ['kind', 'data'], label: '删除台词' },
      { chapterId: 'ch1', nodeId: 'n4', kind: 'dialogue', status: 'ambiguous', changedFields: ['identity'], label: '歧义节点' },
    ],
    counts: { added: 1, modified: 1, removed: 1, ambiguous: 1 },
    fileDiffs: [{
      path: 'adv/chapters/ch1.adv.md',
      before: '> 旧\n',
      after: '> 新\n',
      addedLines: 1,
      removedLines: 1,
      beforeLineEnding: 'LF',
      afterLineEnding: 'LF',
      lineEndingChanged: false,
      lines: [
        { type: 'removed', beforeLine: 1, text: '> 旧' },
        { type: 'added', afterLine: 1, text: '> 新' },
      ],
      truncated: false,
    }],
    writes: [{ path: 'adv/chapters/ch1.adv.md', expected: '> 旧\n', content: '> 新\n' }],
    ...overrides,
  }
}

describe('proposal drawer component', () => {
  it('renders neutral diff badges (+, ~, −, ?) and emits review/apply/locate actions', async () => {
    const review = makeReview()
    const wrapper = mount(ProjectFlowProposalDrawer, {
      props: {
        zh: true,
        busy: false,
        available: true,
        review,
      },
      global: {
        stubs: {
          AGUIDetails: {
            props: ['title'],
            template: '<details open><summary>{{ title }}</summary><slot /></details>',
          },
          AGUIButton: {
            props: ['disabled'],
            emits: ['click'],
            template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
          },
        },
      },
    })

    expect(wrapper.find('[data-diff-status="added"]').text()).toBe('+ 新增')
    expect(wrapper.find('[data-diff-status="modified"]').text()).toBe('~ 修改')
    expect(wrapper.find('[data-diff-status="removed"]').text()).toBe('− 删除')
    expect(wrapper.find('[data-diff-status="ambiguous"]').text()).toBe('? 歧义')
    expect(wrapper.find('[data-testid="proposal-write-note"]').text()).toContain('逐文件原子替换')

    await wrapper.find('[data-testid="proposal-json-input"]').setValue('{"schemaVersion":1}')
    expect(wrapper.emitted('inputChange')).toHaveLength(1)
    await wrapper.find('[data-testid="proposal-review-btn"]').trigger('click')
    expect(wrapper.emitted('review')?.[0]).toEqual(['{"schemaVersion":1}'])
    expect(wrapper.find('[data-testid="proposal-full-content"]').text()).toContain('> 新')

    const applyBtn = wrapper.find('[data-testid="proposal-apply-btn"]')
    expect(applyBtn.attributes('disabled')).toBeUndefined()
    await applyBtn.trigger('click')
    expect(wrapper.emitted('apply')).toHaveLength(1)

    await wrapper.find('.proposal-locate-btn').trigger('click')
    expect(wrapper.emitted('locate')?.[0]?.[0]).toMatchObject({ nodeId: 'n1', status: 'added' })
  })

  it('disables apply when gate blocks the proposal and displays blocked reasons', () => {
    const wrapper = mount(ProjectFlowProposalDrawer, {
      props: {
        zh: true,
        busy: false,
        available: true,
        review: makeReview({
          canApply: false,
          writes: [],
          afterErrorCount: 2,
          blockedReasons: ['ADV_STORY_PROPOSAL_COMPILE_ERRORS: Zero-error gate failed (2 compilation errors).'],
        }),
      },
      global: {
        stubs: {
          AGUIDetails: {
            props: ['title'],
            template: '<details open><summary>{{ title }}</summary><slot /></details>',
          },
          AGUIButton: {
            props: ['disabled'],
            template: '<button :disabled="disabled"><slot /></button>',
          },
        },
      },
    })

    expect(wrapper.find('[data-testid="proposal-apply-btn"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="proposal-blocked-reasons"]').text()).toContain('ADV_STORY_PROPOSAL_COMPILE_ERRORS')
  })

  it('discloses line-ending-only changes when lineEndingChanged is true', () => {
    const wrapper = mount(ProjectFlowProposalDrawer, {
      props: {
        zh: true,
        busy: false,
        available: true,
        review: makeReview({
          fileDiffs: [{
            path: 'adv/chapters/ch1.adv.md',
            before: '> 旧\n',
            after: '> 旧\r\n',
            addedLines: 0,
            removedLines: 0,
            beforeLineEnding: 'LF',
            afterLineEnding: 'CRLF',
            lineEndingChanged: true,
            lines: [],
            truncated: false,
          }],
        }),
      },
      global: {
        stubs: {
          AGUIDetails: {
            props: ['title'],
            template: '<details open><summary>{{ title }}</summary><slot /></details>',
          },
          AGUIButton: {
            props: ['disabled'],
            template: '<button :disabled="disabled"><slot /></button>',
          },
        },
      },
    })
    expect(wrapper.find('[data-testid="proposal-line-ending-note"]').text()).toContain('LF → CRLF')
  })
})
