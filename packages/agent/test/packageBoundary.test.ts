import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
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

describe('@advjs/agent package boundary', () => {
  it('remains a private workspace package with explicit BYOK access', async () => {
    const packageJson = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'))

    expect(packageJson.private).toBe(true)
    expect(packageJson.publishConfig).toBeUndefined()
    expect(packageJson.exports['./byok-dev']).toBeDefined()
  })

  it('bundles the public production entry for browsers without Node built-ins, evaluation runtime, or BYOK code (N2)', async () => {
    const { result, inputs, externalImports } = await bundleForBrowser(resolve(packageRoot, 'src/index.ts'))

    expect(result.errors).toEqual([])
    expect(externalImports.filter(specifier => NODE_BUILTIN_RE.test(specifier))).toEqual([])
    expect(inputs.filter(file => /(?:^|\/)src\/(?:evaluation|byok-dev)\/|^node:|byok/i.test(file))).toEqual([])
    expect(inputs.some(file => /(?:^|\/)src\/verifier\//.test(file))).toBe(true)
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

    // Source-level check ensures erased TypeScript-only imports also cannot recouple media to legacy modules.
    const mediaDir = resolve(packageRoot, 'src/media')
    const mediaFiles = (await readdir(mediaDir)).filter(file => file.endsWith('.ts'))
    for (const file of mediaFiles) {
      const source = await readFile(resolve(mediaDir, file), 'utf8')
      expect(source, `${file} must not import from creative-team, evaluation, or byok-dev`).not.toMatch(/from\s+['"][^'"]*(?:creative-team|evaluation|byok-dev)/)
      expect(source, `${file} must not import Node built-ins`).not.toMatch(/from\s+['"]node:/)
    }
  })
})
