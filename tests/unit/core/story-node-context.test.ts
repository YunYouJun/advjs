// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { buildStoryNodeContext, computeCanonicalProjectRevision } from '../../../packages/core/src/project'

const baseFiles = {
  'adv.config.json': JSON.stringify({ id: 'ctx-test', root: 'adv' }),
  'adv/settings/game.json': JSON.stringify({
    title: 'Context Test',
    entryChapterId: 'ch1',
    chapters: [
      { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
      { id: 'ch2', sources: ['chapters/ch2.adv.md'] },
    ],
  }),
  'adv/scenes/hall.md': '---\nid: hall\nname: Hall\nsrc: /img/hall.svg\n---\n',
  'adv/chapters/ch1.adv.md': [
    '---',
    'title: 第一章',
    'plotSummary: 主角在门厅做出关键选择',
    '---',
    '',
    '# 开场 {#start}',
    '',
    '> 门厅里很安静。',
    '',
    '- [前往二楼](ch2#upstairs)',
    '- [留在原地](#stay)',
    '',
    '## 停留 {#stay}',
    '',
    '> 你决定再等等。',
    '',
  ].join('\n'),
  'adv/chapters/ch2.adv.md': [
    '---',
    'title: 第二章',
    '---',
    '',
    '# 二楼 {#upstairs}',
    '',
    '> 二楼的灯亮着。',
    '',
  ].join('\n'),
}

describe('computeCanonicalProjectRevision', () => {
  it('ignores non-canonical junk files and changes when canonical content changes', async () => {
    const rev1 = await computeCanonicalProjectRevision(baseFiles)
    const revWithJunk = await computeCanonicalProjectRevision({
      ...baseFiles,
      '.DS_Store': 'junk',
      'node_modules/pkg/index.js': 'export {}',
      'dist/index.html': '<html></html>',
      'README.md': 'notes',
    })
    expect(rev1).toMatch(/^sha256:[a-f0-9]{64}$/u)
    expect(revWithJunk).toBe(rev1)

    const revChanged = await computeCanonicalProjectRevision({
      ...baseFiles,
      'adv/chapters/ch2.adv.md': `${baseFiles['adv/chapters/ch2.adv.md']}\n> 新增一行。\n`,
    })
    expect(revChanged).not.toBe(rev1)
  })
})

describe('buildStoryNodeContext', () => {
  it('builds chapter-level context with plotSummary and cross-chapter transitions', async () => {
    const result = await buildStoryNodeContext({
      files: baseFiles,
      chapterId: 'ch1',
    })
    expect(result.schemaVersion).toBe(1)
    expect(result.projectRevision).toMatch(/^sha256:[a-f0-9]{64}$/u)
    expect(result.anchor.chapterId).toBe('ch1')
    expect(result.anchor.chapterTitle).toBe('第一章')
    expect(result.plotSummary).toBe('主角在门厅做出关键选择')
    expect(result.outgoing.some(edge => edge.crossChapter && edge.to.chapterId === 'ch2')).toBe(true)
    expect(result.markdown).toContain('# ADV.JS Story Context')
    expect(result.markdown).toContain('## Plot Summary')
    expect(result.markdown).toContain(result.projectRevision)
  })

  it('builds choice-level context with source window, transitions, and exact choiceId', async () => {
    const initial = await buildStoryNodeContext({ files: baseFiles, chapterId: 'ch1' })
    const crossEdge = initial.outgoing.find(edge => edge.kind === 'choice' && edge.crossChapter)!
    expect(crossEdge.choiceId).toBeTruthy()

    const choiceContext = await buildStoryNodeContext({
      files: baseFiles,
      chapterId: crossEdge.from.chapterId,
      nodeId: crossEdge.from.nodeId,
      choiceId: crossEdge.choiceId,
      contextLines: 3,
    })

    expect(choiceContext.anchor.nodeId).toBe(crossEdge.from.nodeId)
    expect(choiceContext.anchor.choiceId).toBe(crossEdge.choiceId)
    expect(choiceContext.anchor.choiceLabel).toBe('前往二楼')
    expect(choiceContext.sourceWindow?.path).toBe('adv/chapters/ch1.adv.md')
    expect(choiceContext.sourceWindow?.text).toContain('前往二楼')
    expect(choiceContext.outgoing.some(edge => edge.to.chapterId === 'ch2' && edge.to.nodeId === 'upstairs')).toBe(true)
  })

  it('truncates oversized markdown cleanly to fit maxBytes', async () => {
    const bigFiles = {
      ...baseFiles,
      'adv/chapters/ch1.adv.md': `${baseFiles['adv/chapters/ch1.adv.md']}\n${'> 长文本测试。'.repeat(600)}\n`,
    }
    const result = await buildStoryNodeContext({
      files: bigFiles,
      chapterId: 'ch1',
      contextLines: 40,
      maxBytes: 1024,
    })
    expect(result.truncated).toBe(true)
    expect(result.byteLength).toBeLessThanOrEqual(1024)
    expect(result.markdown).toContain('truncated')

    // Odd byte budget with multi-byte CJK text must never exceed maxBytes (parity with JSC).
    const oddResult = await buildStoryNodeContext({
      files: bigFiles,
      chapterId: 'ch1',
      contextLines: 40,
      maxBytes: 1025,
    })
    expect(oddResult.byteLength).toBeLessThanOrEqual(1025)
  })

  it('rejects choiceId without nodeId', async () => {
    await expect(buildStoryNodeContext({ files: baseFiles, chapterId: 'ch1', choiceId: 'c1' }))
      .rejects
      .toThrow('ADV_STORY_CONTEXT_INVALID_TARGET')
  })

  it('prioritizes selected choice edge and frames its exact line in an 18-choice list', async () => {
    const choices = Array.from({ length: 18 }, (_, i) => `- [选项${i + 1}](#target-${i + 1})`).join('\n')
    const targets = Array.from({ length: 18 }, (_, i) => `## 目标${i + 1} {#target-${i + 1}}\n\n> 到达${i + 1}。`).join('\n\n')
    const files = {
      'adv.config.json': JSON.stringify({ id: 'many-choices', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        title: 'Many Choices',
        entryChapterId: 'ch1',
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': `# 入口 {#start}\n\n${choices}\n\n${targets}\n`,
    }
    const { compileProject } = await import('../../../packages/core/src/project')
    const compiled = await compileProject({ files })
    const node = Object.values(compiled.project.program!.chapters.ch1!.nodes).find(item => item.kind === 'choices')!
    const lastOption = (node.data as any).options[17]
    const ctx = await buildStoryNodeContext({
      files,
      chapterId: 'ch1',
      nodeId: node.id,
      choiceId: lastOption.id,
      contextLines: 1,
    })
    expect(ctx.sourceWindow?.text).toContain('选项18')
    expect(ctx.outgoing.some(edge => edge.choiceId === lastOption.id)).toBe(true)
  })

  it('throws stable codes for missing chapter, node, or choice', async () => {
    await expect(buildStoryNodeContext({ files: baseFiles, chapterId: 'missing' }))
      .rejects
      .toThrow('ADV_STORY_CONTEXT_CHAPTER_NOT_FOUND')
    await expect(buildStoryNodeContext({ files: baseFiles, chapterId: 'ch1', nodeId: 'missing' }))
      .rejects
      .toThrow('ADV_STORY_CONTEXT_NODE_NOT_FOUND')
    const initial = await buildStoryNodeContext({ files: baseFiles, chapterId: 'ch1' })
    const choiceNodeId = initial.outgoing.find(edge => edge.kind === 'choice')!.from.nodeId
    await expect(buildStoryNodeContext({ files: baseFiles, chapterId: 'ch1', nodeId: choiceNodeId, choiceId: 'nope' }))
      .rejects
      .toThrow('ADV_STORY_CONTEXT_CHOICE_NOT_FOUND')
  })
})
