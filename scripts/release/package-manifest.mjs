import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { digest } from './integrity.mjs'
import { inspectPackedTarball, validatePackageRepository } from './package-archive.mjs'
import { ALIGNED_PACKAGE_PATHS, ENTRY_PACKAGES, LAUNCH_VERSION, PACKAGE_SPECS } from './package-specs.mjs'

import { runPnpm as executePnpm } from './run-command.mjs'

export { inspectPackedTarball, readTarEntries } from './package-archive.mjs'
export { ALIGNED_PACKAGE_PATHS, ENTRY_PACKAGES, LAUNCH_VERSION, PACKAGE_SPECS } from './package-specs.mjs'

const PUBLIC_DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies']

function sortedObject(value) {
  if (Array.isArray(value))
    return value.map(sortedObject)
  if (!value || typeof value !== 'object')
    return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, sortedObject(item)]))
}

async function readPackageJson(root, spec) {
  const filename = resolve(root, spec.path, 'package.json')
  return JSON.parse(await readFile(filename, 'utf8'))
}

export async function validateWorkspacePackageGraph(root) {
  const specsByName = new Map(PACKAGE_SPECS.map((spec, index) => [spec.name, { ...spec, index }]))
  const packages = []

  for (const [index, spec] of PACKAGE_SPECS.entries()) {
    const manifest = await readPackageJson(root, spec)
    if (manifest.name !== spec.name)
      throw new Error(`${spec.path} must publish as ${spec.name}, received ${manifest.name}`)
    if (manifest.version !== LAUNCH_VERSION)
      throw new Error(`${spec.name} must use launch version ${LAUNCH_VERSION}, received ${manifest.version}`)
    if (manifest.private === true)
      throw new Error(`${spec.name} is private and cannot be part of the public launch graph`)
    if (manifest.publishConfig?.access !== 'public')
      throw new Error(`${spec.name} must set publishConfig.access to public`)
    validatePackageRepository(manifest)

    for (const field of PUBLIC_DEPENDENCY_FIELDS) {
      for (const [dependency, version] of Object.entries(manifest[field] || {})) {
        const dependencySpec = specsByName.get(dependency)
        if (!dependencySpec)
          continue
        if (dependencySpec.index >= index)
          throw new Error(`${spec.name} must appear after its public dependency ${dependency}`)
        if (field !== 'peerDependencies' && version !== `workspace:${LAUNCH_VERSION}`)
          throw new Error(`${spec.name} must pin ${dependency} as workspace:${LAUNCH_VERSION}, received ${version}`)
      }
    }

    packages.push(manifest)
  }

  if (existsSync(resolve(root, 'package.json'))) {
    const publicPaths = new Set(PACKAGE_SPECS.map(spec => spec.path))
    for (const alignedPath of ALIGNED_PACKAGE_PATHS) {
      if (publicPaths.has(alignedPath))
        continue
      const manifest = await readPackageJson(root, { path: alignedPath })
      if (manifest.version !== LAUNCH_VERSION)
        throw new Error(`${alignedPath}/package.json must use launch version ${LAUNCH_VERSION}, received ${manifest.version}`)
    }
  }

  return {
    entries: [...ENTRY_PACKAGES],
    packages,
    version: LAUNCH_VERSION,
    versionStrategy: 'fixed',
  }
}

async function runPnpm(root, args, options = {}) {
  const { stderr, stdout } = await executePnpm(args, {
    cwd: root,
    env: { ...process.env, CI: process.env.CI || '1', NODE_ENV: 'production' },
    maxBuffer: 50 * 1024 * 1024,
  })
  if (options.forwardOutput && stdout)
    process.stderr.write(stdout)
  if (options.forwardOutput && stderr)
    process.stderr.write(stderr)
  return stdout
}

export function parsePnpmJsonOutput(output) {
  const candidates = []
  for (let index = 0; index < output.length; index += 1) {
    if (output[index] === '{' && (index === 0 || output[index - 1] === '\n'))
      candidates.push(index)
  }
  for (const index of candidates.reverse()) {
    try {
      return JSON.parse(output.slice(index).trim())
    }
    catch {}
  }
  throw new Error(`pnpm did not return a JSON document: ${output}`)
}

