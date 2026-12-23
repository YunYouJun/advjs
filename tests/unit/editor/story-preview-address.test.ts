import type { RuntimeProgram } from '@advjs/types'
import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { createPreviewSnapshotAtAddress, resolvePlayableCursor } from '../../../editor/core/app/utils/story-preview-address'
import { compileProject } from '../../../packages/core/src/project'
import { createAdvRuntime } from '../../../packages/core/src/runtime/headless'

async function compileMultiChapterMarkdown() {
  const files = {
    'adv.config.json': JSON.stringify({ id: 'md-story-preview', root: 'adv' }),
    'adv/settings/game.json': JSON.stringify({
      title: 'Markdown Story Preview',
      entryChapterId: 'ch1',
      chapters: [
        { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
        { id: 'ch2', sources: ['chapters/ch2.adv.md'] },
      ],
    }),
    'adv/scenes/hall.md': '---\nid: hall\nname: Hall\nsrc: /img/hall.svg\n---\n',
    'adv/characters/alice.character.md': '---\nid: alice\nname: Alice\n---\n',
    'adv/chapters/ch1.adv.md': [
      '# Chapter One {#start}',
      '',
      'Opening narration.',
      '',
      '- [Go to hall](ch2#entry)',
      '',
    ].join('\n'),
    'adv/chapters/ch2.adv.md': [
      '# Chapter Two {#entry}',
      '',
      '```json',
      '{ "type": "background", "name": "hall" }',
      '```',
      '',
      '## Inside Hall {#line}',
      '',
      '> Inside the hall.',
      '',
      '- [Finish](#finish)',
      '',
      '## Ending {#finish}',
      '',
      '```json',
      '{ "type": "end" }',
      '```',
      '',
    ].join('\n'),
  }
  const result = await compileProject({ files })
  const errors = result.diagnostics.filter(issue => issue.severity === 'error')
  expect(errors, JSON.stringify(errors)).toEqual([])
  return result.project.program!
}

describe('story-preview-address', () => {
  it('jumps directly into a multi-chapter Markdown node with derived stage and clean checkpoints', async () => {
    const program = await compileMultiChapterMarkdown()
    const origin = createAdvRuntime({ program }).snapshot()
    const narration = Object.values(program.chapters.ch2!.nodes).find(node => node.kind === 'narration')!

    const result = createPreviewSnapshotAtAddress(program, origin, { chapterId: 'ch2', nodeId: narration.id })
    expect(result.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
    expect(result.snapshot.state.status).toBe('playing')
    expect(result.snapshot.state.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
    expect(result.snapshot.state.stage.background).toBe('hall')
    expect(result.snapshot.checkpoints).toEqual([])
    expect(result.snapshot.state.visited).toEqual([`ch2#${narration.id}`])
  })

  it('advances past silent scene/anchor nodes to the next playable node', async () => {
    const program = await compileMultiChapterMarkdown()
    const narration = Object.values(program.chapters.ch2!.nodes).find(node => node.kind === 'narration')!
    const resolved = resolvePlayableCursor(program, { chapterId: 'ch2', nodeId: 'entry' })
    expect(resolved.terminal).toBe(false)
    expect(resolved.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
  })

  it('reports waiting-choice and ended statuses accurately', async () => {
    const program = await compileMultiChapterMarkdown()
    const origin = createAdvRuntime({ program }).snapshot()
    const choiceNode = Object.values(program.chapters.ch2!.nodes).find(node => node.kind === 'choices')!
    const endNode = Object.values(program.chapters.ch2!.nodes).find(node => node.kind === 'end')!

    const choicePreview = createPreviewSnapshotAtAddress(program, origin, { chapterId: 'ch2', nodeId: choiceNode.id })
    expect(choicePreview.snapshot.state.status).toBe('waiting-choice')

    const endPreview = createPreviewSnapshotAtAddress(program, origin, { chapterId: 'ch2', nodeId: endNode.id })
    expect(endPreview.snapshot.state.status).toBe('ended')
  })

  it('handles disconnected silent nodes, missing addresses, and silent loops', () => {
    const program: RuntimeProgram = {
      schemaVersion: 2,
      id: 'synthetic',
      hash: 'synthetic-hash',
      entry: { chapterId: 'ch1', nodeId: 'silent' },
      variables: {},
      chapters: {
        ch1: {
          id: 'ch1',
          title: 'Chapter 1',
          entry: 'silent',
          order: ['silent', 'loopA', 'loopB'],
          nodes: {
            silent: { id: 'silent', kind: 'anchor', data: {} },
            loopA: { id: 'loopA', kind: 'anchor', data: {}, next: { chapterId: 'ch1', nodeId: 'loopB' } },
            loopB: { id: 'loopB', kind: 'anchor', data: {}, next: { chapterId: 'ch1', nodeId: 'loopA' } },
          },
        },
      },
    }
    const origin = createAdvRuntime({ program }).snapshot()

    const ended = createPreviewSnapshotAtAddress(program, origin, { chapterId: 'ch1', nodeId: 'silent' })
    expect(ended.snapshot.state.status).toBe('ended')
    expect(ended.cursor).toEqual({ chapterId: 'ch1', nodeId: 'silent' })

    expect(() => resolvePlayableCursor(program, { chapterId: 'ch1', nodeId: 'missing' })).toThrow('ADV_FLOW_PREVIEW_NODE_MISSING')
    expect(() => resolvePlayableCursor(program, { chapterId: 'ch1', nodeId: 'loopA' })).toThrow('ADV_FLOW_PREVIEW_SILENT_LOOP')
  })

  it('normalizes Vue reactive address proxies without throwing DataCloneError', async () => {
    const program = await compileMultiChapterMarkdown()
    const origin = createAdvRuntime({ program }).snapshot()
    const narration = Object.values(program.chapters.ch2!.nodes).find(node => node.kind === 'narration')!
    const reactiveAddress = reactive({ chapterId: 'ch2', nodeId: narration.id })

    const resolved = resolvePlayableCursor(program, reactiveAddress)
    expect(resolved.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })

    const preview = createPreviewSnapshotAtAddress(program, origin, reactiveAddress)
    expect(preview.snapshot.state.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
    expect(preview.cursor).toEqual({ chapterId: 'ch2', nodeId: narration.id })
  })

  it('rejects jumping directly into a plugin activity node', () => {
    const program: RuntimeProgram = {
      schemaVersion: 2,
      id: 'plugin-node-test',
      hash: 'h',
      entry: { chapterId: 'ch1', nodeId: 'mini' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'mini',
          order: ['mini'],
          nodes: {
            mini: { id: 'mini', kind: 'quiz/play', data: {} },
          },
        },
      },
    }
    const origin = createAdvRuntime({ program }).snapshot()
    expect(() => createPreviewSnapshotAtAddress(program, origin, { chapterId: 'ch1', nodeId: 'mini' }))
      .toThrow('ADV_FLOW_PREVIEW_UNSUPPORTED_NODE')
  })
})
