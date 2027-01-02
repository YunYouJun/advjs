import { Buffer } from 'node:buffer'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { applyRuntimePresentationEffects } from '../../../packages/client/runtime/effects'
import { compileMarkdownProgram, createMarkdownCompiler } from '../../../packages/core/src/compiler'
import {
  appendReadingEntry,
  createAdvRuntime,
  derivePresentationState,
  MAX_READING_ENTRIES,
  RUNTIME_SCHEMA_VERSION_READING,
  RuntimeSnapshotError,
  validateRuntimeSnapshot,
} from '../../../packages/runtime/src'

function makeResources() {
  return {
    charactersMap: new Map(),
    tachiesMapRef: ref(new Map()),
    backgroundCueRef: ref(undefined),
    cgCueRef: ref(undefined),
    transitionCueRef: ref(undefined),
    tachieCueRef: ref(undefined),
    readingCueRef: ref(undefined),
  }
}

describe('stage.reading state machine, schema v3 gate, snapshot and preview', () => {
  it('emits schemaVersion 3 for reading programs, rejects unsupported versions, and handles all actions', async () => {
    const content = `---
syntax: 2
reading:
  mode: nvl
  surface: letter
  title: 冬夜来信
  echoChoice: true
---

> 第一段

---

> 第二段

\`\`\`yaml
type: reading
action: divider
\`\`\`

> 分隔后

\`\`\`yaml
type: reading
action: enter
surface: paper
keep: true
transition: fade
\`\`\`

> 保留条目并切换纸面

\`\`\`yaml
type: reading
mode: adv
\`\`\`

> 退出 NVL
`
    const compiled = await compileMarkdownProgram({ id: 'nvl-actions', chapters: [{ id: 'one', content }] })
    expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const program = compiled.program!
    expect(program.schemaVersion).toBe(RUNTIME_SCHEMA_VERSION_READING)

    // Reject unknown future schema versions.
    expect(() => createAdvRuntime({ program: { ...program, schemaVersion: 99 as never } })).toThrow(/ADV_RUNTIME_UNSUPPORTED_PROGRAM/)

    const runtime = createAdvRuntime({ program, now: () => 1 })
    await runtime.start()
    expect(runtime.state.stage.reading).toMatchObject({
      mode: 'nvl',
      surface: 'letter',
      title: '冬夜来信',
      echoChoice: true,
      entries: [{ kind: 'node', address: 'one#node-0' }],
    })

    // Page-break clears entries while preserving surface/title.
    await runtime.next()
    expect(runtime.state.stage.reading?.entries).toEqual([{ kind: 'node', address: 'one#node-2' }])
    expect(runtime.state.stage.reading?.surface).toBe('letter')

    // Divider followed by next node.
    await runtime.next()
    expect(runtime.state.stage.reading?.entries).toEqual([
      { kind: 'node', address: 'one#node-2' },
      { kind: 'divider' },
      { kind: 'node', address: 'one#node-4' },
    ])

    // `enter` with `keep: true` preserves entries while switching surface and emits transition effect.
    const kept = await runtime.next()
    expect(kept.effects.some(e => e.type === 'stage.reading')).toBe(true)
    expect(runtime.state.stage.reading?.surface).toBe('paper')
    expect(runtime.state.stage.reading?.entries).toHaveLength(4)

    // Client effects handler consumes reading transition and cuts on history navigation.
    const resources = makeResources()
    const gameConfig = { title: '', description: '', favicon: '', bgm: { autoplay: false }, assets: { manifest: { bundles: [] } }, chapters: [], characters: [], scenes: [] }
    applyRuntimePresentationEffects(kept.effects, kept.state, resources, gameConfig)
    expect(resources.readingCueRef.value?.value).toMatchObject({ action: 'enter', transition: 'fade' })

    // Exiting deletes stage.reading entirely.
    await runtime.next()
    expect(runtime.state.stage.reading).toBeUndefined()

    // Rewind restores the NVL page and emits an instant cut cue.
    const back = runtime.back()
    expect(back.state.stage.reading?.mode).toBe('nvl')
    applyRuntimePresentationEffects(back.effects, back.state, resources, gameConfig)
    expect(resources.readingCueRef.value?.value).toMatchObject({ action: 'enter', transition: 'cut', instant: true })
  })

  it('rejects reading inside choices, conflicting mode/action, ambiguous page-break after when, and secondary frontmatter', async () => {
    const inChoice = await compileMarkdownProgram({
      id: 'bad-choice-reading',
      chapters: [{
        id: 'one',
        content: '- [去](one#end)\n\n  ```yaml\n  type: reading\n  action: clear\n  ```',
      }],
    })
    expect(inChoice.diagnostics.some(d => d.code === 'ADV_RUNTIME_INVALID_READING')).toBe(true)

    const conflict = await compileMarkdownProgram({
      id: 'bad-conflict',
      chapters: [{ id: 'one', content: '```yaml\ntype: reading\nmode: adv\naction: enter\n```' }],
    })
    expect(conflict.diagnostics.some(d => d.code === 'ADV_RUNTIME_INVALID_READING')).toBe(true)

    const ambiguous = await compileMarkdownProgram({
      id: 'bad-when-break',
      syntaxVersion: 2,
      chapters: [{
        id: 'one',
        content: '```yaml\ntype: when\ncondition: "flag"\n```\n\n---\n\n> 正文',
      }],
    })
    expect(ambiguous.diagnostics.some(d => d.code === 'ADV_RUNTIME_AMBIGUOUS_PAGE_BREAK')).toBe(true)

    const multi = await compileMarkdownProgram({
      id: 'multi-file',
      chapters: [{
        id: 'one',
        content: '---\nreading: nvl\n---\n\n> 第一部分\n\n---\nreading: adv\n---\n\n> 第二部分',
        sourceFiles: [
          { path: 'a.adv.md', content: '---\nreading: nvl\n---\n\n> 第一部分' },
          { path: 'b.adv.md', content: '---\nreading: adv\n---\n\n> 第二部分' },
        ],
      }],
    })
    expect(multi.diagnostics.some(d => d.code === 'ADV_RUNTIME_INVALID_READING' && d.source?.file === 'b.adv.md')).toBe(true)
  })

  it('preserves chapter.reading across cached compilations and warns above 32 static nodes', async () => {
    const session = createMarkdownCompiler()
    const body = Array.from({ length: 34 }, (_, i) => `> 第 ${i + 1} 段`).join('\n\n')
    const source = {
      id: 'cache-and-overflow',
      chapters: [{ id: 'one', content: `---\nreading: nvl\n---\n\n${body}` }],
    }
    const first = await session.compile(source)
    const second = await session.compile(source)
    expect(second.program?.chapters.one.reading).toEqual({ mode: 'nvl' })
    expect(second.program?.hash).toBe(first.program?.hash)

    const analyzed = await compileMarkdownProgram({ ...source, staticAnalysis: {} })
    expect(analyzed.diagnostics.some(d => d.code === 'ADV_RUNTIME_READING_PAGE_OVERFLOW' && d.severity === 'warning')).toBe(true)
  })

  it('applies FIFO cap at 64 entries and drops leading orphan dividers', () => {
    const stage = {
      background: '',
      audio: { bgm: null, ambience: {} },
      cg: '',
      tachies: {},
      reading: { mode: 'nvl' as const, entries: [] },
    }
    // Leading divider on an empty page is ignored.
    appendReadingEntry(stage, { kind: 'divider' })
    expect(stage.reading.entries).toEqual([])

    for (let i = 0; i < MAX_READING_ENTRIES; i++) {
      appendReadingEntry(stage, i === 1 ? { kind: 'divider' } : { kind: 'node', address: `one#n${i}` })
    }
    expect(stage.reading.entries).toHaveLength(MAX_READING_ENTRIES)
    // Duplicate divider collapses with the preceding divider.
    const dupStage = {
      background: '',
      audio: { bgm: null, ambience: {} },
      cg: '',
      tachies: {},
      reading: { mode: 'nvl' as const, entries: [{ kind: 'node' as const, address: 'one#a' }, { kind: 'divider' as const }] },
    }
    appendReadingEntry(dupStage, { kind: 'divider' })
    expect(dupStage.reading.entries).toHaveLength(2)
    // Pushing the 65th item evicts n0 and then strips the newly exposed leading divider.
    appendReadingEntry(stage, { kind: 'node', address: 'one#extra' })
    expect(stage.reading.entries[0]).toEqual({ kind: 'node', address: 'one#n2' })
    expect(stage.reading.entries.at(-1)).toEqual({ kind: 'node', address: 'one#extra' })
  })

  it('applies cross-chapter reading rules even on direct anchor jumps and echoes choices', async () => {
    const compiled = await compileMarkdownProgram({
      id: 'cross-chapter',
      chapters: [
        {
          id: 'ch1',
          content: `---\nreading:\n  mode: nvl\n  surface: paper\n  title: 第一章\n  echoChoice: true\n---\n\n> 开场\n\n- [前往第二章锚点](ch2#mid)\n  \`\`\`yaml\n  id: go-mid\n  \`\`\``,
        },
        {
          id: 'ch2',
          content: '> 被跳过的前言\n\n# 中段 {#mid}\n\n> 第二章继承表面但清屏清标题\n\n- [进入第三章](ch3#start)\n  ```yaml\n  id: go-ch3\n  ```',
        },
        {
          id: 'ch3',
          content: '---\nreading: adv\n---\n\n# 起点 {#start}\n\n> 回到 ADV 模式',
        },
      ],
    })
    expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const program = compiled.program!

    const runtime = createAdvRuntime({ program, now: () => 1 })
    await runtime.start()
    await runtime.next()
    await runtime.choose('go-mid')
    expect(runtime.state.stage.reading).toEqual({
      mode: 'nvl',
      surface: 'paper',
      echoChoice: true,
      entries: [{ kind: 'node', address: 'ch2#node-2' }],
    })

    // Direct go to an anchor inside ch3 clears reading via chapter metadata.
    await runtime.go('ch3#start')
    expect(runtime.state.stage.reading).toBeUndefined()

    // Direct go from ch3 back to ch1#mid applies ch1's chapter metadata.
    await runtime.go('ch1#node-0')
    expect(runtime.state.stage.reading?.mode).toBe('nvl')
    expect(runtime.state.stage.reading?.title).toBe('第一章')
  })

  it('rejects prototype keys, non-readable nodes and invalid choice IDs in snapshots', async () => {
    const program = (await compileMarkdownProgram({
      id: 'snap-check',
      chapters: [{
        id: 'one',
        content: '---\nreading: nvl\n---\n\n> 可读\n\n- [选项](#end)\n  ```yaml\n  id: pick\n  ```',
      }],
    })).program!

    const runtime = createAdvRuntime({ program, now: () => 1 })
    await runtime.start()
    const base = runtime.snapshot()

    const badProto = structuredClone(base)
    badProto.state.stage.reading!.entries = [{ kind: 'node', address: 'constructor#toString' }]
    expect(() => validateRuntimeSnapshot(badProto, program)).toThrow(RuntimeSnapshotError)

    const badChoice = structuredClone(base)
    badChoice.state.stage.reading!.entries = [{ kind: 'choice', address: 'one#node-1', choiceId: 'missing' }]
    expect(() => validateRuntimeSnapshot(badChoice, program)).toThrow(RuntimeSnapshotError)

    const badNodeKind = structuredClone(base)
    badNodeKind.state.stage.reading!.entries = [{ kind: 'node', address: 'one#node-1' }]
    expect(() => validateRuntimeSnapshot(badNodeKind, program)).toThrow(RuntimeSnapshotError)

    const validChoice = structuredClone(base)
    validChoice.state.stage.reading!.entries = [{ kind: 'choice', address: 'one#node-1', choiceId: 'pick' }]
    expect(() => validateRuntimeSnapshot(validChoice, program)).not.toThrow()
  })

  it('derives linear NVL previews accurately and degrades on branches with a warning', async () => {
    const linear = (await compileMarkdownProgram({
      id: 'preview-linear',
      chapters: [{ id: 'one', content: '---\nreading: nvl\n---\n\n> 第一句\n\n> 第二句' }],
    })).program!
    const derivedLinear = derivePresentationState(linear, { chapterId: 'one', nodeId: 'node-1' })
    expect(derivedLinear.stage.reading?.entries).toEqual([
      { kind: 'node', address: 'one#node-0' },
      { kind: 'node', address: 'one#node-1' },
    ])
    expect(derivedLinear.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(false)

    const branched = (await compileMarkdownProgram({
      id: 'preview-branch',
      chapters: [{
        id: 'one',
        content: '---\nreading: nvl\n---\n\n> 起点\n\n- [左](#end-left)\n- [右](#end-right)\n\n# 左 {#end-left}\n\n> 左路\n\n# 右 {#end-right}\n\n> 汇合',
      }],
    })).program!
    const targetNodeId = Object.entries(branched.chapters.one.nodes).find(([, node]) => node.data?.text === '汇合')?.[0]
    expect(targetNodeId).toBeDefined()
    const derivedBranch = derivePresentationState(branched, { chapterId: 'one', nodeId: targetNodeId! })
    expect(derivedBranch.stage.reading?.entries).toEqual([{ kind: 'node', address: `one#${targetNodeId}` }])
    expect(derivedBranch.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(true)
  })

  it('measures 1000-checkpoint NVL snapshot compressed size and restore latency', async () => {
    const lines = Array.from({ length: 1001 }, (_, i) => `> 第 ${i + 1} 句长文本测量`).join('\n\n')
    const program = (await compileMarkdownProgram({
      id: 'nvl-bench-1000',
      chapters: [{ id: 'one', content: `---\nreading: nvl\n---\n\n${lines}` }],
    })).program!

    const runtime = createAdvRuntime({ program, now: () => 1 })
    await runtime.start()
    for (let i = 0; i < 999; i++)
      await runtime.next()

    const snapStart = performance.now()
    const snapshot = runtime.snapshot()
    const raw = JSON.stringify(snapshot)
    const snapMs = performance.now() - snapStart
    const gz = gzipSync(Buffer.from(raw))

    const restoreStart = performance.now()
    const restored = createAdvRuntime({ program, now: () => 1 })
    restored.restore(snapshot)
    const restoreMs = performance.now() - restoreStart

    expect(snapshot.checkpoints.length).toBeGreaterThanOrEqual(999)
    expect(restored.state.stage.reading?.entries).toHaveLength(MAX_READING_ENTRIES)
    expect(gz.byteLength).toBeLessThan(raw.length)
    expect(snapMs).toBeGreaterThanOrEqual(0)
    expect(restoreMs).toBeGreaterThanOrEqual(0)
  })

  it('preserves readingUncertain warning across cached preview scene anchors', async () => {
    const compiled = await compileMarkdownProgram({
      id: 'preview-uncertain-anchor',
      chapters: [{
        id: 'one',
        content: `---\nreading: nvl\n---\n\n> 前置段落\n\n- [去](#after)\n\n  \`\`\`yaml\n  id: go\n  \`\`\`\n\n【演示室，午后，内景】\n\n## 之后 {#after}\n\n> 目标段落`,
      }],
    })
    expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const program = compiled.program!
    const target = { chapterId: 'one', nodeId: 'after' }
    const first = derivePresentationState(program, target)
    const second = derivePresentationState(program, target)
    expect(first.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(true)
    expect(second.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(true)
    expect(second.stage.reading?.entries).toEqual(first.stage.reading?.entries)
  })

  it('keeps deterministic entries when previewing a choice target and stops at terminal boundaries', async () => {
    const linearChoice = (await compileMarkdownProgram({
      id: 'preview-choice-target',
      chapters: [{
        id: 'one',
        content: '---\nreading: nvl\n---\n\n> 第一段\n\n> 第二段\n\n- [继续](#end)\n  ```yaml\n  id: go\n  ```',
      }],
    })).program!
    const choicePreview = derivePresentationState(linearChoice, { chapterId: 'one', nodeId: 'node-2' })
    expect(choicePreview.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(false)
    expect(choicePreview.stage.reading?.entries).toHaveLength(2)

    const terminalBoundary = (await compileMarkdownProgram({
      id: 'preview-end-boundary',
      chapters: [{
        id: 'one',
        content: '---\nreading: nvl\n---\n\n> LEFT\n\n```yaml\ntype: end\n```\n\n> RIGHT',
      }],
    })).program!
    const rightPreview = derivePresentationState(terminalBoundary, { chapterId: 'one', nodeId: 'node-2' })
    expect(rightPreview.diagnostics.some(d => d.code === 'ADV_RUNTIME_PREVIEW_READING_INCOMPLETE')).toBe(true)
    expect(rightPreview.stage.reading?.entries).toEqual([{ kind: 'node', address: 'one#node-2' }])
  })
})
