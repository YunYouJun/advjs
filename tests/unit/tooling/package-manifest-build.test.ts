// @vitest-environment node

import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import bumpConfig from '../../../bump.config.ts'
import { ALIGNED_PACKAGE_PATHS, buildLaunchPackages, createPackageManifest, inspectPackedTarball, LAUNCH_VERSION, PACKAGE_SPECS, validateWorkspacePackageGraph } from '../../../scripts/release/package-manifest.mjs'
import { syncWorkspaceVersions } from '../../../scripts/release/sync-workspace-versions.mjs'

const root = resolve(import.meta.dirname, '../../..')
const tempDirs: string[] = []

afterEach(async () => {
  for (const dir of tempDirs.splice(0))
    await rm(dir, { force: true, recursive: true })
})

function packageArchive(files: Record<string, string>) {
  const records = Object.entries(files).flatMap(([name, content]) => {
    const body = Buffer.from(content)
    const header = Buffer.alloc(512)
    header.write(`package/${name}`)
    header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124)
    header.write('0', 156)
    header.fill(32, 148, 156)
    const checksum = header.reduce((sum, byte) => sum + byte, 0)
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148)
    return [header, body, Buffer.alloc((512 - body.length % 512) % 512)]
  })
  return gzipSync(Buffer.concat([...records, Buffer.alloc(1024)]))
}

describe('launch package build order', () => {
  it('builds the CLI runtime before the Editor exactly once while preserving publish order', async () => {
    const builtPaths: string[] = []
    const runner = vi.fn(async (cwd: string, args: string[], options: Record<string, unknown>) => {
      expect(cwd).toBe(root)
      expect(args[0]).toBe('-C')
      expect(args[2]).toBe('build')
      expect(options).toEqual({ forwardOutput: true })
      if (args[1] === 'editor/core')
        expect(builtPaths).toContain('packages/advjs')
      builtPaths.push(args[1])
    })

    await buildLaunchPackages(root, { runner })

    expect(builtPaths).toEqual([
      'packages/runtime',
      'packages/types',
      'packages/assets',
      'packages/audio',
      'packages/unocss',
      'packages/parser',
      'packages/core',
      'packages/devtools',
      'packages/gui',
      'packages/advjs',
      'packages/mcp-server',
      'packages/create-adv',
      'packages/editor-sdk',
      'editor/core',
    ])
    expect(new Set(builtPaths).size).toBe(PACKAGE_SPECS.filter(spec => spec.build).length + 1)

    const manifest = await createPackageManifest({ pack: false, root })
    const editor = manifest.packages.find(pkg => pkg.name === '@advjs/editor')!
    const cli = manifest.packages.find(pkg => pkg.name === 'advjs')!
    expect(editor.publishOrder).toBeLessThan(cli.publishOrder)
    expect(cli.dependencies).toHaveProperty('@advjs/editor')
  })

  it('includes the scaffolder in the release that supplies its generated projects', async () => {
    const manifest = await createPackageManifest({ pack: false, root })
    const scaffolder = manifest.packages.find(pkg => pkg.name === 'create-adv')
    const engine = manifest.packages.find(pkg => pkg.name === 'advjs')!

    expect(scaffolder).toMatchObject({ path: 'packages/create-adv', version: LAUNCH_VERSION })
    expect(scaffolder!.version).toBe(engine.version)
    expect(scaffolder!.publishOrder).toBeGreaterThan(engine.publishOrder)
  })

  it.each([
    undefined,
    { url: 'https://github.com/someone/advjs' },
    { url: 'https://github.com/YunYouJun/advjs/tree/main/packages/gui' },
  ])('rejects packed repository metadata that does not match the publishing source: %j', (repository) => {
    const spec = PACKAGE_SPECS.find(pkg => pkg.name === '@advjs/unocss')!
    const files = Object.fromEntries(spec.requiredFiles.map(file => [file, '']))
    files['package.json'] = JSON.stringify({ name: spec.name, version: LAUNCH_VERSION, repository })

    expect(() => inspectPackedTarball(packageArchive(files), spec)).toThrow('repository must match https://github.com/YunYouJun/advjs')
  })

  it.each([
    'https://github.com/YunYouJun/advjs',
    'git+https://github.com/YunYouJun/advjs.git',
  ])('accepts canonical repository URLs used by existing public packages: %s', (url) => {
    const spec = PACKAGE_SPECS.find(pkg => pkg.name === '@advjs/unocss')!
    const files = Object.fromEntries(spec.requiredFiles.map(file => [file, '']))
    files['package.json'] = JSON.stringify({ name: spec.name, version: LAUNCH_VERSION, repository: { type: 'git', url } })

    expect(() => inspectPackedTarball(packageArchive(files), spec)).not.toThrow()
  })

  it.each(['dist/index.mjs', 'templates/template-adv/package.json', 'templates/template-plugin/package.json'])(
    'rejects a scaffolder release missing %s',
    (missing) => {
      const spec = PACKAGE_SPECS.find(pkg => pkg.name === 'create-adv')!
      const files = Object.fromEntries(spec.requiredFiles.map(file => [file, '']))
      files['package.json'] = JSON.stringify({ name: 'create-adv', version: LAUNCH_VERSION })
      delete files[missing]

      expect(() => inspectPackedTarball(packageArchive(files), spec)).toThrow(`create-adv tarball is missing required file ${missing}`)
    },
  )

  it('stops before building the Editor if a runtime prerequisite fails', async () => {
    const runner = vi.fn(async (_cwd: string, args: string[]) => {
      if (args[1] === 'packages/advjs')
        throw new Error('CLI build failed')
    })

    await expect(buildLaunchPackages(root, { runner })).rejects.toThrow('CLI build failed')
    expect(runner.mock.calls.some(([, args]) => args[1] === 'editor/core')).toBe(false)
  })
})

