import type { MarkdownProgramSource } from '@advjs/core/compiler'
import type { AdvAst } from '@advjs/types'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { compileMarkdownProgram, createMarkdownCompiler, migrateMarkdownSnapshotLineEndings } from '@advjs/core/compiler'
import { prepareMarkdownVoiceIdentities } from '@advjs/core/project'
import { createAdvRuntime } from '@advjs/core/runtime'
import { normalizeMarkdownSource, parseAst, stringifyDialogue } from '@advjs/parser'
import { loadSatoriGear } from './markdown-satorigear.mts'

const variants = {
  LF: (text: string) => text,
  CRLF: (text: string) => text.replaceAll('\n', '\r\n'),
  mixed(text: string) {
    let index = 0
    return text.replaceAll('\n', () => ++index % 2 ? '\r\n' : '\n')
  },
  BOM: (text: string) => `\uFEFF${text}`,
}

// Moving a passage changes offsets. The surrounding chapter supplies definitions.
function spokenContent(node: AdvAst.Item) {
  if (node.type === 'narration')
    return [node.type, node.lineId, node.children]
  if (node.type === 'dialog') {
    return [node.type, node.lineId, node.character, node.children.map(child =>
      child.type === 'glossaryReference' ? [child.type, child.value, child.identifier] : [child.type, child.value])]
  }
  return node.type
}

async function checkVoiceEdits(file: string, content: string) {
  // A bare CR followed immediately by LF would merge two original lines.
  let line = 0
  const endings = ['\n', '\r', '\r\n']
  const raw = `\uFEFF${content.replaceAll('\n', () => endings[line++ % endings.length])}`
  assert.equal(normalizeMarkdownSource(raw), content, file)
  const { files, assigned, retained } = await prepareMarkdownVoiceIdentities({ [file]: raw })
  const inserted = new Set(assigned.map(edit => edit.lineId))
  const restored = files[file].replace(/ \{#(line_[\w-]+)\}/gu, (marker, id: string) => inserted.has(id) ? '' : marker)
  assert.equal(restored, raw, file)
  const repeated = await prepareMarkdownVoiceIdentities(files)
  assert.deepEqual(repeated.files, files, file)
  assert.equal(repeated.assigned.length, 0, file)
  return { assigned: assigned.length, retained }
}

async function main() {
  // Use Node's package resolution so a historical compiler loads its own parser,
  // even if the current checkout's tsconfig aliases point to newer sources.
  const root = resolve(import.meta.dirname, '../..')
  const { values: { diff, satorigear }, positionals: [previous] } = parseArgs({
    allowPositionals: true,
    options: { diff: { type: 'boolean' }, satorigear: { type: 'string' } },
  })
  if (satorigear && (diff || previous))
    throw new Error('Run --satorigear separately from the historical comparison')
  const adapter = satorigear ? await loadSatoriGear(satorigear, true) : undefined
  if (diff && !previous)
    throw new Error('Pass the path to a built reference checkout with --diff')
  const reference = resolve(previous ?? root)
  const artifact = (path: string) => pathToFileURL(resolve(reference, 'packages', path)).href
  const priorCompiler: typeof import('@advjs/core/compiler') = await import(artifact('core/dist/compiler.mjs'))
  const priorRuntime: typeof import('@advjs/core/runtime') = await import(artifact('core/dist/runtime.mjs'))
  const priorParser: typeof import('@advjs/parser') = await import(artifact('parser/dist/index.mjs'))

  const totals = new Map<string, { direct: number, migrated: number }>()
  const files = execFileSync('git', ['ls-files', '-z', '--', '*.adv.md'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
  const read = (file: string) => normalizeMarkdownSource(readFileSync(resolve(root, file), 'utf8'))

  // An intentional grammar change can alter the AST and the program. Report
  // these separately from the strict, same-semantics snapshot checks below.
  if (diff) {
    const ast: string[] = []
    const compilation: string[] = []
    for (const file of files) {
      const content = read(file)
      const source = { id: 'test', chapters: [{ id: 'one', content }] }
      if (!isDeepStrictEqual(await parseAst(content), await priorParser.parseAst(content)))
        ast.push(file)
      if (!isDeepStrictEqual(await compileMarkdownProgram(source), await priorCompiler.compileMarkdownProgram(source)))
        compilation.push(file)
    }
    process.stdout.write(`${JSON.stringify({ files: files.length, ast, compilation }, null, 2)}\n`)
    return
  }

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
      if (adapter) {
        // Parse every variant anew, including original BOM and CRLF offsets.
        for (const { content } of input.chapters)
          assert.deepEqual(await parseAst(content, input.glossary, adapter), await parseAst(content, input.glossary), context)
        assert.deepEqual(await createMarkdownCompiler({ parser: adapter }).compile(input), expected, context)
      }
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

  const passages = { dialog: 0, narration: 0 }
  const identities = { assigned: 0, retained: 0 }
  for (const file of files) {
    const content = read(file)
    const ast = await parseAst(content)
    assert.deepEqual(ast, await priorParser.parseAst(content), file)
    for (const node of ast.children) {
      if (node.type !== 'dialog' && node.type !== 'narration')
        continue
      const written = await parseAst(stringifyDialogue(node), '', adapter)
      assert.deepEqual(written.children.map(spokenContent), [spokenContent(node)], `${file} line ${node.position?.start.line}`)
      passages[node.type]++
    }
    const edits = await checkVoiceEdits(file, content)
    identities.assigned += edits.assigned
    identities.retained += edits.retained
    await check(file, { id: 'test', chapters: [{ id: 'one', content }] })
  }
  assert.equal(identities.assigned + identities.retained, passages.dialog + passages.narration)

  const template = 'packages/advjs/template/adv'
  const chapters = files.filter(file => file.startsWith(`${template}/chapters/`))
  assert.ok(chapters.length, 'Expected the bundled Markdown project template')
  await check('starter', {
    id: 'starter',
    chapters: chapters.map(file => ({ id: basename(file, '.adv.md'), sourcePath: file, content: read(file) })),
    glossary: read(`${template}/glossary.md`),
  })
  process.stdout.write(`${files.length} scripts + ${chapters.length}-chapter template · ${reference === root ? 'current build' : reference}\n`)
  if (adapter)
    process.stdout.write(`SatoriGear with breaks · ${files.length * Object.keys(variants).length} script variants + template matched Remark\n`)
  process.stdout.write(`${passages.dialog} dialogues + ${passages.narration} narrations round-tripped\n`)
  process.stdout.write(`${identities.assigned} voice IDs added in memory, ${identities.retained} retained, source verified\n`)
  process.stdout.write(`${JSON.stringify(Object.fromEntries(totals), null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`)
  process.exitCode = 1
})
