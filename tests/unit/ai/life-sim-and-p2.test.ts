import type { StoryLocale } from '../../../packages/ai/src'
import type { StreamChatOptions } from '../../../packages/ai/src/chat'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lifeSim, mortalityProbability } from '../../../docs/.vitepress/theme/components/home/ai/modes/life-sim'
import {
  appendContinueChoice,
  appendFreeChoice,
  buildStoryZip,
  createContinuationMode,
  createStorySession,
  prepareContinuationSeed,
  prepareExportableProject,
  sanitizeFreeInput,
  seededRandom,
} from '../../../packages/ai/src'
import { compileProject } from '../../../packages/core/src/project/compile'
import { createAdvRuntime } from '../../../packages/core/src/runtime/headless'

const lifeSeedRoot = join(import.meta.dirname, '../../../docs/.vitepress/theme/components/home/ai/seeds/life-sim')
const lifeSampleRoot = join(import.meta.dirname, '../../../docs/.vitepress/theme/components/home/ai/samples/life-sim')
const tramSeedRoot = join(import.meta.dirname, '../../../docs/.vitepress/theme/components/home/ai/seeds/endless-tram')

function readTree(root: string): Record<string, string> {
  const files: Record<string, string> = {}
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile())
      continue
    const path = relative(root, join(entry.parentPath, entry.name))
    files[path] = readFileSync(join(root, path), 'utf8')
  }
  return files
}

function readLifeSeed(locale: StoryLocale) {
  const all = readTree(join(lifeSeedRoot, locale))
  const { 'fallback.adv.md': fallback, 'fallback-last.adv.md': fallbackLast, ...files } = all
  return { files, fallback, fallbackLast }
}

function readTramSeed(locale: StoryLocale) {
  const all = readTree(join(tramSeedRoot, locale))
  const { 'fallback.adv.md': fallback, ...files } = all
  return { files, fallback }
}

function scripted(...replies: string[]) {
  const requests: StreamChatOptions[] = []
  async function* stream(options: StreamChatOptions) {
    requests.push(options)
    const reply = replies.shift()
    if (reply === undefined)
      throw new Error('No scripted reply left')
    for (let i = 0; i < reply.length; i += 10)
      yield reply.slice(i, i + 10)
  }
  return { stream, requests }
}

describe('free input and source linking', () => {
  it('sanitizes whitespace, newlines, and max code points', () => {
    expect(sanitizeFreeInput('  爬上\n窗台   看星星\r\n  ', 6)).toBe('爬上 窗台')
    expect(sanitizeFreeInput('a[b](c)*d*', 50)).toBe('a[b](c)*d*')
  })

  it('appends free input to empty birth chapters and existing choice lists', () => {
    const birth = '## Birth {#start}\n\n> Morning light.\n'
    const linkedBirth = appendFreeChoice(birth, [], [], 'By the [river] (north)', 'y1#y1')
    expect(linkedBirth).toContain('- [By the \\[river\\] \\(north\\)](y1#y1)')

    const withChoices = '## Stop {#s1}\n\n> Doors open.\n\n- Stay\n- Leave\n'
    const linked = appendFreeChoice(withChoices, ['Stay', 'Leave'], ['unwritten#unwritten', 'unwritten#unwritten'], 'Climb the hill', 's2#s2')
    expect(linked).toContain('- [Stay](unwritten#unwritten)')
    expect(linked).toContain('- [Leave](unwritten#unwritten)')
    expect(linked).toContain('- [Climb the hill](s2#s2)')

    const continued = appendContinueChoice(birth, 'Next year', 'y2#y2')
    expect(continued).toContain('- [Next year](y2#y2)')
  })
})