describe('launch package executables', () => {
  it('keeps the package-name CLI selectable alongside the audio server', async () => {
    const manifest = JSON.parse(await readFile(resolve(root, 'packages/advjs/package.json'), 'utf8'))

    expect(manifest.bin.adv).toBe('./bin/adv.mjs')
    // npm exec and pnpm dlx select the package-name binary when there are
    // multiple distinct commands, preserving `npx advjs` and `pnpm dlx advjs`.
    expect(manifest.bin[manifest.name]).toBe(manifest.bin.adv)
    expect(manifest.bin['adv-audio-server']).toBe('./bin/audio-server.mjs')
    for (const entry of new Set<string>(Object.values(manifest.bin)))
      expect(await readFile(resolve(root, 'packages/advjs', entry), 'utf8')).toMatch(/^#!\/usr\/bin\/env node/u)
  })
})

describe('version alignment and bumpp automation', () => {
  it('validates aligned root and desktop versions alongside the public package graph', async () => {
    const graph = await validateWorkspacePackageGraph(root)
    expect(graph.version).toBe(LAUNCH_VERSION)

    const invalidRoot = await mkdtemp(join(tmpdir(), 'advjs-aligned-version-'))
    tempDirs.push(invalidRoot)
    for (const relPath of ALIGNED_PACKAGE_PATHS) {
      const targetDir = relPath === '.' ? invalidRoot : join(invalidRoot, relPath)
      await mkdir(targetDir, { recursive: true })
      const src = JSON.parse(await readFile(resolve(root, relPath, 'package.json'), 'utf8'))
      if (relPath === '.')
        src.version = '0.1.1'
      await writeFile(join(targetDir, 'package.json'), JSON.stringify(src, null, 2))
    }

    await expect(validateWorkspacePackageGraph(invalidRoot)).rejects.toThrow(`./package.json must use launch version ${LAUNCH_VERSION}`)
  })

  it('derives bumpp targets from ALIGNED_PACKAGE_PATHS and syncs pins without direct pushes', () => {
    const expectedManifests = ALIGNED_PACKAGE_PATHS.map(dir => (dir === '.' ? 'package.json' : `${dir}/package.json`))
    for (const file of [...expectedManifests, 'scripts/release/package-specs.mjs', 'tests/launch/packed-install.test.ts'])
      expect(bumpConfig.files).toContain(file)

    expect(bumpConfig.all).toBe(true)
    expect(bumpConfig.commit).toBe(false)
    expect(bumpConfig.tag).toBe(false)
    expect(bumpConfig.push).toBe(false)
    expect(bumpConfig.install).toBe(false)
    expect(bumpConfig.execute).toBe('node scripts/release/sync-workspace-versions.mjs')
  })

  it('rewrites pinned workspace:<version> dependencies without touching workspace:*', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'advjs-sync-pins-'))
    tempDirs.push(tempRoot)

    await writeFile(join(tempRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n  - themes/*\n')
    await writeFile(join(tempRoot, 'package.json'), JSON.stringify({
      name: '@advjs/monorepo',
      devDependencies: {
        '@advjs/types': 'workspace:*',
        'advjs': 'workspace:*',
      },
    }, null, 2))

    await mkdir(join(tempRoot, 'packages/advjs'), { recursive: true })
    await writeFile(join(tempRoot, 'packages/advjs/package.json'), JSON.stringify({
      name: 'advjs',
      dependencies: {
        '@advjs/core': `workspace:${LAUNCH_VERSION}`,
        'unrelated': '^1.0.0',
      },
    }, null, 2))

    await mkdir(join(tempRoot, 'themes/theme-starter'), { recursive: true })
    await writeFile(join(tempRoot, 'themes/theme-starter/package.json'), JSON.stringify({
      name: '@advjs/theme-starter',
      dependencies: {
        '@advjs/client': `workspace:${LAUNCH_VERSION}`,
      },
    }, null, 2))

    const updated = await syncWorkspaceVersions(tempRoot, '9.9.9')
    expect(updated).toEqual(['packages/advjs/package.json', 'themes/theme-starter/package.json'])

    const rootPkg = JSON.parse(await readFile(join(tempRoot, 'package.json'), 'utf8'))
    expect(rootPkg.devDependencies.advjs).toBe('workspace:*')

    const advPkg = JSON.parse(await readFile(join(tempRoot, 'packages/advjs/package.json'), 'utf8'))
    expect(advPkg.dependencies['@advjs/core']).toBe('workspace:9.9.9')
    expect(advPkg.dependencies.unrelated).toBe('^1.0.0')

    const starterPkg = JSON.parse(await readFile(join(tempRoot, 'themes/theme-starter/package.json'), 'utf8'))
    expect(starterPkg.dependencies['@advjs/client']).toBe('workspace:9.9.9')
  })
})
