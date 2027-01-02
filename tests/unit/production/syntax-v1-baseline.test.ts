import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createAdvRuntime } from '@advjs/runtime'
import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram, createMarkdownCompiler } from '../../../packages/core/src/compiler'

const rootDir = resolve(import.meta.dirname, '../../..')

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(rootDir, relativePath), 'utf8')
}

describe('syntax: 1 baseline compatibility', () => {
  it('keeps hello and ending on schemaVersion 2 with plain inline text and compiles full starter with NVL letter route on schemaVersion 3', async () => {
    const hello = readRepoFile('demo/starter/public/md/chapters/hello.adv.md')
    const letter = readRepoFile('demo/starter/public/md/chapters/letter.adv.md')
    const ending = readRepoFile('demo/starter/public/md/chapters/ending.adv.md')

    const v1Only = await compileMarkdownProgram({
      id: 'starter-syntax-v1-baseline',
      chapters: [
        { id: 'hello', title: '你好，ADV.JS', content: hello },
        { id: 'letter', title: '窗边的来信', content: '# 窗边 {#window}\n\n> 占位来信' },
        { id: 'ending', title: '结尾', content: ending },
      ],
    })
    expect(v1Only.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    const v1Program = v1Only.program!
    expect(v1Program.schemaVersion).toBe(2)

    const narrationNodes = Object.values(v1Program.chapters.hello.nodes).filter(node => node.kind === 'narration')
    const codeLine = narrationNodes.find(node => typeof node.data?.text === 'string' && node.data.text.includes('.adv.md'))
    expect(codeLine).toBeDefined()
    expect(codeLine?.data?.text).toContain('.adv.md')
    expect(codeLine?.data?.marks).toBeUndefined()
    expect(codeLine?.data?.cues).toBeUndefined()

    const source = {
      id: 'starter-full-nvl',
      chapters: [
        { id: 'hello', title: '你好，ADV.JS', content: hello },
        { id: 'letter', title: '窗边的来信', content: letter },
        { id: 'ending', title: '结尾', content: ending },
      ],
    }

    const oneShot = await compileMarkdownProgram(source)
    const session = createMarkdownCompiler()
    const compiled = await session.compile(source)

    expect(oneShot.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(compiled.program).toEqual(oneShot.program)

    const program = oneShot.program!
    expect(program.schemaVersion).toBe(3)

    const runtime = createAdvRuntime({ program, now: () => 1 })
    await runtime.start()
    await runtime.next()
    const snap = runtime.snapshot()
    expect(snap.program.hash).toBe(program.hash)

    const restored = createAdvRuntime({ program, now: () => 1 })
    const result = restored.restore(snap)
    expect(result.state.cursor).toEqual(runtime.state.cursor)
    expect(result.state.stage).toEqual(runtime.state.stage)
  })

  it('keeps last-tram and murder-mystery thematicBreak chapters on schemaVersion 2 without extra nodes', async () => {
    const tram = [
      readRepoFile('demo/shared-stories/stories/last-tram/adv/chapters/tram/01-depart.adv.md'),
      readRepoFile('demo/shared-stories/stories/last-tram/adv/chapters/tram/02-bookshop.adv.md'),
    ].join('\n\n')
    const clock = [
      readRepoFile('demo/shared-stories/stories/last-tram/adv/chapters/clock/01-clock.adv.md'),
      readRepoFile('demo/shared-stories/stories/last-tram/adv/chapters/clock/02-terminus.adv.md'),
    ].join('\n\n')
    const mystery = readRepoFile('examples/ai-contest/murder-mystery/adv/chapters/02-investigation.adv.md')
    expect(mystery).toContain('\n---\n')

    const source = {
      id: 'legacy-thematic-break-baseline',
      chapters: [
        { id: 'tram', content: tram },
        { id: 'clock', content: clock },
        { id: 'investigation', content: mystery },
      ],
    }

    const result = await compileMarkdownProgram(source)
    const session = createMarkdownCompiler()
    const sessionResult = await session.compile(source)
    expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([])
    expect(sessionResult.program).toEqual(result.program)

    const program = result.program!
    expect(program.schemaVersion).toBe(2)

    const investigationNodes = Object.values(program.chapters.investigation.nodes)
    expect(investigationNodes.some(node => node.kind === 'effects' && Array.isArray(node.data?.operations) && node.data.operations.some(op => op && typeof op === 'object' && 'type' in op && op.type === 'reading'))).toBe(false)
    for (const node of investigationNodes) {
      expect(node.data?.marks).toBeUndefined()
      expect(node.data?.cues).toBeUndefined()
    }
  })
})
