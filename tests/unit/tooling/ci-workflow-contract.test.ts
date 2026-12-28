// @vitest-environment node

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { LAUNCH_CHECKS } from '../../../scripts/ci/launch-required.mjs'
import { WORKSPACE_PREPARATION_PROFILES } from '../../../scripts/prepare-workspace.mjs'
import { buildLaunchPackages } from '../../../scripts/release/package-manifest.mjs'

const root = resolve(import.meta.dirname, '../../..')

interface WorkflowStep {
  env?: Record<string, string>
  if?: string
  run?: string
  uses?: string
  with?: Record<string, unknown>
}

interface WorkflowJob {
  'continue-on-error'?: boolean
  'env'?: Record<string, string>
  'if'?: string
  'needs'?: string | string[]
  'runs-on': string
  'timeout-minutes'?: number
  'strategy'?: {
    matrix?: Record<string, unknown[] | string>
  }
  'steps': WorkflowStep[]
}

interface Workflow {
  on: {
    workflow_dispatch?: {
      inputs?: Record<string, { description?: string, type: string, default?: string | boolean, options?: string[] }>
    }
    workflow_call?: {
      inputs?: Record<string, { description?: string, type: string, required?: boolean, default?: string | boolean }>
    }
    schedule?: { cron: string }[]
    push?: { branches: string[], paths?: string[] }
    pull_request?: { branches: string[], paths?: string[] }
  }
  jobs: Record<string, WorkflowJob>
}

function readWorkflow(name: string) {
  return parse(readFileSync(resolve(root, `.github/workflows/${name}.yml`), 'utf8')) as Workflow
}

// Only accept the two literal JSON arrays selected by the dispatch condition.
function platforms(matrix: unknown, manual: boolean): string[] {
  const match = String(matrix).match(/^\$\{\{ fromJSON\(github\.event_name == 'workflow_dispatch' && '([^']+)' \|\| '([^']+)'\) \}\}$/u)
  if (!match)
    throw new Error('Unexpected platform matrix expression')
  return JSON.parse(match[manual ? 1 : 2]!)
}

function runCommands(job: WorkflowJob) {
  return job.steps.flatMap(step => step.run ? [step.run] : [])
}

function expectCommandBefore(job: WorkflowJob, prerequisite: string, command: string) {
  const commands = runCommands(job)
  expect(commands, `${prerequisite} must run before ${command}`).toEqual(expect.arrayContaining([
    prerequisite,
    command,
  ]))
  expect(commands.indexOf(prerequisite)).toBeLessThan(commands.indexOf(command))
}

function expectCurrentLts(job: WorkflowJob) {
  const setupNode = job.steps.find(step => step.uses?.startsWith('actions/setup-node@'))
  expect(setupNode, 'job must configure Node.js').toBeDefined()
  expect(setupNode?.uses).toBe('actions/setup-node@v7')
  const declaredVersion = String(setupNode?.with?.['node-version'])
  const resolvedVersion = declaredVersion?.includes('env.NODE_VERSION')
    ? job.env?.NODE_VERSION
    : declaredVersion
  expect(resolvedVersion).toBe('lts/*')
}

function expectCurrentActions(job: WorkflowJob) {
  expect(job.steps.some(step => step.uses === 'actions/checkout@v7')).toBe(true)
  expect(job.steps.some(step => step.uses === 'pnpm/action-setup@v6')).toBe(true)
  for (const step of job.steps) {
    if (step.uses?.startsWith('actions/upload-artifact@'))
      expect(step.uses).toBe('actions/upload-artifact@v7')
  }
}

