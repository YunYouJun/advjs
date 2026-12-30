import type { MarkdownProgramSource } from '@advjs/core/compiler'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { compileMarkdownProgram, createMarkdownCompiler, migrateMarkdownSnapshotLineEndings } from '@advjs/core/compiler'
import { createAdvRuntime } from '@advjs/core/runtime'
import { normalizeMarkdownSource, parseAst } from '@advjs/parser'

const variants = {
  LF: (text: string) => text,
  CRLF: (text: string) => text.replaceAll('\n', '\r\n'),
  mixed(text: string) {
    let index = 0
    return text.replaceAll('\n', () => ++index % 2 ? '\r\n' : '\n')
  },
  BOM: (text: string) => `\uFEFF${text}`,
}

async function main() {
  // Use Node's package resolution so a historical compiler loads its own parser,
  // even if the current checkout's tsconfig aliases point to newer sources.
  const root = resolve(import.meta.dirname, '../..')
  const reference = resolve(process.argv[2] ?? root)
  const artifact = (path: string) => pathToFileURL(resolve(reference, 'packages', path)).href
  const priorCompiler: typeof import('@advjs/core/compiler') = await import(artifact('core/dist/compiler.mjs'))
  const priorRuntime: typeof import('@advjs/core/runtime') = await import(artifact('core/dist/runtime.mjs'))
  const priorParser: typeof import('@advjs/parser') = await import(artifact('parser/dist/index.mjs'))

  const totals = new Map<string, { direct: number, migrated: number }>()
  const files = execFileSync('git', ['ls-files', '-z', '--', '*.adv.md'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
  const read = (file: string) => normalizeMarkdownSource(readFileSync(resolve(root, file), 'utf8'))

  async function check(name: string, source: MarkdownProgramSource) {
    const expected = await priorCompiler.compileMarkdownProgram(source)
    const canonical = await compileMarkdownProgram(source)
    assert.deepEqual(canonical, expected, name)
    const session = createMarkdownCompiler()
    for (const [kind, convert] of Object.entries(variants)) {
      const input = {
        ...source,
        chapters: source.chapters.map(chapter => ({ ...chapter, content: convert(chapter.content) })),
        glossary: source.glossary && convert(source.glossary),
      }
      const context = `${name} (${kind})`
      const current = await session.compile(input)
      assert.deepEqual(current, expected, context)
      if (kind !== 'LF')
        assert.deepEqual(await compileMarkdownProgram(input), expected, context)
      assert.equal(session.stats().parsed, kind === 'LF' ? input.chapters.length : 0, context)
      const prior = kind === 'LF' ? expected : await priorCompiler.compileMarkdownProgram(input)
      if (!prior.program && !current.program)
        continue
      assert.ok(prior.program && current.program && canonical.program, context)
      // A standalone story in the corpus reads this project-level variable.
      const initialVariables = source.id === 'test' ? { affection: 0 } : undefined
      const old = priorRuntime.createAdvRuntime({ program: prior.program, initialVariables, now: () => 1 })
      await old.start()
      const saved = old.snapshot()
      // Restore the source variant against the LF program shared by all checkouts.
      const runtime = createAdvRuntime({ program: canonical.program })
      const counts = totals.get(kind) ?? { direct: 0, migrated: 0 }
      if (prior.program.hash === current.program.hash) {
        runtime.restore(saved)
        counts.direct++
      }
      else {
        assert.throws(() => runtime.restore(saved), { code: 'ADV_RUNTIME_SNAPSHOT_MISMATCH' }, context)
        const migrated = await migrateMarkdownSnapshotLineEndings(saved, prior.program, current.program)
        assert.deepEqual(migrated, { ...saved, program: { ...saved.program, hash: current.program.hash } }, context)
        runtime.restore(migrated)
        counts.migrated++
      }
      assert.deepEqual(runtime.state, saved.state, context)
      totals.set(kind, counts)
    }
  }

  for (const file of files) {
    const content = read(file)
    assert.deepEqual(await parseAst(content), await priorParser.parseAst(content), file)
    await check(file, { id: 'test', chapters: [{ id: 'one', content }] })
  }

  const template = 'packages/advjs/template/adv'
  const chapters = files.filter(file => file.startsWith(`${template}/chapters/`))
  assert.ok(chapters.length, 'Expected the bundled Markdown project template')
  await check('starter', {
    id: 'starter',
    chapters: chapters.map(file => ({ id: basename(file, '.adv.md'), sourcePath: file, content: read(file) })),
    glossary: read(`${template}/glossary.md`),
  })
  process.stdout.write(`${files.length} scripts + ${chapters.length}-chapter template · ${reference === root ? 'current build' : reference}\n`)
  process.stdout.write(`${JSON.stringify(Object.fromEntries(totals), null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`)
  process.exitCode = 1
})
