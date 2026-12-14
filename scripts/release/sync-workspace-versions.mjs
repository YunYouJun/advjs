import { existsSync } from 'node:fs'
import { glob, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import { validateWorkspacePackageGraph } from './package-manifest.mjs'
import { LAUNCH_VERSION, PACKAGE_SPECS } from './package-specs.mjs'
import { runPnpm } from './run-command.mjs'

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const PINNED_WORKSPACE_RE = /^workspace:\d+\.\d+\.\d+(?:[-+][^\s"]+)?$/u

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function collectWorkspaceManifests(root) {
  const workspace = parse(await readFile(resolve(root, 'pnpm-workspace.yaml'), 'utf8'))
  const patterns = (workspace?.packages || []).filter(pattern => typeof pattern === 'string' && !pattern.startsWith('!'))
  const manifests = new Set()

  if (existsSync(resolve(root, 'package.json')))
    manifests.add('package.json')

  for (const pattern of patterns) {
    for await (const match of glob(`${pattern}/package.json`, { cwd: root }))
      manifests.add(match)
  }

  return [...manifests].sort()
}

/**
 * Update all pinned `workspace:<semver>` dependencies on public ADV.JS packages
 * across every workspace manifest while preserving `workspace:*` and formatting.
 */
export async function syncWorkspaceVersions(root, version = LAUNCH_VERSION) {
  const publicNames = new Set(PACKAGE_SPECS.map(spec => spec.name))
  const expectedSpec = `workspace:${version}`
  const updated = []

  for (const relPath of await collectWorkspaceManifests(root)) {
    const fullPath = join(root, relPath)
    const raw = await readFile(fullPath, 'utf8')
    const manifest = JSON.parse(raw)
    let next = raw

    for (const field of DEPENDENCY_FIELDS) {
      for (const [depName, depSpec] of Object.entries(manifest[field] || {})) {
        if (!publicNames.has(depName) || typeof depSpec !== 'string')
          continue
        if (!PINNED_WORKSPACE_RE.test(depSpec) || depSpec === expectedSpec)
          continue
        const pattern = new RegExp(`("${escapeRegExp(depName)}":\\s*")${escapeRegExp(depSpec)}"`, 'g')
        next = next.replace(pattern, `$1${expectedSpec}"`)
      }
    }

    if (next !== raw) {
      await writeFile(fullPath, next)
      updated.push(relPath)
    }
  }

  return updated
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const root = resolve(import.meta.dirname, '../..')
  const updated = await syncWorkspaceVersions(root, LAUNCH_VERSION)
  console.log(`Synced workspace pins to ${LAUNCH_VERSION} in ${updated.length} manifest(s).`)
  await runPnpm(['install', '--no-frozen-lockfile'], { cwd: root, stderr: 'inherit', stdout: 'inherit' })
  await validateWorkspacePackageGraph(root)
}