describe('life-sim deterministic mortality and seeds', () => {
  it('produces reproducible seeded random floats and expected mortality bounds', () => {
    expect(seededRandom(42, 70)).toBe(seededRandom(42, 70))
    expect(seededRandom(42, 70)).not.toBe(seededRandom(43, 70))
    expect(mortalityProbability(30, 8)).toBe(0)
    expect(mortalityProbability(30, 0)).toBe(1)
    expect(mortalityProbability(100, 8)).toBe(1)
    expect(mortalityProbability(75, 4)).toBeGreaterThan(0)
    expect(mortalityProbability(75, 4)).toBeLessThan(1)
  })

  for (const locale of ['zh', 'en'] as const) {
    it(`compiles ${locale} life-sim seed and offline sample with zero errors`, async () => {
      const seed = readLifeSeed(locale)
      const { stream } = scripted()
      const session = createStorySession({
        mode: lifeSim,
        locale,
        projectId: `life-sim-seed-${locale}`,
        seedFiles: seed.files,
        fallback: seed.fallback,
        fallbackLast: seed.fallbackLast,
        seed: 12345,
        chat: { baseURL: 'https://example.test/v1', apiKey: 'test', model: 'm' },
        compile: compileProject,
        stream,
      })
      const started = await session.start()
      expect(started.program.entry).toEqual({ chapterId: 'birth', nodeId: 'start' })
      expect(started.program.chapters.unwritten.nodes.unwritten.kind).toBe('anchor')

      const sampleFiles = readTree(join(lifeSampleRoot, locale))
      const sampleResult = await compileProject({ id: `life-sim-sample-${locale}`, files: sampleFiles })
      const errors = sampleResult.diagnostics.filter(d => d.severity === 'error')
      expect(errors).toEqual([])
      expect(sampleResult.project.program?.chapters.y68).toBeDefined()
    })
  }

  it('rejects choices on the final segment and uses fallbackLast after two failures', async () => {
    const seed = readLifeSeed('en')
    const badWithChoices = `---
plotSummary: One last afternoon.
---

## Last Afternoon

> You rest by the window.

- Keep going
- Turn back
`
    const { stream, requests } = scripted(badWithChoices, badWithChoices)
    const session = createStorySession({
      mode: lifeSim,
      locale: 'en',
      projectId: 'life-sim-final-test',
      seedFiles: seed.files,
      fallback: seed.fallback,
      fallbackLast: seed.fallbackLast,
      seed: 99,
      chat: { baseURL: 'https://example.test/v1', apiKey: 'test', model: 'm' },
      compile: compileProject,
      stream,
    })
    await session.start()

    const birthAction = { kind: 'free', chapterId: 'birth', text: 'A harbor town in autumn' } as const
    const finalSegment = await session.generate(birthAction, { age: 0, alive: true, health: 0, wealth: 5, mood: 7, bonds: [], traits: [] })
    expect(requests[0].messages[1].content).toContain('<player-free-input>A harbor town in autumn</player-free-input>')
    expect(requests[0].messages[1].content).toContain('do NOT write any choices')
    expect(finalSegment.last).toBe(true)
    expect(finalSegment.fallback).toBe(true)
    expect(finalSegment.problems.some(p => p.code === 'segment/choices-forbidden')).toBe(true)

    const accepted = await session.accept(finalSegment, birthAction)
    expect(accepted.program.chapters.y1).toBeDefined()
  })
})

