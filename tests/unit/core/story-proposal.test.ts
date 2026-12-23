import type { AdvProjectFileMap, RuntimeProgram } from '@advjs/types'
import { describe, expect, it } from 'vitest'
import {
  compileProject,
  computeCanonicalProjectRevision,
  createMarkdownStoryProposalTemplate,
  diffStoryPrograms,
  parseMarkdownStoryProposal,
  reviewMarkdownStoryProposal,
  STORY_PROPOSAL_LIMITS,
} from '../../../packages/core/src/project'

function baseFiles(): AdvProjectFileMap {
  return {
    'adv.config.json': JSON.stringify({ id: 'prop-test', root: 'adv' }),
    'adv/settings/game.json': JSON.stringify({
      title: 'Proposal Test',
      entryChapterId: 'ch1',
      chapters: [
        { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
      ],
    }),
    'adv/chapters/ch1.adv.md': [
      '---',
      'title: 第一章',
      'plotSummary: 初始摘要',
      '---',
      '',
      '# 开场 {#start}',
      '',
      '> 第一句台词。',
      '',
      '> 第二句台词。',
      '',
    ].join('\n'),
  }
}

describe('markdown story proposal review', () => {
  it('generates a baseline template and approves valid chapter edits with deep-frozen review', async () => {
    const files = baseFiles()
    const template = await createMarkdownStoryProposalTemplate(files, { summary: 'Add line' })
    expect(template.schemaVersion).toBe(1)
    expect(template.projectRevision).toMatch(/^sha256:[a-f0-9]{64}$/u)

    const mutableProposal = {
      schemaVersion: 1,
      projectRevision: template.projectRevision,
      summary: 'Update opening dialogue',
      patches: [{
        kind: 'raw-text',
        path: 'adv/chapters/ch1.adv.md',
        content: files['adv/chapters/ch1.adv.md'].replace('第一句台词。', '修改后的第一句。'),
      }],
    }

    const review = await reviewMarkdownStoryProposal({ files, proposal: mutableProposal })
    mutableProposal.patches[0].content = 'TAMPERED'

    expect(review.canApply).toBe(true)
    expect(review.afterErrorCount).toBe(0)
    expect(review.writes).toHaveLength(1)
    expect(review.writes[0].content).toContain('修改后的第一句。')
    expect(review.writes[0].content).not.toContain('TAMPERED')
    expect(review.nodeChanges.length).toBeGreaterThan(0)
    expect(() => {
      ;(review.writes[0] as any).content = 'MUTATE'
    }).toThrow(TypeError)
    expect(() => {
      ;(review.nodeChanges as any).push({})
    }).toThrow(TypeError)
  })

  it('detects real compiled Markdown RuntimeNode.actions changes (variables/set 1 -> 9)', async () => {
    const makeMd = (value: number) => [
      '# 开场 {#start}',
      '',
      '```yaml',
      'type: actions',
      'actions:',
      '  - type: variables/set',
      '    key: score',
      `    value: ${value}`,
      '```',
      '',
      '> 结束对白。',
      '',
    ].join('\n')
    const files: AdvProjectFileMap = {
      'adv.config.json': JSON.stringify({ id: 'action-diff', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        title: 'Action Diff',
        entryChapterId: 'ch1',
        variables: { score: 0 },
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': makeMd(1),
    }
    const revision = await computeCanonicalProjectRevision(files)
    const review = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: revision,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: makeMd(9),
        }],
      },
    })
    expect(review.canApply).toBe(true)
    expect(review.counts.modified).toBeGreaterThanOrEqual(1)
    expect(review.nodeChanges.some(item => item.changedFields.includes('actions'))).toBe(true)
  })

  it('patches YAML frontmatter cleanly including unindented sequences', async () => {
    const files: AdvProjectFileMap = {
      ...baseFiles(),
      'adv/chapters/ch1.adv.md': [
        '---',
        'title: 第一章',
        'tags:',
        '- abc',
        '- def',
        '---',
        '',
        '# 开场 {#start}',
        '',
        '> 台词。',
        '',
      ].join('\n'),
    }
    const revision = await computeCanonicalProjectRevision(files)
    const review = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: revision,
        patches: [{
          kind: 'frontmatter-set',
          path: 'adv/chapters/ch1.adv.md',
          key: 'tags',
          value: ['one'],
        }],
      },
    })
    expect(review.canApply).toBe(true)
    expect(review.writes).toHaveLength(1)
    expect(review.writes[0].content).not.toContain('- abc')
    expect(review.writes[0].content).not.toContain('- def')
    expect(review.writes[0].content).toContain('one')
  })

  it('preserves explicit identity boundaries on anchor rename and avoids marking untouched anchors on insertion', () => {
    const before: RuntimeProgram = {
      schemaVersion: 2,
      id: 'anchor-test',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'start' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'start',
          order: ['start', 'node-1', 'ending'],
          nodes: {
            'start': { id: 'start', kind: 'dialogue', data: { text: 'Hello' }, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'Mid' }, next: { chapterId: 'ch1', nodeId: 'ending' } },
            'ending': { id: 'ending', kind: 'dialogue', data: { text: 'End' } },
          },
        },
      },
    }
    const renamed: RuntimeProgram = {
      ...before,
      entry: { chapterId: 'ch1', nodeId: 'renamed' },
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'renamed',
          order: ['renamed', 'node-1', 'ending'],
          nodes: {
            'renamed': { id: 'renamed', kind: 'dialogue', data: { text: 'Hello' }, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'Mid' }, next: { chapterId: 'ch1', nodeId: 'ending' } },
            'ending': { id: 'ending', kind: 'dialogue', data: { text: 'End' } },
          },
        },
      },
    }
    const renameDiff = diffStoryPrograms(before, renamed)
    expect(renameDiff.nodeChanges.some(item => item.status === 'removed' && item.beforeNodeId === 'start')).toBe(true)
    expect(renameDiff.nodeChanges.some(item => item.status === 'added' && item.afterNodeId === 'renamed')).toBe(true)

    const insertedAbove: RuntimeProgram = {
      ...before,
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'start',
          order: ['start', 'node-1', 'node-2', 'ending'],
          nodes: {
            'start': { id: 'start', kind: 'dialogue', data: { text: 'Hello' }, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'Inserted' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'Mid' }, next: { chapterId: 'ch1', nodeId: 'ending' } },
            'ending': { id: 'ending', kind: 'dialogue', data: { text: 'End' } },
          },
        },
      },
    }
    const insertDiff = diffStoryPrograms(before, insertedAbove)
    expect(insertDiff.counts.added).toBe(1)
    expect(insertDiff.nodeChanges.some(item => item.beforeNodeId === 'ending' && item.status === 'modified')).toBe(false)
  })

  it('handles positional ID drift via LCS and marks unanchored multi-node shifts as ambiguous', () => {
    const before: RuntimeProgram = {
      schemaVersion: 2,
      id: 'lcs-test',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'node-1' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2', 'node-3'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'B' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'TAIL' } },
          },
        },
      },
    }
    const afterShift: RuntimeProgram = {
      ...before,
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2', 'node-3'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'X1' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'X2' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'TAIL' } },
          },
        },
      },
    }
    const shiftDiff = diffStoryPrograms(before, afterShift)
    expect(shiftDiff.counts.ambiguous).toBeGreaterThanOrEqual(2)
    expect(shiftDiff.nodeChanges.every(item => item.status === 'ambiguous')).toBe(true)
  })

  it('rejects net-zero patches, unpaired surrogates, excluded scratch files, and normalizes ./novel root', async () => {
    const files = baseFiles()
    const rev = await computeCanonicalProjectRevision(files)

    // Net-zero patch sequence (change then revert back to original)
    const netZero = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: rev,
        patches: [
          { kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: '# temp\n' },
          { kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: files['adv/chapters/ch1.adv.md'] },
        ],
      },
    })
    expect(netZero.canApply).toBe(false)
    expect(netZero.fileDiffs).toEqual([])
    expect(netZero.blockedReasons.some(reason => reason.includes('ADV_STORY_PROPOSAL_NO_CHANGES'))).toBe(true)

    // Unpaired UTF-16 surrogate
    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: [{ kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: 'bad \uD800 surrogate' }],
    }, files)).toThrow('ADV_STORY_PROPOSAL_ENCODING_INVALID')

    // Existing scratch .adv.md excluded from configured gameConfig.chapters
    const withScratch: AdvProjectFileMap = {
      ...files,
      'adv/chapters/scratch.adv.md': '# Scratch\n\n> Not compiled.\n',
    }
    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: [{ kind: 'raw-text', path: 'adv/chapters/scratch.adv.md', content: '# Scratch\n' }],
    }, withScratch)).toThrow('ADV_STORY_PROPOSAL_PATH_FORBIDDEN')

    // Normalized root: "./novel"
    const novelFiles: AdvProjectFileMap = {
      'adv.config.json': JSON.stringify({ id: 'novel-test', root: './novel' }),
      'novel/settings/game.json': JSON.stringify({
        title: 'Novel',
        entryChapterId: 'ch1',
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'novel/chapters/ch1.adv.md': '# Start {#start}\n\n> Line 1.\n',
    }
    const novelRev1 = await computeCanonicalProjectRevision(novelFiles)
    const novelRev2 = await computeCanonicalProjectRevision({
      ...novelFiles,
      'novel/chapters/ch1.adv.md': '# Start {#start}\n\n> Line 2.\n',
    })
    expect(novelRev2).not.toBe(novelRev1)
    expect(parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: novelRev1,
      patches: [{ kind: 'raw-text', path: 'novel/chapters/ch1.adv.md', content: '# Start {#start}\n\n> Line 2.\n' }],
    }, novelFiles).patches[0].path).toBe('novel/chapters/ch1.adv.md')
  })

  it('handles 12,000-node chapters iteratively without stack overflow and reports CRLF-only diffs', async () => {
    const nodes: RuntimeProgram['chapters'][string]['nodes'] = {}
    const order: string[] = []
    for (let i = 1; i <= 12000; i++) {
      const id = `node-${i}`
      order.push(id)
      nodes[id] = {
        id,
        kind: 'narration',
        data: { text: `L${i}` },
        ...(i < 12000 ? { next: { chapterId: 'ch1', nodeId: `node-${i + 1}` } } : {}),
      }
    }
    const bigProgram: RuntimeProgram = {
      schemaVersion: 2,
      id: 'big',
      hash: 'h',
      entry: { chapterId: 'ch1', nodeId: 'node-1' },
      requiredPlugins: {},
      chapters: { ch1: { id: 'ch1', entry: 'node-1', order, nodes } },
    }
    const diff = diffStoryPrograms(bigProgram, bigProgram)
    expect(diff.counts).toEqual({ added: 0, modified: 0, removed: 0, ambiguous: 0 })

    const files = baseFiles()
    const rev = await computeCanonicalProjectRevision(files)
    const crlf = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: rev,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: files['adv/chapters/ch1.adv.md'].replace(/\n/gu, '\r\n'),
        }],
      },
    })
    expect(crlf.fileDiffs[0].lineEndingChanged).toBe(true)
    expect(crlf.fileDiffs[0].beforeLineEnding).toBe('LF')
    expect(crlf.fileDiffs[0].afterLineEnding).toBe('CRLF')
  })

  it('snapshots input.files synchronously and preserves baseline plugin errors when compileOptions omitted', async () => {
    const files = baseFiles()
    const rev = await computeCanonicalProjectRevision(files)
    const reviewPromise = reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: rev,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: files['adv/chapters/ch1.adv.md'].replace('第一句台词。', '新台词。'),
        }],
      },
    })
    // Mutate caller-owned files map immediately before awaiting reviewPromise.
    files['adv/chapters/ch1.adv.md'] = '# MUTATED\n'
    const reviewed = await reviewPromise
    expect(reviewed.writes[0].expected).toContain('第一句台词。')
    expect(reviewed.writes[0].expected).not.toContain('MUTATED')

    const pluginFiles: AdvProjectFileMap = {
      'adv.config.json': JSON.stringify({ id: 'plug', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        title: 'Plugin Test',
        entryChapterId: 'ch1',
        requiredPlugins: { '@advjs/plugin-missing': '1.0.0' },
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': '# Start {#start}\n\n> Old.\n',
    }
    const baselineWithPlugins = await compileProject({ files: pluginFiles }, { plugins: {} })
    expect(baselineWithPlugins.diagnostics.some(d => d.code === 'ADV_PROJECT_UNKNOWN_PLUGIN')).toBe(true)
    const pluginRev = await computeCanonicalProjectRevision(pluginFiles)
    const blockedPlugin = await reviewMarkdownStoryProposal({
      files: pluginFiles,
      compilation: baselineWithPlugins,
      proposal: {
        schemaVersion: 1,
        projectRevision: pluginRev,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: '# Start {#start}\n\n> New.\n',
        }],
      },
    })
    expect(blockedPlugin.canApply).toBe(false)
    expect(blockedPlugin.afterDiagnostics.some(d => d.code === 'ADV_PROJECT_UNKNOWN_PLUGIN')).toBe(true)
  })

  it('rejects forbidden paths, unknown patch kinds, extra keys, and oversize payloads', () => {
    const files = baseFiles()
    const rev = `sha256:${'a'.repeat(64)}`

    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: [{ kind: 'json-set', path: 'adv/chapters/ch1.adv.md', key: 'title', value: 'x' }],
    }, files)).toThrow('ADV_STORY_PROPOSAL_KIND_FORBIDDEN')

    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: [{ kind: 'raw-text', path: 'adv.config.json', content: '{}' }],
    }, files)).toThrow('ADV_STORY_PROPOSAL_PATH_FORBIDDEN')

    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: [{ kind: 'raw-text', path: '../escape.adv.md', content: 'x' }],
    }, files)).toThrow('ADV_STORY_PROPOSAL_PATH_FORBIDDEN')

    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      extra: true,
      patches: [{ kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: 'x' }],
    }, files)).toThrow('ADV_STORY_PROPOSAL_SCHEMA_INVALID')

    expect(() => parseMarkdownStoryProposal({
      schemaVersion: 1,
      projectRevision: rev,
      patches: Array.from({ length: STORY_PROPOSAL_LIMITS.maxPatches + 1 }, () => ({
        kind: 'raw-text',
        path: 'adv/chapters/ch1.adv.md',
        content: 'x',
      })),
    }, files)).toThrow('ADV_STORY_PROPOSAL_SIZE_LIMIT')

    expect(() => parseMarkdownStoryProposal('x'.repeat(STORY_PROPOSAL_LIMITS.maxBytes + 10), files))
      .toThrow('ADV_STORY_PROPOSAL_SIZE_LIMIT')
  })

  it('blocks apply on revision mismatch and on pre-existing compilation errors (zero-error gate)', async () => {
    const files = baseFiles()
    const stale = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: `sha256:${'0'.repeat(64)}`,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: files['adv/chapters/ch1.adv.md'].replace('第一句台词。', '新台词。'),
        }],
      },
    })
    expect(stale.canApply).toBe(false)
    expect(stale.writes).toEqual([])
    expect(stale.blockedReasons.some(reason => reason.includes('ADV_STORY_PROPOSAL_REVISION_MISMATCH'))).toBe(true)

    const brokenFiles: AdvProjectFileMap = {
      ...files,
      'adv/settings/game.json': JSON.stringify({
        title: 'Broken Project',
        entryChapterId: 'ch1',
        chapters: [
          { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
          { id: 'missing-ch', sources: ['chapters/does-not-exist.adv.md'] },
        ],
      }),
    }
    const brokenRev = await computeCanonicalProjectRevision(brokenFiles)
    const blocked = await reviewMarkdownStoryProposal({
      files: brokenFiles,
      proposal: {
        schemaVersion: 1,
        projectRevision: brokenRev,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: brokenFiles['adv/chapters/ch1.adv.md'].replace('第一句台词。', '另一个台词。'),
        }],
      },
    })
    expect(blocked.beforeErrorCount).toBeGreaterThan(0)
    expect(blocked.afterErrorCount).toBeGreaterThan(0)
    expect(blocked.canApply).toBe(false)
    expect(blocked.writes).toEqual([])
    expect(blocked.blockedReasons.some(reason => reason.includes('ADV_STORY_PROPOSAL_COMPILE_ERRORS'))).toBe(true)
  })

  it('catches Cycle-2 semantic diff, anchor, frontmatter, consent, normalization, and line-ending regressions', async () => {
    // 1. Authoring #node-9 -> #node-8 as explicit anchors reports removed + added
    const anchorBefore: RuntimeProgram = {
      schemaVersion: 2,
      id: 'anc',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'node-9' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-9',
          order: ['node-9', 'node-1'],
          nodes: {
            'node-9': { id: 'node-9', kind: 'anchor', data: { title: 'Foo' }, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'Hi' } },
          },
        },
      },
    }
    const anchorAfter: RuntimeProgram = {
      ...anchorBefore,
      entry: { chapterId: 'ch1', nodeId: 'node-8' },
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-8',
          order: ['node-8', 'node-1'],
          nodes: {
            'node-8': { id: 'node-8', kind: 'anchor', data: { title: 'Foo' }, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'Hi' } },
          },
        },
      },
    }
    const renamed = diffStoryPrograms(anchorBefore, anchorAfter)
    expect(renamed.nodeChanges.some(item => item.status === 'removed' && item.beforeNodeId === 'node-9')).toBe(true)
    expect(renamed.nodeChanges.some(item => item.status === 'added' && item.afterNodeId === 'node-8')).toBe(true)

    // 2. Inserting X between A and B flags A.next modified AND X added
    const chainBefore: RuntimeProgram = {
      schemaVersion: 2,
      id: 'chain',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'secA' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'secA',
          order: ['secA', 'node-1', 'node-2'],
          nodes: {
            'secA': { id: 'secA', kind: 'anchor', data: {}, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'B' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'C' } },
          },
        },
      },
    }
    const chainAfter: RuntimeProgram = {
      ...chainBefore,
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'secA',
          order: ['secA', 'node-1', 'node-2', 'node-3'],
          nodes: {
            'secA': { id: 'secA', kind: 'anchor', data: {}, next: { chapterId: 'ch1', nodeId: 'node-1' } },
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'X' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'B' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'C' } },
          },
        },
      },
    }
    const chainDiff = diffStoryPrograms(chainBefore, chainAfter)
    expect(chainDiff.counts.added).toBe(1)
    expect(chainDiff.nodeChanges.some(item => item.beforeNodeId === 'secA' && item.changedFields.includes('next'))).toBe(true)

    // 3. Prepending X to an unanchored chapter reports entry change
    const unanchoredBefore: RuntimeProgram = {
      schemaVersion: 2,
      id: 'entry',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'node-1' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'B' } },
          },
        },
      },
    }
    const unanchoredAfter: RuntimeProgram = {
      ...unanchoredBefore,
      entry: { chapterId: 'ch1', nodeId: 'node-1' },
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2', 'node-3'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'X' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'B' } },
          },
        },
      },
    }
    const entryDiff = diffStoryPrograms(unanchoredBefore, unanchoredAfter)
    expect(entryDiff.nodeChanges.some(item => item.changedFields.includes('identity'))).toBe(true)

    // 4. Duplicate A, A, C -> A, B, C flags ambiguity
    const dupBefore: RuntimeProgram = {
      schemaVersion: 2,
      id: 'dup',
      hash: 'h1',
      entry: { chapterId: 'ch1', nodeId: 'node-1' },
      requiredPlugins: {},
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2', 'node-3'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'C' } },
          },
        },
      },
    }
    const dupAfter: RuntimeProgram = {
      ...dupBefore,
      chapters: {
        ch1: {
          id: 'ch1',
          entry: 'node-1',
          order: ['node-1', 'node-2', 'node-3'],
          nodes: {
            'node-1': { id: 'node-1', kind: 'dialogue', data: { text: 'A' }, next: { chapterId: 'ch1', nodeId: 'node-2' } },
            'node-2': { id: 'node-2', kind: 'dialogue', data: { text: 'B' }, next: { chapterId: 'ch1', nodeId: 'node-3' } },
            'node-3': { id: 'node-3', kind: 'dialogue', data: { text: 'C' } },
          },
        },
      },
    }
    expect(diffStoryPrograms(dupBefore, dupAfter).counts.ambiguous).toBeGreaterThan(0)

    // 5. Frontmatter title containing inline "---" round-trips cleanly without leaking to body
    const files = baseFiles()
    const rev = await computeCanonicalProjectRevision(files)
    const inlineDelim = await reviewMarkdownStoryProposal({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: rev,
        patches: [{
          kind: 'frontmatter-set',
          path: 'adv/chapters/ch1.adv.md',
          key: 'title',
          value: 'Hello---World',
        }],
      },
    })
    expect(inlineDelim.canApply).toBe(true)
    expect(inlineDelim.writes[0].content).toContain('Hello---World')

    // 6. Voice consent record deletion changes canonical revision
    const withConsent: AdvProjectFileMap = {
      ...files,
      'adv/audio/ledger.json': JSON.stringify({
        lines: {
          l1: { locales: { 'zh-CN': { takes: [{ rights: { consentRecord: 'docs/consent/hero.md' } }] } } },
        },
      }),
      'docs/consent/hero.md': 'Approved consent.\n',
    }
    const revWithConsent = await computeCanonicalProjectRevision(withConsent)
    const { 'docs/consent/hero.md': _removed, ...withoutConsent } = withConsent
    const revWithoutConsent = await computeCanonicalProjectRevision(withoutConsent)
    expect(revWithoutConsent).not.toBe(revWithConsent)

    // 7. Prefixed ./adv/chapters/ch1.adv.md keys normalize identically in revision & template
    const prefixed: AdvProjectFileMap = {
      'adv.config.json': files['adv.config.json'],
      'adv/settings/game.json': files['adv/settings/game.json'],
      './adv/chapters/ch1.adv.md': files['adv/chapters/ch1.adv.md'],
    }
    expect(await computeCanonicalProjectRevision(prefixed)).toBe(rev)
    const prefixedTpl = await createMarkdownStoryProposalTemplate(prefixed)
    expect(prefixedTpl.patches[0].path).toBe('adv/chapters/ch1.adv.md')
    expect((prefixedTpl.patches[0] as any).content).toContain('第一句台词。')

    // 8. Swapped mixed CRLF/LF sets lineEndingChanged: true
    const mixedA = '# A\r\n> 1\n> 2\n'
    const mixedB = '# A\n> 1\r\n> 2\n'
    const mixedFiles: AdvProjectFileMap = { ...files, 'adv/chapters/ch1.adv.md': mixedA }
    const mixedRev = await computeCanonicalProjectRevision(mixedFiles)
    const mixedReview = await reviewMarkdownStoryProposal({
      files: mixedFiles,
      proposal: {
        schemaVersion: 1,
        projectRevision: mixedRev,
        patches: [{ kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: mixedB }],
      },
    })
    expect(mixedReview.fileDiffs[0].lineEndingChanged).toBe(true)

    // 9. Baseline plugin error persists even when dynamic target yields no runtime program
    const dynPluginFiles: AdvProjectFileMap = {
      'adv.config.json': JSON.stringify({ id: 'dyn', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        title: 'Dyn',
        entryChapterId: 'ch1',
        requiredPlugins: { '@advjs/plugin-missing': '1.0.0' },
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': '# Start {#start}\n\n> Old.\n',
    }
    const basePlugComp = await compileProject({ files: dynPluginFiles }, { plugins: {} })
    const dynRev = await computeCanonicalProjectRevision(dynPluginFiles)
    const dynReview = await reviewMarkdownStoryProposal({
      files: dynPluginFiles,
      compilation: basePlugComp,
      compileOptions: { staticAnalysis: true },
      proposal: {
        schemaVersion: 1,
        projectRevision: dynRev,
        patches: [{ kind: 'raw-text', path: 'adv/chapters/ch1.adv.md', content: '# Start {#start}\n\n- [test]({{name}})\n' }],
      },
    })
    expect(dynReview.canApply).toBe(false)
    expect(dynReview.afterDiagnostics.some(d => d.code === 'ADV_PROJECT_UNKNOWN_PLUGIN')).toBe(true)
  })
})