describe('github Actions launch baseline', () => {
  it('keeps every root browser suite in one unfiltered Chromium run', () => {
    const ci = readWorkflow('ci')
    const browserCommands = Object.values(ci.jobs).flatMap(runCommands).filter(command => command.startsWith('pnpm exec playwright test'))
    // No allowlist or exclusion regex can silently omit new Editor/player suites.
    expect(browserCommands).toEqual(['pnpm exec playwright test --project=chromium'])
    const browser = ci.jobs.browser
    expectCommandBefore(browser, 'pnpm editor:build', browserCommands[0])
    expect(runCommands(browser)).toContain('test -f editor/core/dist/index.html')
    expectCommandBefore(browser, 'pnpm editor:build', 'pnpm test:launch:journey')
    expect(browser.env?.ADVJS_DOCS_JOURNEY_SKIP_BUILD).toBe('1')
    expect(runCommands(browser)).toContain('pnpm exec playwright install --with-deps --only-shell chromium')
    expect(browser.steps.filter(step => step.uses === 'actions/upload-artifact@v7').map(step => step.with?.name)).toEqual([
      'playwright-report',
      'editor-migration-evidence',
      `launch-journey-$${'{'}{ github.run_id }}`,
    ])
  })

  it('builds once for root types, lint and units, with real audio processing tools', () => {
    const quality = readWorkflow('ci').jobs.quality
    expect(quality['runs-on']).toBe('ubuntu-latest')
    expect(quality.strategy).toBeUndefined()
    const preparation = 'pnpm prepare:workspace unit'
    // This profile includes all package builds (including UnoCSS) and Nuxt types.
    expect(WORKSPACE_PREPARATION_PROFILES.unit).toEqual([
      ['pnpm', ['build']],
      ['pnpm', ['-C', 'editor/core', 'exec', 'nuxt', 'prepare']],
    ])
    for (const command of ['pnpm typecheck', 'pnpm lint', 'pnpm exec tsc -p tests/tsconfig.game-theme.json --noEmit', 'pnpm vitest run --project advjs --reporter=default'])
      expectCommandBefore(quality, preparation, command)
    const installAudio = runCommands(quality).find(command => command.includes('apt-get install --yes --no-install-recommends ffmpeg'))!
    expect(installAudio).toContain('sudo apt-get update')
    expect(installAudio).toContain('ffmpeg -version')
    expect(installAudio).toContain('ffprobe -version')
    expectCommandBefore(quality, installAudio, 'pnpm vitest run --project advjs --reporter=default')
    expectCommandBefore(quality, 'pnpm exec playwright install --with-deps --no-shell chromium', 'pnpm vitest run --project advjs --reporter=default')
  })

  it('runs Windows package checks by default and adds macOS on manual dispatch', async () => {
    const ci = readWorkflow('ci')
    expect(ci.on).toHaveProperty('workflow_dispatch')
    const platform = ci.jobs['platform-smoke']
    expect(platform['runs-on']).toBe(`\${{ matrix.os }}`)
    const matrix = platform.strategy?.matrix?.os
    expect(platforms(matrix, false)).toEqual(['windows-latest'])
    expect(platforms(matrix, true)).toEqual(['windows-latest', 'macos-latest'])
    expect(platform['continue-on-error']).toBeUndefined()
    expectCommandBefore(platform, 'pnpm prepare:workspace editor', 'pnpm --filter @advjs/editor typecheck')
    const packedBuild = 'pnpm vitest run tests/launch/packed-build.test.ts --no-file-parallelism --reporter=default'
    expectCommandBefore(platform, 'pnpm --filter @advjs/editor typecheck', 'pnpm --filter @advjs/editor build')
    expectCommandBefore(platform, 'pnpm --filter @advjs/editor build', packedBuild)
    // Local standalone packing still builds Editor last unless CI supplies fresh outputs.
    const builds: string[][] = []
    await buildLaunchPackages(root, { runner: async (_root: string, args: string[]) => builds.push(args) })
    expect(builds.at(-1)).toEqual(['-C', 'editor/core', 'build'])
    const packedSource = readFileSync(resolve(root, 'tests/launch/packed-build.test.ts'), 'utf8')
    expect(packedSource).toContain('await createPackageManifest({')
    expect(packedSource).toContain('build: process.env.ADVJS_PACKED_INSTALL_SKIP_BUILD !== \'1\'')
    expect(platform.env?.ADVJS_PACKED_INSTALL_SKIP_BUILD).toBeUndefined()
    expect(platform.steps.find(step => step.run === packedBuild)?.env?.ADVJS_PACKED_INSTALL_SKIP_BUILD).toBe('1')
    for (const test of ['packed-install', 'create-adv']) {
      const command = `pnpm vitest run tests/launch/${test}.test.ts --no-file-parallelism --reporter=default`
      expectCommandBefore(platform, packedBuild, command)
      expect(platform.steps.find(step => step.run === command)?.env?.ADVJS_PACKED_INSTALL_SKIP_BUILD).toBe('1')
    }
  })

  it('verifies native Studio engine, golden cases, samples and offline player in Linux CI', () => {
    const ci = readWorkflow('ci')
    const studio = ci.jobs['studio-unit']
    expect(studio['runs-on']).toBe('ubuntu-latest')
    expectCommandBefore(studio, 'pnpm prepare:workspace studio-ios', 'pnpm -C apps/studio exec vitest run')
    expectCommandBefore(studio, 'pnpm -C apps/studio-ios build:engine', 'pnpm -C apps/studio-ios test:engine')
    const golden = 'pnpm -C apps/studio-ios golden && pnpm -C apps/studio-ios build:samples && pnpm -C apps/studio-ios build:player'
    expectCommandBefore(studio, 'pnpm -C apps/studio-ios test:engine', golden)
    const goldenStep = studio.steps.find(step => step.run === golden)!
    expect(goldenStep.if).toBe('needs.studio-changes.outputs.native == \'true\'')

    expect(ci.jobs['studio-ios-build']).toBeUndefined()
    expect(ci.jobs['studio-ios']).toBeUndefined()
  })

  it('keeps native Xcode and simulator suites isolated in dedicated studio-ios workflow', () => {
    const ios = readWorkflow('studio-ios')
    expect(ios.on.push).toEqual({ branches: ['main'], paths: ['apps/studio-ios/**'] })
    expect(ios.on.pull_request).toEqual({ branches: ['main'], paths: ['apps/studio-ios/**'] })
    expect(ios.on.workflow_dispatch?.inputs?.['native-runner']).toEqual({
      description: 'Native Apple test image (preview images may queue longer)',
      type: 'choice',
      default: 'macos-26',
      options: ['macos-26', 'xcode-27'],
    })
    expect(ios.on.workflow_dispatch?.inputs?.['run-ui-tests']?.default).toBe(true)
    expect(ios.on.workflow_call?.inputs?.['native-runner']?.default).toBe('macos-26')
    expect(ios.on.schedule).toBeUndefined()
    for (const trigger of [ios.on.workflow_dispatch, ios.on.workflow_call]) {
      expect(trigger?.inputs?.['run-ipad']).toMatchObject({ type: 'boolean', default: false })
    }

    const inputs = ios.jobs['studio-ios-inputs']
    expect(inputs['runs-on']).toBe('ubuntu-latest')
    expectCommandBefore(inputs, 'pnpm prepare:workspace studio-ios', 'pnpm -C apps/studio-ios build:engine')
    expectCommandBefore(inputs, 'pnpm -C apps/studio-ios build:engine', 'pnpm -C apps/studio-ios test:engine')
    const golden = 'pnpm -C apps/studio-ios golden && pnpm -C apps/studio-ios build:samples && pnpm -C apps/studio-ios build:player'
    expectCommandBefore(inputs, 'pnpm -C apps/studio-ios test:engine', golden)
    const upload = inputs.steps.find(step => step.with?.name === 'studio-ios-inputs')!
    expect(inputs.steps.indexOf(upload)).toBeGreaterThan(inputs.steps.findIndex(step => step.run === golden))
    expect(upload.with?.['if-no-files-found']).toBe('error')
    expect(String(upload.with?.path).trim().split('\n')).toEqual([
      'apps/studio-ios/engine/dist/engine.report.json',
      'apps/studio-ios/engine/dist/golden/summary.json',
      'apps/studio-ios/Packages/StudioKit/Sources/StudioKit/EngineBundle/',
      'apps/studio-ios/Packages/StudioKit/Tests/StudioKitTests/Golden/',
      'apps/studio-ios/StudioApp/Samples/',
      'apps/studio-ios/StudioApp/OfflinePlayer.bundle/',
      'apps/studio-ios/StudioAppUITests/OfflineFixture.bundle/',
    ])

    const build = ios.jobs['studio-ios-build']
    expect(build.needs).toBe('studio-ios-inputs')
    expect(build['runs-on']).toBe(`$${'{'}{ inputs.native-runner == 'xcode-27' && 'xcode-27' || 'macos-26' }}`)
    expect(build.env?.DEVELOPER_DIR).toBe(`$${'{'}{ inputs.native-runner == 'xcode-27' && '/Applications/Xcode_27.1.app/Contents/Developer' || '/Applications/Xcode_26.6.app/Contents/Developer' }}`)
    expect(build.steps.find(step => step.uses === 'actions/download-artifact@v8')?.with).toEqual({
      name: 'studio-ios-inputs',
      path: 'apps/studio-ios',
    })
    const buildCommands = runCommands(build)
    const clean = buildCommands.find(command => command.includes('rm -f build/DerivedData/Build/Products/*.xctestrun'))!
    expect(clean).toContain('Debug-iphonesimulator/StudioApp.app{,.dSYM}')
    const phoneBuild = buildCommands.find(command => command.includes('xcodebuild build-for-testing') && command.includes('-scheme StudioApp') && command.includes('generic/platform=iOS Simulator'))!
    const kitBuild = buildCommands.find(command => command.includes('xcodebuild build-for-testing') && command.includes('-scheme StudioKit') && command.includes('generic/platform=iOS Simulator'))!
    const bundleSize = buildCommands.find(command => command.includes('StudioApp.app') && command.includes('du -sk') && command.includes('51200'))!
    expectCommandBefore(build, clean, phoneBuild)
    expectCommandBefore(build, phoneBuild, bundleSize)
    expect(phoneBuild).toContain('DEBUG_INFORMATION_FORMAT=dwarf-with-dsym')
    expect(bundleSize).toContain('codesign --verify "$APP_BUNDLE"')
    expect(bundleSize).toContain('cmp "$RUNNER_TEMP/host-exports" -')
    expect(bundleSize).toContain('xcrun dwarfdump --uuid "$DSYM"')
    expect(kitBuild).toBeDefined()
    expect(build.steps.find(step => step.uses === 'actions/upload-artifact@v7')?.with?.name).toBe('studio-ios-products')

    const unit = ios.jobs['studio-ios-unit']
    expect(unit.needs).toEqual(['studio-ios-inputs', 'studio-ios-build'])
    expect(unit['runs-on']).toBe(`$${'{'}{ inputs.native-runner == 'xcode-27' && 'xcode-27' || 'macos-26' }}`)
    const phoneBoot = 'node apps/studio-ios/scripts/simulator-destinations.mjs --only iphone --boot'
    const unitCommands = runCommands(unit)
    const unitXcodeTests = unitCommands.filter(command => command.includes('xcodebuild test-without-building'))
    expect(unitXcodeTests).toEqual([
      expect.stringMatching(/StudioKit_\*\.xctestrun[\s\S]*--only iphone/u),
      expect.stringMatching(/StudioApp_\*\.xctestrun[\s\S]*--only iphone[\s\S]*-only-testing:StudioAppTests /u),
    ])
    for (const command of unitXcodeTests) {
      expect(command).toContain('-parallel-testing-enabled NO')
      expect(command).toContain('-xctestrun ')
      expectCommandBefore(unit, phoneBoot, command)
    }
    const unitUpload = unit.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'))!
    expect(unitUpload.with?.name).toBe('studio-ios-unit')
    expect(unitUpload.with?.overwrite).toBe(true)

    expect(ios.on.workflow_dispatch?.inputs?.['run-library-tests']).toMatchObject({ type: 'boolean', default: false })
    const library = ios.jobs['studio-ios-library']
    expect(library.if).toBe('inputs.run-library-tests')
    expect(library.needs).toBe('studio-ios-build')
    expect(library.strategy?.matrix?.family).toContain('inputs.run-ipad')
    const libraryTests = runCommands(library).find(command => command.includes('scripts/character-library-fixture.mjs xcodebuild'))!
    expect(libraryTests).toContain('-only-testing:StudioAppUITests/CharacterLibraryUITests')
    expect(libraryTests).toContain('-only-testing:StudioAppTests/CharacterLibraryWindowTests')
    expect(libraryTests).toContain('-parallel-testing-enabled NO')

    const shards = ios.jobs['studio-ios-ui']
    expect(shards.needs).toEqual(['studio-ios-inputs', 'studio-ios-build'])
    expect(shards['runs-on']).toBe(`$${'{'}{ inputs.native-runner == 'xcode-27' && 'xcode-27' || 'macos-26' }}`)
    expect(shards.strategy?.matrix?.shard).toEqual(['iphone-audio', 'iphone-playtest', 'iphone-lifecycle', 'iphone-features'])
    expect(shards.if).toBe('inputs.run-ui-tests')
    expect(shards.strategy?.matrix?.include).toBe(`${'$'}{{ fromJSON(inputs.run-ipad && '[{"shard":"ipad"}]' || '[]') }}`)
    const shardDownloads = shards.steps.filter(step => step.uses === 'actions/download-artifact@v8')
    expect(shardDownloads.map(step => step.with)).toEqual([
      { name: 'studio-ios-inputs', path: 'apps/studio-ios' },
      { name: 'studio-ios-products', path: 'apps/studio-ios/build' },
    ])
    const commands = runCommands(shards)
    expect(commands.some(command => command.includes('pnpm ') || command.includes('swift test') || command.includes('build-for-testing'))).toBe(false)
    const xcodeTests = commands.filter(command => command.includes('xcodebuild test-without-building'))
    expect(xcodeTests).toHaveLength(7)
    const stepByCommand = (command: string) => shards.steps.find(step => step.run === command)!
    const padBoot = 'node apps/studio-ios/scripts/simulator-destinations.mjs --only ipad --boot'
    const phoneAudioUI = commands.find(command => command.includes('--only iphone') && command.includes('-only-testing:StudioAppUITests/AudioAuthoringUITests '))!
    const fixture = 'StudioAppUITests/ChapterPlaytestUITests/testSavedFixtureShowsBothOfficialActivities'
    const phoneFixture = commands.find(command => command.includes('--only iphone') && command.includes(`-only-testing:${fixture} `))!
    const phonePlaytestUI = commands.find(command => command.includes('--only iphone') && command.includes('-only-testing:StudioAppUITests/ChapterPlaytestUITests '))!
    const phoneLifecycleUI = commands.find(command => command.includes('--only iphone') && command.includes('-only-testing:StudioAppUITests/ProjectLifecycleUITests '))!
    const phoneFeaturesUI = commands.find(command => command.includes('--only iphone') && command.includes('-skip-testing:StudioAppUITests/AudioAuthoringUITests '))!
    const padLayout = commands.find(command => command.includes('--only ipad') && command.includes('-only-testing:StudioAppUITests/IPadLayoutUITests '))!
    const padPlaytest = commands.find(command => command.includes('--only ipad') && command.includes('-only-testing:StudioAppUITests/ChapterPlaytestUITests '))!
    expect(stepByCommand(phoneBoot).if).toBe('matrix.shard != \'ipad\'')
    expect(stepByCommand(padBoot).if).toBe('matrix.shard == \'ipad\'')
    expect(stepByCommand(phoneAudioUI).if).toBe('matrix.shard == \'iphone-audio\'')
    expect(stepByCommand(phoneFixture).if).toBe('matrix.shard == \'iphone-playtest\'')
    expectCommandBefore(shards, phoneBoot, phoneFixture)
    expectCommandBefore(shards, phoneFixture, phonePlaytestUI)
    for (const test of [fixture, 'StudioAppUITests/ChapterPlaytestUITests/testSavedFixtureSynchronizesPlayerLanguages']) {
      expect(phoneFixture).toContain(`-only-testing:${test} `)
      expect(phonePlaytestUI).toContain(`-skip-testing:${test} `)
    }
    expect(stepByCommand(phonePlaytestUI).if).toContain('!cancelled() && matrix.shard == \'iphone-playtest\'')
    expect(stepByCommand(phoneLifecycleUI).if).toBe('matrix.shard == \'iphone-lifecycle\'')
    expect(stepByCommand(phoneFeaturesUI).if).toBe('matrix.shard == \'iphone-features\'')
    expect(stepByCommand(padLayout).if).toBe('matrix.shard == \'ipad\'')
    expect(stepByCommand(padPlaytest).if).toBe('matrix.shard == \'ipad\'')
    for (const command of [phoneAudioUI, phonePlaytestUI, phoneLifecycleUI, phoneFeaturesUI])
      expectCommandBefore(shards, phoneBoot, command)
    expectCommandBefore(shards, padBoot, padLayout)
    expectCommandBefore(shards, padLayout, padPlaytest)
    expect(commands).not.toContain('node apps/studio-ios/scripts/simulator-destinations.mjs --boot')
    const shardResults = shards.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'))!
    expect(shardResults.with?.name).toBe(`studio-ios-ui-$${'{'}{ matrix.shard }}`)
    expect(shardResults.with?.overwrite).toBe(true)
  })

  it('keeps Pages production builds and packed Agent installation checks', () => {
    const ci = readWorkflow('ci')
    expectCommandBefore(ci.jobs['studio-pages-build'], 'pnpm install --frozen-lockfile', 'pnpm studio:build')
    expect(runCommands(ci.jobs['studio-pages-build'])).toContain('test -f apps/studio/dist/index.html && test -f apps/studio/dist/sw.js')
    expectCommandBefore(ci.jobs['vrm-pages-build'], 'pnpm install --frozen-lockfile', 'pnpm run build:advjs && pnpm plugins:build && pnpm run vrm:build')
    expect(runCommands(ci.jobs['vrm-pages-build'])).toContain('test -f editor/vrm/dist/index.html && test -f editor/vrm/dist/sw.js')
    expect(runCommands(ci.jobs['agent-install-smoke'])).toContain('pnpm vitest run tests/launch/agent-install-smoke.test.ts --reporter=default')
  })

  it('preserves frozen installs, current cache actions, and the fail-closed aggregate for main', () => {
    const workflows = ['ci', 'demo', 'docs'].map(readWorkflow)
    const ci = workflows[0]
    for (const workflow of workflows) {
      expect(workflow.on.push?.branches).toEqual(['main'])
      expect(workflow.on.pull_request?.branches).toEqual(['main'])
      for (const [jobName, job] of Object.entries(workflow.jobs)) {
        const commands = runCommands(job)
        const installs = !['launch-required', 'studio-changes'].includes(jobName)
        if (installs) {
          expect(commands).toContain('pnpm install --frozen-lockfile')
          expectCurrentActions(job)
          expectCurrentLts(job)
        }
        for (const step of job.steps) {
          if (step.uses?.startsWith('actions/cache@'))
            expect(step.uses).toBe('actions/cache@v6')
        }
        expect(commands.filter(command => /(?:^|\n)\s*(?:npm|npx)\s/u.test(command))).toEqual([])
        expect(job['continue-on-error']).toBeUndefined()
      }
    }
    const iosWorkflow = readWorkflow('studio-ios')
    for (const job of Object.values(iosWorkflow.jobs)) {
      for (const step of job.steps) {
        if (step.uses?.startsWith('actions/cache@'))
          expect(step.uses).toBe('actions/cache@v6')
      }
    }
    const required = ci.jobs['launch-required']
    expect(required.if).toBe('always()')
    expect(required.needs).toEqual(Object.keys(LAUNCH_CHECKS))
    expect(Object.keys(ci.jobs).filter(name => name !== 'launch-required')).toEqual(required.needs)
    expect(runCommands(required)).toEqual(['node scripts/ci/launch-required.mjs'])
    for (const name of ['studio-unit', 'studio-pages-build']) {
      expect(ci.jobs[name].needs).toBe('studio-changes')
      expect(ci.jobs[name].if).toBe('needs.studio-changes.outputs.studio == \'true\'')
    }
    for (const manual of [false, true]) {
      const expandedJobs = Object.values(ci.jobs).reduce(
        (count, job) => count + Object.values(job.strategy?.matrix ?? {}).reduce((product, values) => {
          const entries = Array.isArray(values) ? values : platforms(values, manual)
          return product * entries.length
        }, 1),
        0,
      )
      expect(expandedJobs).toBeLessThanOrEqual(manual ? 10 : 9)
    }
  })
})