describe('life-sim continuation, forkAt, rewriteLast, exportRun, restoreRun, and ZIP', () => {
  it('supports free input, branchless continue, rewrite, parallel life fork, and restore', async () => {
    const seed = readLifeSeed('zh')
    const y1 = `---\nplotSummary: 你在海边小城度过了第一年。\n---\n\n## 海边的风\n\n> 窗外有海浪轻轻拍打石阶的声音。\n`
    const y2 = `---\nplotSummary: 第二年你在院子里学会了看云。\n---\n\n## 院子里的云\n\n> 抬头就能看见一整片白。\n\n- 继续看云\n- 进屋喝水\n`
    const y2Rewrite = `---\nplotSummary: 第二年你捡到了一枚白色贝壳。\n---\n\n## 白色贝壳\n\n> 贝壳里面好像还留着一点潮声。\n\n- 把它放在窗台\n- 送给邻居\n`
    const y1Fork = `---\nplotSummary: 新的第一年从雪山脚下开始。\n---\n\n## 雪山脚下\n\n> 屋檐挂着一排透明的冰柱。\n`

    const { stream } = scripted(y1, y2, y2Rewrite, y1Fork)
    const session = createStorySession({
      mode: lifeSim,
      locale: 'zh',
      projectId: 'life-p2-test',
      seedFiles: seed.files,
      fallback: seed.fallback,
      fallbackLast: seed.fallbackLast,
      seed: 7,
      chat: { baseURL: 'https://example.test/v1', apiKey: 'secret-never-exported', model: 'm' },
      compile: compileProject,
      stream,
    })
    await session.start()

    const birthAction = { kind: 'free', chapterId: 'birth', text: '靠海的小镇' } as const
    const s1 = await session.generate(birthAction, { age: 0, alive: true, health: 8, wealth: 5, mood: 7, bonds: [], traits: [] })
    const a1 = await session.accept(s1, birthAction)
    expect(a1.program.chapters.birth.nodes).toBeDefined()

    const c2 = { kind: 'continue', chapterId: 'y1' } as const
    const s2 = await session.generate(c2, a1.variables)
    await session.accept(s2, c2)
    expect(session.segments).toHaveLength(2)

    // Rewrite last segment (y2)
    const rewritten = await session.rewriteLast()
    expect(rewritten.title).toBe('白色贝壳')
    await session.replaceLast(rewritten)
    expect(session.segments.at(-1)?.title).toBe('白色贝壳')

    // Export and restore into a fresh session (without secrets)
    const exported = session.exportRun()
    expect(JSON.stringify(exported)).not.toContain('secret-never-exported')

    const restoredSession = createStorySession({
      mode: lifeSim,
      locale: 'zh',
      projectId: 'life-p2-test',
      seedFiles: seed.files,
      fallback: seed.fallback,
      fallbackLast: seed.fallbackLast,
      chat: { baseURL: 'https://example.test/v1', apiKey: 'none', model: 'm' },
      compile: compileProject,
      stream,
    })
    await restoredSession.restoreRun(exported)
    expect(restoredSession.segments).toHaveLength(2)
    expect(restoredSession.segments[1].title).toBe('白色贝壳')

    // Parallel life: fork back to before y1
    const forked = await restoredSession.forkAt(0)
    expect(restoredSession.segments).toHaveLength(0)
    expect(forked.program.chapters.y1).toBeUndefined()
    expect(forked.program.chapters.y2).toBeUndefined()
    expect(restoredSession.files['adv/chapters/birth/01-birth.adv.md']).not.toContain('y1#y1')

    const s1Alt = await restoredSession.generate(birthAction, { age: 0, alive: true, health: 8, wealth: 5, mood: 7, bonds: [], traits: [] })
    expect(s1Alt.title).toBe('雪山脚下')
  })

  it('builds a valid ZIP archive with UTF-8 entries and excludes secret files', async () => {
    const tram = readTramSeed('zh')
    const prepared = prepareExportableProject({
      ...tram.files,
      '.env.local': 'DEEPSEEK_API_KEY=should-strip',
      'secrets/api-key.txt': 'nope',
    }, { title: '无尽列车', locale: 'zh' })

    expect(prepared['.env.local']).toBeUndefined()
    expect(prepared['secrets/api-key.txt']).toBeUndefined()
    expect(prepared['README.md']).toContain('npx adv check')

    const compiled = await compileProject({ id: 'zip-check', files: prepared })
    expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([])

    const zip = buildStoryZip(prepared, 'endless-tram')
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    // Local file header signature: PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034B50)
    // EOCD signature at tail: PK\x05\x06
    expect(view.getUint32(zip.byteLength - 22, true)).toBe(0x06054B50)
    const entryCount = view.getUint16(zip.byteLength - 12, true)
    expect(entryCount).toBe(Object.keys(prepared).length)
    expect(new TextDecoder().decode(zip)).not.toContain('should-strip')
  })

  it('prepares a hand-written story for AI continuation', async () => {
    const tram = readTramSeed('en')
    const seed = prepareContinuationSeed(tram.files, 'en')
    const mode = createContinuationMode({ id: 'sample', files: seed.files })
    expect(mode.id).toBe('continuation:sample')
    const result = await compileProject({ id: 'cont-check', files: seed.files })
    expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([])
  })

  it('preserves indented YAML actions on the last choice when appending free input', async () => {
    const source = [
      '## Test {#t1}',
      '',
      '> Choose carefully.',
      '',
      '- First choice',
      '- Second choice',
      '',
      '  ```yaml',
      '  actions:',
      '    - type: variables/increment',
      '      key: mood',
      '      by: 1',
      '  ```',
      '',
    ].join('\n')
    const updated = appendFreeChoice(source, ['First choice', 'Second choice'], ['next#a', 'next#b'], 'Custom move', 'next#c')
    // Free choice must appear after the fenced YAML block, not before it.
    expect(updated.indexOf('[Custom move](next#c)')).toBeGreaterThan(updated.indexOf('```yaml'))
    const compiled = await compileProject({
      id: 'free-choice-yaml',
      files: {
        'adv.config.json': '{"format":"adv-md","root":"./adv"}',
        'adv/settings/game.json': JSON.stringify({ title: 'T', entryChapterId: 't1', variables: { mood: 5 } }),
        'adv/chapters/t1/01.adv.md': updated,
        'adv/chapters/next/01.adv.md': '## A {#a}\n\n> A\n\n## B {#b}\n\n> B\n\n## C {#c}\n\n> C\n',
      },
    })
    const ch = compiled.project.program?.chapters.t1
    const choiceNode = ch?.order.map(id => ch.nodes[id]).find(node => node?.kind === 'choices')
    const opts = choiceNode?.data?.options as Array<{ label: string, actions?: unknown[] }>
    expect(opts).toHaveLength(3)
    expect(opts[1].label).toBe('Second choice')
    expect(opts[1].actions?.length).toBe(1)
    expect(opts[2].label).toBe('Custom move')
    expect(opts[2].actions?.length ?? 0).toBe(0)
  })

  it('materializes host-owned variables in exported projects', async () => {
    const rawFiles = {
      'adv.config.json': '{"format":"adv-md","root":"./adv"}',
      'adv/settings/game.json': JSON.stringify({ title: 'Export Life', entryChapterId: 'y1', variables: { age: 0, alive: true } }),
      'adv/chapters/y1/01.adv.md': '## Sea Wind {#y1}\n\n> You hear waves.\n\n- [Next](y2#y2)\n',
      'adv/chapters/y2/01.adv.md': '## Quiet Yard {#y2}\n\n> Sunlight moves.\n',
    }
    const prepared = prepareExportableProject(rawFiles, {
      title: 'Export Life',
      locale: 'en',
      segments: [
        { path: 'adv/chapters/y1/01.adv.md', variables: { age: 1, alive: true } },
        { path: 'adv/chapters/y2/01.adv.md', variables: { age: 2, alive: false } },
      ],
      hostVariableKeys: ['age', 'alive'],
    })
    expect(prepared['adv/chapters/y1/01.adv.md']).toContain('type: actions')
    expect(prepared['adv/chapters/y1/01.adv.md']).toContain('key: "age"')
    expect(prepared['adv/chapters/y2/01.adv.md']).toContain('value: false')
    const compiled = await compileProject({ id: 'export-host-vars', files: prepared })
    expect(compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([])

    const runtime = createAdvRuntime({
      program: compiled.project.program!,
      initialVariables: compiled.project.game.variables ?? {},
    })
    runtime.start()
    expect(runtime.state.variables.age).toBe(1)
    expect(runtime.state.variables.alive).toBe(true)
    while (runtime.state.status !== 'waiting-choice')
      runtime.next()
    const currentNode = compiled.project.program!.chapters[runtime.state.cursor.chapterId].nodes[runtime.state.cursor.nodeId]
    const nextOption = (currentNode.data?.options as Array<{ id: string }>)[0]
    runtime.choose(nextOption.id)
    expect(runtime.state.variables.age).toBe(2)
    expect(runtime.state.variables.alive).toBe(false)
  })
})
