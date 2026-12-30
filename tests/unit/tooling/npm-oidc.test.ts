// @vitest-environment node

import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { createBootstrapPackage, npmTrustConfiguration } from '../../../scripts/release/configure-npm-oidc.mjs'
import { assertOidcEnvironment, reusePublishedNpmArchives, uploadNpmPackages, verifyCandidateRun, verifyNpmArtifact, verifyPublicPackages, verifySourceChecks } from '../../../scripts/release/npm-oidc.mjs'
import { readTarEntries, validatePackageRepository } from '../../../scripts/release/package-archive.mjs'
import { LAUNCH_VERSION, PACKAGE_SPECS } from '../../../scripts/release/package-specs.mjs'

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true })
})

const environment = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: 'YunYouJun/advjs',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_WORKFLOW_REF: 'YunYouJun/advjs/.github/workflows/release-npm.yml@refs/heads/main',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.test/token',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'test-only',
}
const packages = [
  { name: '@advjs/types', version: LAUNCH_VERSION, integrity: 'types-integrity' },
  { name: 'create-adv', version: LAUNCH_VERSION, integrity: 'create-integrity' },
]

describe('npm OIDC release', () => {
  it('binds a successful candidate run to its recorded package source', () => {
    const sourceSha = 'a'.repeat(40)
    const run = { conclusion: 'success', event: 'workflow_dispatch', path: '.github/workflows/release-npm.yml', head_sha: sourceSha }
    expect(() => verifyCandidateRun(run, sourceSha)).not.toThrow()
    expect(() => verifyCandidateRun(run, 'b'.repeat(40))).toThrow('Candidate source')
    for (const change of [{ conclusion: 'failure' }, { event: 'pull_request' }, { path: '.github/workflows/other.yml' }])
      expect(() => verifyCandidateRun({ ...run, ...change }, sourceSha)).toThrow()
  })

  it('reuses an immutable archive when only the gzip platform header differs', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'npm-gzip-'))
    directories.push(directory)
    const local = gzipSync('identical complete tar stream')
    const published = Buffer.from(local)
    published[9] = local[9] === 19 ? 3 : 19
    const integrity = (data: Buffer) => `sha512-${createHash('sha512').update(data).digest('base64')}`
    const pkg = { name: '@advjs/types', version: LAUNCH_VERSION, tarball: 'types.tgz', integrity: integrity(local) }
    await writeFile(join(directory, pkg.tarball), local)
    await reusePublishedNpmArchives({ packages: [pkg] }, directory, {
      lookup: async () => ({ versions: { [LAUNCH_VERSION]: { dist: { integrity: integrity(published), tarball: 'https://example.test/types.tgz' } } } }),
      download: async () => published,
    })
    expect(pkg.integrity).toBe(integrity(published))
    expect(await readFile(join(directory, pkg.tarball))).toEqual(published)
  })

  it('rejects published archives whose uncompressed contents differ', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'npm-gzip-'))
    directories.push(directory)
    const local = gzipSync('original tar stream')
    const published = gzipSync('different tar stream')
    const integrity = (data: Buffer) => `sha512-${createHash('sha512').update(data).digest('base64')}`
    const pkg = { name: '@advjs/types', version: LAUNCH_VERSION, tarball: 'types.tgz', integrity: integrity(local) }
    await writeFile(join(directory, pkg.tarball), local)
    await expect(reusePublishedNpmArchives({ packages: [pkg] }, directory, {
      lookup: async () => ({ versions: { [LAUNCH_VERSION]: { dist: { integrity: integrity(published), tarball: 'https://example.test/types.tgz' } } } }),
      download: async () => published,
    })).rejects.toThrow('different package contents')
    expect(await readFile(join(directory, pkg.tarball))).toEqual(local)
  })

  it('rejects local, fork, pull-request, wrong-workflow, and static-token publication', () => {
    expect(() => assertOidcEnvironment(environment)).not.toThrow()
    for (const changes of [
      { GITHUB_ACTIONS: undefined },
      { GITHUB_REPOSITORY: 'someone/advjs' },
      { GITHUB_EVENT_NAME: 'pull_request' },
      { GITHUB_WORKFLOW_REF: 'YunYouJun/advjs/.github/workflows/other.yml@refs/heads/main' },
      { ACTIONS_ID_TOKEN_REQUEST_TOKEN: undefined },
      { NODE_AUTH_TOKEN: 'test-only' },
    ]) {
      expect(() => assertOidcEnvironment({ ...environment, ...changes })).toThrow()
    }
  })

  it('requires passing checks on the exact source', () => {
    const checks = [{ name: 'launch-required', status: 'completed', conclusion: 'success' }]
    expect(() => verifySourceChecks(checks)).not.toThrow()
    expect(() => verifySourceChecks([])).toThrow()
    expect(() => verifySourceChecks([...checks, { name: 'lint', status: 'completed', conclusion: 'failure' }])).toThrow()
    expect(() => verifySourceChecks(checks, [{ context: 'deployment', state: 'pending' }])).toThrow()
    expect(() => verifySourceChecks(checks, [{ context: 'Cloudflare Pages', state: 'failure' }])).toThrow()
    expect(() => verifySourceChecks(checks, [
      { context: 'Vercel', state: 'failure' },
      { context: 'Vercel – advjs-demo', state: 'failure' },
      { context: 'Vercel – advjs-parser', state: 'failure' },
      { context: 'Cloudflare Pages', state: 'success' },
    ])).not.toThrow()
  })

  it('checks all existing versions before uploading anything', async () => {
    const publish = vi.fn()
    await expect(uploadNpmPackages({ packages }, {
      lookup: async (pkg: typeof packages[number]) => ({ versions: pkg.name === 'create-adv' ? { [LAUNCH_VERSION]: { dist: { integrity: 'different' } } } : {} }),
      publish,
      accepted: {},
      save: vi.fn(),
    })).rejects.toThrow('existing immutable version differs')
    expect(publish).not.toHaveBeenCalled()
  })

  it('refuses OIDC bootstrap before any graph member is created', async () => {
    const publish = vi.fn()
    await expect(uploadNpmPackages({ packages }, {
      lookup: async (pkg: typeof packages[number]) => pkg.name === 'create-adv' ? null : { versions: {} },
      publish,
      accepted: {},
      save: vi.fn(),
    })).rejects.toThrow('Initialize all new package names')
    expect(publish).not.toHaveBeenCalled()
  })

  it('saves accepted uploads before scanning and skips them when resumed', async () => {
    const accepted: Record<string, unknown> = {}
    const publish = vi.fn()
    const save = vi.fn()
    const options = { accepted, publish, save, lookup: async () => ({ versions: {} }) }
    await uploadNpmPackages({ packages }, options)
    expect(publish.mock.calls.map(([pkg]) => pkg.name)).toEqual(['@advjs/types', 'create-adv'])
    expect(save).toHaveBeenCalledTimes(2)
    expect(accepted).toHaveProperty('create-adv')
    await uploadNpmPackages({ packages }, options)
    expect(publish).toHaveBeenCalledTimes(2)
  })

  it('rejects modified archive bytes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'npm-oidc-'))
    directories.push(directory)
    const manifest = { version: LAUNCH_VERSION, sourceSha: 'a'.repeat(40), packages: PACKAGE_SPECS.map(spec => ({ name: spec.name, version: LAUNCH_VERSION, tarball: 'changed.tgz', integrity: 'sha512-original' })) }
    await writeFile(join(directory, 'packages.json'), JSON.stringify(manifest))
    await writeFile(join(directory, 'changed.tgz'), 'changed archive')
    await expect(verifyNpmArtifact(directory)).rejects.toThrow('tarball integrity mismatch')
    const reordered = [...manifest.packages]
    ;[reordered[1], reordered[2]] = [reordered[2], reordered[1]]
    await writeFile(join(directory, 'packages.json'), JSON.stringify({ ...manifest, packages: reordered }))
    await expect(verifyNpmArtifact(directory)).rejects.toThrow()
    await expect(verifyNpmArtifact(directory, { allowHistoricalOrder: true })).rejects.toThrow('tarball integrity mismatch')
    reordered[0].name = '@advjs/unknown'
    await writeFile(join(directory, 'packages.json'), JSON.stringify({ ...manifest, packages: reordered }))
    await expect(verifyNpmArtifact(directory, { allowHistoricalOrder: true })).rejects.toThrow()
  })

  it('configures publication and tag management for the same workflow', () => {
    expect(npmTrustConfiguration()).toEqual({
      type: 'github',
      claims: { repository: 'YunYouJun/advjs', workflow_ref: { file: 'release-npm.yml' } },
      permissions: ['createPackage', 'manageDistTags'],
    })
  })

  it('creates a prerelease bootstrap package so the real version is uploaded via OIDC', () => {
    const bootstrap = createBootstrapPackage({
      name: '@advjs/runtime',
      version: LAUNCH_VERSION,
      description: 'Zero-dependency headless JSON story runtime for ADV.JS',
      license: 'MPL-2.0',
      repository: {
        type: 'git',
        url: 'git+https://github.com/YunYouJun/advjs.git',
        directory: 'packages/runtime',
      },
    }, '# @advjs/runtime\n')

    expect(bootstrap.bootstrapVersion).toBe(`${LAUNCH_VERSION}-bootstrap.0`)
    expect(bootstrap.manifest.version).toBe(`${LAUNCH_VERSION}-bootstrap.0`)
    expect(bootstrap.manifest.readme).toBe('# @advjs/runtime\n')
    expect(() => validatePackageRepository(bootstrap.manifest)).not.toThrow()

    const entries = readTarEntries(bootstrap.archive)
    const packedPkg = JSON.parse(entries.get('package/package.json')!.toString('utf8'))
    expect(packedPkg.name).toBe('@advjs/runtime')
    expect(packedPkg.version).toBe(`${LAUNCH_VERSION}-bootstrap.0`)
    expect(packedPkg.readme).toBeUndefined()
    expect(entries.get('package/README.md')!.toString('utf8')).toBe('# @advjs/runtime\n')
  })

  it('grants OIDC only to writes and verifies public installs before promotion', async () => {
    const workflow = parse(await readFile(new URL('../../../.github/workflows/release-npm.yml', import.meta.url), 'utf8'))
    expect(workflow.permissions['id-token']).toBeUndefined()
    expect(workflow.jobs.publish.permissions['id-token']).toBe('write')
    expect(workflow.jobs.promote.permissions['id-token']).toBe('write')
    expect(workflow.jobs['pinned-smoke'].needs).toEqual(['publish', 'published-candidate'])
    expect(workflow.jobs['published-candidate'].permissions?.['id-token']).toBeUndefined()
    expect(workflow.jobs['published-candidate'].steps.some((step: { run?: string }) => step.run?.includes('verify-published'))).toBe(true)
    expect(workflow.jobs['published-candidate'].steps.some((step: { run?: string }) => step.run?.includes('npm-oidc.mjs publish'))).toBe(false)
    expect(workflow.jobs.promote.needs).toBe('pinned-smoke')
    expect(workflow.jobs['default-smoke'].needs).toBe('promote')
    expect(JSON.stringify(workflow)).not.toContain('secrets.NPM_TOKEN')
  })

  it('retries transient non-200 tarball CDN responses while waiting for npm availability', async () => {
    const payload = Buffer.from('verified-tarball-bytes')
    const integrity = `sha512-${createHash('sha512').update(payload).digest('base64')}`
    const manifest = {
      packages: [
        { name: '@advjs/assets', version: LAUNCH_VERSION, integrity },
      ],
    }
    const lookup = async () => ({
      versions: {
        [LAUNCH_VERSION]: {
          dist: { integrity, tarball: 'https://registry.npmjs.org/@advjs/assets/-/assets.tgz' },
        },
      },
    })
    let attempts = 0
    const sleeps: number[] = []
    const fetchArchive = async () => {
      attempts++
      if (attempts === 1)
        return { status: 404, body: { cancel: async () => {} } }
      return { status: 200, arrayBuffer: async () => payload }
    }

    await verifyPublicPackages(manifest, {
      waitForAvailability: true,
      lookup,
      fetchArchive,
      sleep: async (ms: number) => {
        sleeps.push(ms)
      },
      intervalMs: 25,
    })

    expect(attempts).toBe(2)
    expect(sleeps).toEqual([25])

    await expect(verifyPublicPackages(manifest, {
      waitForAvailability: false,
      lookup,
      fetchArchive: async () => ({ status: 404, body: { cancel: async () => {} } }),
    })).rejects.toThrow()
  })

  it('disables pnpm release-age cooldown in isolated public scaffolder smoke checks', async () => {
    const script = await readFile(new URL('../../../scripts/release/verify-public-scaffolder.mjs', import.meta.url), 'utf8')
    expect(script.match(/dlxCacheMaxAge:\s*0,\s*minimumReleaseAge:\s*0/g)?.length).toBeGreaterThanOrEqual(2)
  })
})
