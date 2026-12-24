import { readdir, readFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const packageRoot = resolve(import.meta.dirname, '..')
const NODE_BUILTIN_RE = /^(?:node:|fs$|path$|crypto$|os$|stream$|util$|http$|https$|buffer$|events$|child_process$|worker_threads$|url$)/

async function bundleForBrowser(entryPoint: string) {
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
  })
  const inputs = Object.keys(result.metafile.inputs)
  const externalImports = Object.values(result.metafile.outputs)
    .flatMap(output => output.imports.filter(item => item.external).map(item => item.path))
  return { result, inputs, externalImports }
}

async function collectSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const results: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory())
      results.push(...await collectSourceFiles(full))
    else if (entry.isFile() && /\.(?:ts|mts|cts)$/.test(entry.name))
      results.push(full)
  }
  return results
}

function extractModuleSpecifiers(fileName: string, sourceText: string): string[] {
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true)
  const specifiers: string[] = []
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier))
      specifiers.push(node.moduleSpecifier.text)
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier))
      specifiers.push(node.moduleSpecifier.text)
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression))
      specifiers.push(node.moduleReference.expression.text)
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0]!))
      specifiers.push(node.arguments[0]!.text)
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal))
      specifiers.push(node.argument.literal.text)
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return specifiers
}

describe('@advjs/agent package boundary', () => {
  it('remains a private workspace package with explicit BYOK access', async () => {
    const packageJson = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'))

    expect(packageJson.private).toBe(true)
    expect(packageJson.publishConfig).toBeUndefined()
    expect(packageJson.exports['./byok-dev']).toBeDefined()
  })

  it('bundles the public production entry for browsers without Node built-ins, evaluation runtime, creative-team DAG, or BYOK code (N2/P6)', async () => {
    const { result, inputs, externalImports } = await bundleForBrowser(resolve(packageRoot, 'src/index.ts'))

    expect(result.errors).toEqual([])
    expect(externalImports.filter(specifier => NODE_BUILTIN_RE.test(specifier))).toEqual([])
    expect(inputs.filter(file => /(?:^|\/)src\/(?:evaluation|byok-dev|creative-team)\/|^node:|byok/i.test(file))).toEqual([])
    expect(inputs.some(file => /(?:^|\/)src\/verifier\//.test(file))).toBe(true)
    expect(inputs.some(file => /(?:^|\/)src\/media\//.test(file))).toBe(true)
  })

  it('bundles the public verifier entry without Node built-ins, evaluation, BYOK, or CreativeTeamRun runtime imports (N2)', async () => {
    const { result, inputs, externalImports } = await bundleForBrowser(resolve(packageRoot, 'src/verifier/index.ts'))

    expect(result.errors).toEqual([])
    expect(externalImports.filter(specifier => NODE_BUILTIN_RE.test(specifier))).toEqual([])
    expect(inputs.filter(file => /(?:^|\/)src\/(?:evaluation|byok-dev|creative-team)\/|^node:|byok/i.test(file))).toEqual([])
  })

  it('bundles the public media entry without Node built-ins, evaluation, BYOK, or CreativeTeamRun runtime imports (P5)', async () => {
    const { result, inputs, externalImports } = await bundleForBrowser(resolve(packageRoot, 'src/media/index.ts'))

    expect(result.errors).toEqual([])
    expect(externalImports.filter(specifier => NODE_BUILTIN_RE.test(specifier))).toEqual([])
    expect(inputs.filter(file => /(?:^|\/)src\/(?:evaluation|byok-dev|creative-team)\/|^node:|byok/i.test(file))).toEqual([])
    expect(inputs.some(file => /(?:^|\/)src\/media\//.test(file))).toBe(true)

    // Recursive TypeScript AST check ensures erased type-only, dynamic, and bare Node built-in imports cannot sneak in.
    const mediaFiles = await collectSourceFiles(resolve(packageRoot, 'src/media'))
    for (const file of mediaFiles) {
      const source = await readFile(file, 'utf8')
      const specifiers = extractModuleSpecifiers(file, source)
      for (const spec of specifiers) {
        expect(isBuiltin(spec), `${file} must not import Node built-in "${spec}"`).toBe(false)
        expect(spec, `${file} must not import forbidden module "${spec}"`).not.toMatch(/(?:^|\/)(?:creative-team|evaluation|byok-dev)(?:\/|$)/)
      }
    }
  })
})
