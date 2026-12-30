import type { MarkdownCompiler } from '@advjs/core/compiler'
import type { AuthoringProgramResult } from '@advjs/core/project'
import type { MarkdownParser } from '@advjs/parser'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createMarkdownCompiler } from '@advjs/core/compiler'
import { compileAuthoringProgram } from '@advjs/core/project'
import { remarkMarkdownParser } from '@advjs/parser'
import { civilization } from '../../plugins/plugin-interactions/src/civilization.ts'
import { starMap } from '../../plugins/plugin-interactions/src/star-map.ts'
import { loadSatoriGear } from './markdown-satorigear.mts'

const base = new URL('../../demo/hamster/', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, base), 'utf8')
const game: {
  requiredPlugins: Record<string, string>
  chapters: { id: string, title: string, nodes: { src: string }[] }[]
} = JSON.parse(read('adv/settings/game.json'))

interface Mode {
  name: string
  compile: typeof compileAuthoringProgram
  session?: MarkdownCompiler
  reset?: boolean
}

async function adapterModes(entry: string): Promise<Mode[]> {
  const candidate = await loadSatoriGear(entry, true)
  const mode = (name: string, parser: MarkdownParser, reset = false): Mode => ({
    name,
    compile: compileAuthoringProgram,
    session: createMarkdownCompiler({ parser }),
    reset,
  })
  // Wrapping Remark disables its isolated-dialogue optimization. Both adapters
  // then parse the same full chapter, including when that chapter is long.
  return [
    mode('Remark full', remarkMarkdownParser, true),
    mode('SatoriGear full', candidate, true),
    mode('Remark chapter', { parse: remarkMarkdownParser.parse }),
    mode('SatoriGear chapter', candidate),
    mode('Remark default', remarkMarkdownParser),
  ]
}

// Load built packages using Node resolution. Workspace tsconfig aliases would
// otherwise make the previous compiler import the current parser.
async function benchmarkModes(previous?: string, candidate?: string) {
  const modes: Mode[] = [
    { name: 'one-shot', compile: compileAuthoringProgram },
    { name: 'session', compile: compileAuthoringProgram, session: createMarkdownCompiler() },
  ]
  if (previous) {
    const url = pathToFileURL(resolve(previous, 'packages/core/dist/project.mjs'))
    const prior: typeof import('@advjs/core/project') = await import(url.href)
    const compiler: typeof import('@advjs/core/compiler') = await import(new URL('compiler.mjs', url).href)
    if (compiler.createMarkdownCompiler)
      modes.unshift({ name: 'previous session', compile: prior.compileAuthoringProgram, session: compiler.createMarkdownCompiler() })
    modes.unshift({ name: 'previous', compile: prior.compileAuthoringProgram })
  }
  if (candidate) {
    const parser = await loadSatoriGear(candidate, false)
    modes.push({ name: 'SatoriGear session', compile: compileAuthoringProgram, session: createMarkdownCompiler({ parser }) })
  }
  return modes
}

async function main() {
  const { values: { long, satorigear }, positionals: [previous, candidate] } = parseArgs({
    allowPositionals: true,
    options: { long: { type: 'boolean' }, satorigear: { type: 'string' } },
  })
  if (satorigear && previous)
    throw new Error('Run --satorigear separately from the historical comparison')
  // Stress editing the middle of one long chapter separately from the real demo.
  const chapters = long
    ? [{
        file: 'adv/chapters/long.adv.md',
        name: '长章',
        content: Array.from({ length: 512 }, (_, i) => `@向导\n第 ${i + 1} 句，今晚能看见流星吗？`).join('\n\n'),
      }]
    : game.chapters.map(chapter => ({
        file: `adv/chapters/${chapter.id}.adv.md`,
        name: chapter.title,
        content: chapter.nodes.map(node => read(`public${node.src}`)).join('\n\n'),
      }))
  const options = { chapters, plugins: [starMap(), civilization()], requiredPlugins: game.requiredPlugins }
  const modes = satorigear ? await adapterModes(satorigear) : await benchmarkModes(previous, candidate)
  const passage = long ? /^(@向导\n第 257 句[^\n]+)/m : /^(@[^\n]+\n[^\n]+)/m
  const samples: number[][] = modes.map(() => [])
  const warmup = 5
  const rounds = 13
  const edits = 3
  let rows = 0
  for (let round = 0; round < warmup + rounds; round++) {
    const elapsed = modes.map(() => 0)
    for (let edit = 0; edit < edits; edit++) {
      const revision = round * edits + edit
      const index = revision % chapters.length
      const { file, content } = chapters[index]
      const override = { file, content: content.replace(passage, `$1（${String(revision).padStart(3, '0')}）`) }
      assert.notEqual(override.content, content)
      const results: AuthoringProgramResult[] = []
      for (let step = 0; step < modes.length; step++) {
        const mode = (revision + step) % modes.length
        const { compile, session, reset } = modes[mode]
        if (reset)
          session!.clear()
        const input = { ...options, override, markdownCompiler: session }
        const start = performance.now()
        results[mode] = await compile(input)
        elapsed[mode] += performance.now() - start
      }
      assert.ok(results[0].program)
      assert.deepEqual(results[0].diagnostics, [])
      for (const [index, { name, session, reset }] of modes.entries()) {
        if (index)
          assert.deepEqual(results[index], results[0], name)
        if (session) {
          const parsed = revision && !reset ? 1 : chapters.length
          assert.deepEqual(session.stats(), { parsed, reused: chapters.length - parsed, cached: chapters.length }, name)
        }
      }
      rows = results[0].rows.length
      chapters[index] = { ...chapters[index], ...override }
    }
    if (round >= warmup)
      elapsed.forEach((time, mode) => samples[mode].push(time / edits))
  }

  const medians = samples.map(times => times.sort((a, b) => a - b)[Math.floor(rounds / 2)])
  process.stdout.write(`${chapters.length} chapters, ${rows} rows, ${(rounds + warmup) * edits} equivalent revisions\n`)
  for (const [index, mode] of modes.entries())
    process.stdout.write(`Median per edit · ${mode.name} ${medians[index].toFixed(3)} ms · ${(medians[0] / medians[index]).toFixed(2)}×\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`)
  process.exitCode = 1
})
