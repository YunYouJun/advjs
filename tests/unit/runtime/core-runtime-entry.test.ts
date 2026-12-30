import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { createAdvRuntime } from '../../../packages/core/src/runtime/headless'

const execFileAsync = promisify(execFile)
const require = createRequire(import.meta.url)

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '')
}

function collectModuleSpecifiers(source: string): string[] {
  const specifiers: string[] = []
  const code = stripComments(source)
  for (const match of code.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/gu))
    specifiers.push(match[1])
  for (const match of code.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/gu))
    specifiers.push(match[1])
  return specifiers
}

function walkRelativeModules(url: URL, visited: Set<string>, external: Set<string>, extensionMap?: (spec: string) => string) {
  const filePath = fileURLToPath(url)
  if (visited.has(filePath))
    return
  visited.add(filePath)
  const source = readFileSync(filePath, 'utf8')
  for (const spec of collectModuleSpecifiers(source)) {
    if (spec.startsWith('.'))
      walkRelativeModules(new URL(extensionMap ? extensionMap(spec) : spec, url), visited, external, extensionMap)
    else
      external.add(spec)
  }
}

async function stageRuntimePackage(tempDir: string) {
  const runtimeDistDir = join(tempDir, 'node_modules/@advjs/runtime/dist')
  await mkdir(runtimeDistDir, { recursive: true })
  await writeFile(
    join(tempDir, 'node_modules/@advjs/runtime/package.json'),
    JSON.stringify({
      name: '@advjs/runtime',
      type: 'module',
      exports: {
        '.': {
          types: './dist/index.d.mts',
          default: './dist/index.mjs',
        },
      },
    }),
  )

  const visited = new Set<string>()
  const queue = ['index.d.mts', 'index.mjs']
  while (queue.length > 0) {
    const name = queue.shift()!
    if (visited.has(name))
      continue
    visited.add(name)
    const source = readFileSync(resolve('packages/runtime/dist', name), 'utf8')
    await writeFile(join(runtimeDistDir, name), source)
    for (const spec of collectModuleSpecifiers(source)) {
      if (spec.startsWith('./')) {
        const target = name.endsWith('.d.mts') ? spec.replace(/\.mjs$/u, '.d.mts') : spec
        queue.push(target.slice(2))
      }
      else {
        throw new Error(`Unexpected external import in @advjs/runtime/${name}: ${spec}`)
      }
    }
  }
}