export async function buildLaunchPackages(root, options = {}) {
  const runner = options.runner || runPnpm
  // The Editor consumes advjs/node during its Nuxt build, while advjs depends on
  // the Editor at install time. Build the Editor last without changing the
  // public dependency order used to pack and publish the packages.
  const buildSpecs = PACKAGE_SPECS.filter(spec => spec.build)
  const orderedSpecs = [
    ...buildSpecs.filter(spec => spec.name !== '@advjs/editor'),
    ...buildSpecs.filter(spec => spec.name === '@advjs/editor'),
  ]
  for (const spec of orderedSpecs) {
    // The Editor loads the workspace SDK while evaluating its Nuxt config.
    if (spec.name === '@advjs/editor')
      await runner(root, ['-C', 'packages/editor-sdk', 'build'], { forwardOutput: true })
    await runner(root, ['-C', spec.path, 'build'], { forwardOutput: true })
  }
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = Array.from({ length: items.length })
  let nextIndex = 0
  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex++
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, runWorker))
  return results
}

export async function createPackageManifest(options = {}) {
  const root = resolve(options.root || fileURLToPath(new URL('../..', import.meta.url)))
  const outputDirectory = resolve(options.outputDirectory || resolve(root, 'release/packages'))
  const shouldBuild = options.build !== false
  const shouldPack = options.pack !== false
  const graph = await validateWorkspacePackageGraph(root)

  if (shouldPack)
    await mkdir(outputDirectory, { recursive: true })

  if (shouldPack && shouldBuild)
    await buildLaunchPackages(root)

  const packages = await mapWithConcurrency(PACKAGE_SPECS, shouldPack ? 4 : 1, async (spec, index) => {
    const workspaceManifest = await readPackageJson(root, spec)
    if (!shouldPack) {
      return {
        dependencies: sortedObject(Object.fromEntries(PUBLIC_DEPENDENCY_FIELDS.flatMap(field => Object.entries(workspaceManifest[field] || {})).filter(([name]) => PACKAGE_SPECS.some(item => item.name === name)))),
        name: spec.name,
        path: spec.path,
        publishOrder: index + 1,
        version: workspaceManifest.version,
      }
    }

    const output = await runPnpm(root, ['-C', spec.path, 'pack', '--pack-destination', outputDirectory, '--json'])
    const packResult = parsePnpmJsonOutput(output)
    const tarballPath = resolve(packResult.filename)
    const tarball = await readFile(tarballPath)
    const { manifest } = inspectPackedTarball(tarball, spec)
    const publicDependencies = Object.fromEntries(PUBLIC_DEPENDENCY_FIELDS.flatMap(field => Object.entries(manifest[field] || {})).filter(([name]) => PACKAGE_SPECS.some(item => item.name === name)))

    return {
      dependencies: sortedObject(publicDependencies),
      integrity: `sha512-${digest('sha512', tarball, 'base64')}`,
      name: spec.name,
      path: spec.path,
      publishOrder: index + 1,
      size: tarball.length,
      tarball: basename(tarballPath),
      version: manifest.version,
    }
  })

  return sortedObject({
    entries: graph.entries,
    packages,
    schemaVersion: 1,
    version: LAUNCH_VERSION,
    versionStrategy: 'fixed',
  })
}

function readCliOptions(argv) {
  const options = { build: true, pack: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--pack')
      options.pack = true
    else if (argument === '--no-build')
      options.build = false
    else if (argument === '--json')
      options.json = true
    else if (argument === '--output')
      options.outputDirectory = argv[++index]
    else
      throw new Error(`Unknown option: ${argument}`)
  }
  return options
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : ''
if (invokedPath === import.meta.url) {
  try {
    const options = readCliOptions(process.argv.slice(2))
    const manifest = await createPackageManifest(options)
    process.stdout.write(`${JSON.stringify(manifest, null, options.json ? 0 : 2)}\n`)
  }
  catch (error) {
    process.stderr.write(`${error instanceof Error ? error.stack : error}\n`)
    process.exitCode = 1
  }
}