describe('headless runtime packages and entries', () => {
  it('executes a compiled program through the core compatibility shim without a client or compiler', async () => {
    const runtime = createAdvRuntime({
      program: {
        schemaVersion: 2,
        id: 'embed-smoke',
        hash: 'a'.repeat(64),
        entry: { chapterId: 'intro', nodeId: 'hello' },
        requiredPlugins: {},
        chapters: {
          intro: { id: 'intro', entry: 'hello', order: ['hello'], nodes: { hello: { id: 'hello', kind: 'dialog', data: { text: 'Hello host' } } } },
        },
      },
      maxCheckpoints: 0,
    })
    await runtime.start()
    expect(runtime.current?.data?.text).toBe('Hello host')
    const saved = runtime.snapshot()
    runtime.restore(saved)
    await runtime.next()
    expect(runtime.state.status).toBe('ended')
  })

  it('publishes @advjs/runtime with zero dependencies and restores @advjs/types root dependencies', () => {
    const runtimeManifest = JSON.parse(readFileSync(pathToFileURL(resolve('packages/runtime/package.json')), 'utf8'))
    expect(runtimeManifest.sideEffects).toBe(false)
    expect(Object.keys(runtimeManifest.dependencies ?? {})).toEqual([])
    expect(runtimeManifest.exports['.'].default).toBe('./dist/index.mjs')
    expect(runtimeManifest.exports['./internal'].default).toBe('./dist/internal.mjs')

    const runtimeJsVisited = new Set<string>()
    const runtimeJsExternal = new Set<string>()
    walkRelativeModules(pathToFileURL(resolve('packages/runtime/dist/index.mjs')), runtimeJsVisited, runtimeJsExternal)
    expect([...runtimeJsExternal]).toEqual([])
    expect(runtimeJsVisited.size).toBeGreaterThan(0)

    const runtimeDtsVisited = new Set<string>()
    const runtimeDtsExternal = new Set<string>()
    walkRelativeModules(
      pathToFileURL(resolve('packages/runtime/dist/index.d.mts')),
      runtimeDtsVisited,
      runtimeDtsExternal,
      spec => spec.replace(/\.mjs$/u, '.d.mts'),
    )
    expect([...runtimeDtsExternal]).toEqual([])
    expect(runtimeDtsVisited.size).toBeGreaterThan(0)

    const coreVisited = new Set<string>()
    const coreExternal = new Set<string>()
    walkRelativeModules(pathToFileURL(resolve('packages/core/dist/runtime.mjs')), coreVisited, coreExternal)
    expect([...coreExternal]).toEqual(['@advjs/runtime'])

    const coreManifest = JSON.parse(readFileSync(pathToFileURL(resolve('packages/core/package.json')), 'utf8'))
    expect(coreManifest.sideEffects).toBe(false)
    expect(coreManifest.exports['./runtime'].default).toBe('./dist/runtime.mjs')
    expect(coreManifest.exports['./compiler'].default).toBe('./dist/compiler.mjs')
    expect(coreManifest.exports['./vite'].default).toBe('./dist/vite.mjs')
    expect(coreManifest.exports['./vite/client'].types).toBe('./adv-md.d.ts')
    expect(coreManifest.files).toContain('adv-md.d.ts')

    const typesManifest = JSON.parse(readFileSync(pathToFileURL(resolve('packages/types/package.json')), 'utf8'))
    expect(typesManifest.sideEffects).toBe(false)
    expect(typesManifest.exports['./runtime']).toBeUndefined()
    expect(Object.keys(typesManifest.dependencies ?? {}).sort()).toEqual([
      '@advjs/runtime',
      '@antfu/utils',
      '@types/mdast',
      '@types/unist',
      '@vue-flow/core',
      'consola',
      'unocss',
      'vue',
      'vue-router',
    ])
    expect(Object.keys(typesManifest.peerDependencies ?? {}).sort()).toEqual([
      '@vueuse/core',
      'pixi.js',
      'vite',
    ])
    expect(typesManifest.peerDependenciesMeta).toBeUndefined()
  })

  it('typechecks @advjs/runtime declarations completely standalone without @advjs/types or framework peers', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'advjs-isolated-runtime-dts-'))
    try {
      await stageRuntimePackage(tempDir)
      await writeFile(
        join(tempDir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            strict: true,
            skipLibCheck: false,
            noUncheckedSideEffectImports: true,
            noEmit: true,
            types: [],
          },
          include: ['index.ts'],
        }),
      )
      await writeFile(
        join(tempDir, 'index.ts'),
        [
          'import type { JsonObject, RuntimeProgram, RuntimeSnapshot } from \'@advjs/runtime\'',
          'import {',
          '  createAdvRuntime,',
          '  defineAdvPlugin,',
          '  RUNTIME_SCHEMA_VERSION,',
          '  RUNTIME_SNAPSHOT_SCHEMA_VERSION,',
          '  visibleRuntimeChoices,',
          '} from \'@advjs/runtime\'',
          'export async function boot(program: RuntimeProgram, saved?: RuntimeSnapshot, initialVariables?: JsonObject) {',
          '  const plugin = defineAdvPlugin({ name: \'smoke\', version: \'1.0.0\' })',
          '  const runtime = createAdvRuntime({ program, plugins: [plugin], initialVariables })',
          '  if (saved && saved.schemaVersion === RUNTIME_SNAPSHOT_SCHEMA_VERSION) runtime.restore(saved)',
          '  else if (program.schemaVersion === RUNTIME_SCHEMA_VERSION) await runtime.start()',
          '  return visibleRuntimeChoices(runtime.current?.data, runtime.state)',
          '}',
          '',
        ].join('\n'),
      )

      const tscCli = require.resolve('typescript/bin/tsc')
      await execFileAsync(process.execPath, [tscCli, '-p', join(tempDir, 'tsconfig.json')], { cwd: tempDir })
    }
    finally {
      await rm(tempDir, { recursive: true, force: true })
    }
  }, 30_000)

  it('typechecks @advjs/core/vite and @advjs/core/vite/client without @advjs/types or framework peers', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'advjs-isolated-vite-dts-'))
    try {
      await stageRuntimePackage(tempDir)
      const coreDir = join(tempDir, 'node_modules/@advjs/core')
      const coreDistDir = join(coreDir, 'dist')
      await mkdir(coreDistDir, { recursive: true })

      await writeFile(
        join(coreDir, 'package.json'),
        JSON.stringify({
          name: '@advjs/core',
          type: 'module',
          exports: {
            './vite': {
              types: './dist/vite.d.mts',
              default: './dist/vite.mjs',
            },
            './vite/client': {
              types: './adv-md.d.ts',
            },
          },
        }),
      )
      await writeFile(
        join(coreDir, 'adv-md.d.ts'),
        readFileSync(resolve('packages/core/adv-md.d.ts'), 'utf8'),
      )

      // Copy vite.d.mts and every relative .d.mts chunk it references, verifying only @advjs/runtime and vite are imported.
      const seenDts = new Set<string>()
      const queue = ['vite.d.mts']
      while (queue.length > 0) {
        const name = queue.shift()!
        if (seenDts.has(name))
          continue
        seenDts.add(name)
        const source = readFileSync(resolve('packages/core/dist', name), 'utf8')
        for (const spec of collectModuleSpecifiers(source)) {
          if (spec.startsWith('./')) {
            const chunkDts = spec.replace(/\.mjs$/u, '.d.mts')
            queue.push(chunkDts.slice(2))
          }
          else {
            expect(['@advjs/runtime', 'vite']).toContain(spec)
          }
        }
        await writeFile(join(coreDistDir, name), source)
      }

      const vitePkgDir = dirname(require.resolve('vite/package.json'))
      await symlink(vitePkgDir, join(tempDir, 'node_modules/vite'))

      await writeFile(
        join(tempDir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            strict: true,
            skipLibCheck: false,
            noUncheckedSideEffectImports: true,
            noEmit: true,
            types: [],
          },
          include: ['vite.config.ts', 'env.d.ts', 'consumer.ts'],
        }),
      )
      await writeFile(
        join(tempDir, 'env.d.ts'),
        '/// <reference types="@advjs/core/vite/client" />\n',
      )
      await writeFile(
        join(tempDir, 'vite.config.ts'),
        [
          'import { advScriptPlugin, vitePluginAdvScript } from \'@advjs/core/vite\'',
          'export default {',
          '  plugins: [',
          '    advScriptPlugin({ variables: { stars: 0, visited: false } }),',
          '    vitePluginAdvScript({ requiredPlugins: { demo: \'1.0.0\' } }),',
          '  ],',
          '}',
          '',
        ].join('\n'),
      )
      await writeFile(
        join(tempDir, 'consumer.ts'),
        [
          'import program from \'./story.adv.md\'',
          'export const storyId: string = program.id',
          'export const chapterIds: string[] = Object.keys(program.chapters)',
          '',
        ].join('\n'),
      )

      const tscCli = require.resolve('typescript/bin/tsc')
      await execFileAsync(process.execPath, [tscCli, '-p', join(tempDir, 'tsconfig.json')], { cwd: tempDir })
    }
    finally {
      await rm(tempDir, { recursive: true, force: true })
    }
  }, 30_000)

  it('typechecks built @advjs/core root declarations with strict skipLibCheck: false', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'advjs-core-root-dts-'))
    try {
      const consumerFile = join(tempDir, 'consumer.ts')
      const coreIndexEntry = resolve('packages/core/dist/index.mjs')
      await writeFile(
        consumerFile,
        [
          `import type { AdvMarkdownRuntimeOptions, AdvMarkdownRuntimeResult, AdvRuntimeOptions } from ${JSON.stringify(coreIndexEntry)}`,
          `import { createAdvMarkdownRuntime } from ${JSON.stringify(coreIndexEntry)}`,
          'export async function run(options: AdvMarkdownRuntimeOptions): Promise<AdvMarkdownRuntimeResult> {',
          '  const _check: Omit<AdvRuntimeOptions, \'program\'> = options',
          '  void _check',
          '  return await createAdvMarkdownRuntime(options)',
          '}',
          '',
        ].join('\n'),
      )

      const program = ts.createProgram([consumerFile], {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
      })
      const diagnostics = ts.getPreEmitDiagnostics(program)
        .filter((diag) => {
          const fileName = diag.file?.fileName?.replaceAll('\\', '/') ?? ''
          if (!fileName)
            return true
          return fileName === consumerFile.replaceAll('\\', '/')
            || fileName.includes('/packages/core/dist/')
            || fileName.includes('/packages/runtime/dist/')
            || fileName.includes('/packages/types/dist/')
        })
      const formatted = diagnostics.map(diag => ts.flattenDiagnosticMessageText(diag.messageText, '\n'))
      expect(formatted).toEqual([])
    }
    finally {
      await rm(tempDir, { recursive: true, force: true })
    }
  }, 30_000)
})
