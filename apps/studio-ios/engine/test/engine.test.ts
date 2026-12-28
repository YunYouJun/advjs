import type { GoldenCase } from '../golden/cases'
import { readFile } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import * as yaml from 'js-yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import capturedMedia from '../../../../packages/agent/test/fixtures/creative-media-author-host.json'
import { affectsNativeStudio } from '../../../../scripts/ci/studio-changes.mjs'
import { buildEngine, findForbiddenGlobals } from '../build'
import { createGoldenCases, runGoldenCases } from '../golden/cases'
import { loadEngineSandbox } from '../golden/sandbox'
import { call, ENGINE_API_VERSION } from '../src/index'
import { ENGINE_SIZE_BUDGET_BYTES, repoRoot } from '../workspace'

const EXPECTED_OPERATIONS = [
  'assets.normalizeManifest',
  'assets.readManifest',
  'audio.bindMarkdown',
  'audio.brief',
  'audio.import',
  'audio.initialize',
  'audio.library',
  'audio.mixer',
  'audio.remove',
  'audio.review',
  'audio.update',
  'authoring.characterCSV',
  'authoring.characterSummary',
  'authoring.create',
  'authoring.import',
  'authoring.libraryCharacter',
  'authoring.list',
  'authoring.read',
  'authoring.update',
  'authoring.voiceBinding',
  'chapter.branchGraph',
  'chapter.parseAst',
  'chapter.path',
  'content.parse',
  'content.stringify',
  'engine.info',
  'host.selfTest',
  'package.inspect',
  'package.plan',
  'package.standalone',
  'project.applyPatches',
  'project.authoringProgram',
  'project.canonicalRevision',
  'project.compile',
  'project.fixReferences',
  'project.fromTemplate',
  'project.imagePath',
  'project.index',
  'project.legacyChapters',
  'project.playerConfig',
  'project.readCover',
  'project.reviewStoryProposal',
  'project.sceneImage',
  'project.setCover',
  'project.slug',
  'project.storyNodeContext',
  'project.templates',
  'project.validate',
]

function frontmatterKeys(source: string): string[] {
  const match = /^---\n([\s\S]*?)\n---/u.exec(source.trimStart())
  const data = match ? yaml.load(match[1]) : {}
  return data && typeof data === 'object' ? Object.keys(data) : []
}

function body(source: string): string {
  const match = /^---\n[\s\S]*?\n---([\s\S]*)$/u.exec(source.trimStart())
  return (match ? match[1] : source).trim()
}

let cases: GoldenCase[]
let expected: Record<string, string>

beforeAll(async () => {
  cases = await createGoldenCases(call)
  expected = await runGoldenCases(call, cases)
})

describe('creative team project handoff', () => {
  function result(name: string) {
    const response = JSON.parse(expected[name])
    expect(response.ok, name).toBe(true)
    return response.result
  }

  it('compiles all five captured project states and keeps the frozen two-ending entry', () => {
    for (const name of ['creative-baseline', 'creative-art', 'creative-voice-registered', 'creative-voice-selected', 'creative-flow-voice'])
      expect(result(`compile:${name}`).diagnostics.filter((item: { severity: string }) => item.severity === 'error'), name).toEqual([])
    const program = result('compile:creative-baseline').project.program
    expect(program.entry).toEqual({ chapterId: 'station', nodeId: 'arrival' })
    const options = Object.values(program.chapters.station.nodes).flatMap((node: any) => node.kind === 'choices' ? node.data.options : [])
    expect(options.map((option: any) => option.target)).toEqual([
      { chapterId: 'stay', nodeId: 'ending-stay' },
      { chapterId: 'leave', nodeId: 'ending-leave' },
    ])
  })

  it('preserves adopted image catalog metadata without certifying native image display', () => {
    const catalog = result('compile:creative-art').project.assets
    expect(catalog.assets).toContainEqual(expect.objectContaining({
      id: 'character/xiaoyun/default',
      characterId: 'xiaoyun',
      expression: 'default',
      sha256: '0013ad9b2e00141cfc089e4bbb8a299f3dd26d6f81f0f159d04557682420d9e1',
      bytes: 39460,
      width: 619,
      height: 619,
      mimeType: 'image/webp',
    }))
    expect(catalog.profiles.local).toEqual({ provider: 'project', root: 'adv/assets' })
  })

  it('keeps unselected audio out of playback and resolves selected Markdown/Flow takes by stable line ID', () => {
    const registered = result('player:creative-voice-registered').gameConfig.audio
    expect(registered.assets).toEqual({})
    expect(registered.voiceLedger.lines).toEqual({})
    for (const [name, lineId] of [
      ['creative-voice-selected', 'line_01900400-0000-7000-8000-000000000001'],
      ['creative-flow-voice', 'line_01900400-0000-7000-8000-000000000002'],
    ]) {
      const config = result(`player:${name}`).gameConfig
      const audio = config.audio
      expect(Object.keys(audio.voiceLedger.lines)).toEqual([lineId])
      const binding = audio.voiceLedger.lines[lineId].locales['zh-CN']
      expect(binding.takes).toHaveLength(1)
      expect(binding.selectedTake).toBe(binding.takes[0].id)
      expect(audio.assets[binding.takes[0].assetId]).toMatchObject({
        src: expect.stringMatching(/^advjs-player:\/\/project\/adv\/assets\/voice\/creative\/.+\.wav$/u),
        sha256: '538922a9bbfe31ecd95ab1f8457041d01bdcb0ae8e007fa0253a25bea1177c3e',
        bytes: 125740,
        mime: 'audio/wav',
      })
      expect(config.characters[0].voiceProfile).toBeUndefined()
    }
  })

  it('retains author voice settings on character edits and reports old audio after dialogue changes', () => {
    const source = capturedMedia.voice.adopted['adv/characters/lin.character.md']
    expect(result('character:creative-voice-unchanged')).toBe(source)
    const edited = result('character:creative-voice-edit')
    expect(edited).toContain('林舟（作者修改）')
    expect(edited).toContain('voiceId: Tingting')
    expect(edited).toContain('speakingStyle: 平静')
    expect(edited).toContain('本机系统语音外部制作示例。')
    const stale = result('player:creative-voice-stale')
    expect(stale.diagnostics).toContainEqual(expect.objectContaining({ code: 'VOICE_STALE', severity: 'warning', file: 'adv/audio/voice-ledger.json' }))
    expect(stale.gameConfig.audio.voiceLedger.lines[capturedMedia.voice.lineId].locales['zh-CN'].selectedTake).toBe(capturedMedia.voice.takeId)
  })
})

describe('engine bundle', () => {
  it('keeps Node, DOM and missing JavaScriptCore globals out of the closure', async () => {
    const debug = await buildEngine({ minify: false })
    expect(findForbiddenGlobals(debug.code)).toEqual([])
    expect(debug.packages.map(item => item.name)).not.toContain('vue')
  })

  it('stays within the size budget', async () => {
    const engine = await buildEngine()
    expect(engine.bytes).toBeLessThanOrEqual(ENGINE_SIZE_BUDGET_BYTES)
  })

  it('runs the native Studio CI job for every workspace source it bundles', async () => {
    const { metafile } = await buildEngine()
    const sources = Object.keys(metafile.inputs)
      .filter(path => !path.includes('node_modules/'))
      .map(path => relative(repoRoot, resolve(path)).split(sep).join('/'))
    expect(sources.length).toBeGreaterThan(0)
    expect(sources.filter(path => !affectsNativeStudio(path))).toEqual([])
  })

  it('returns byte-identical responses in a JavaScriptCore-like sandbox', async () => {
    const sandbox = loadEngineSandbox((await buildEngine()).code)
    const bundled = await runGoldenCases(sandbox.call, cases)
    const mismatches = cases.filter(item => bundled[item.name] !== expected[item.name]).map(item => item.name)
    expect(mismatches).toEqual([])
    // Only the prelude's documented shims and the entry point leak into the global scope.
    expect(sandbox.globals.filter(name => !name.startsWith('__zod_'))).toEqual(
      ['AdvEngine', 'TextDecoder', 'TextEncoder', 'atob', 'btoa', 'crypto', 'structuredClone'],
    )
  })
})

describe('engine contract', () => {
  it('resolves an image through a split project catalog without a URL global', () => {
    expect(JSON.parse(expected['image:round-trip'])).toMatchObject({
      ok: true,
      result: { path: 'adv/assets/characters/xiaoyun.webp' },
    })
  })

  it('publishes a stable, versioned operation list', () => {
    const info = JSON.parse(expected.info)
    expect(info).toEqual({
      ok: true,
      apiVersion: ENGINE_API_VERSION,
      result: { apiVersion: 1, operations: EXPECTED_OPERATIONS, plugins: { 'star-map': '1.0.0', 'civilization': '1.0.0' } },
    })
  })

  it('answers every golden case, failing only the deliberate error cases', () => {
    const failures = cases.filter(item => !JSON.parse(expected[item.name]).ok).map(item => item.name)
    expect(failures.length).toBeGreaterThan(0)
    expect(failures.every(name => name.startsWith('error:'))).toBe(true)
    expect(cases.filter(item => item.name.startsWith('error:')).every(item => failures.includes(item.name))).toBe(true)
  })

  it('reports errors with stable codes only', () => {
    for (const name of ['error:audio-kind-missing', 'error:audio-kind-unknown'])
      expect(JSON.parse(expected[name]).error.field).toBe('metadata.kind')
    const codes = Object.fromEntries(cases
      .filter(item => item.name.startsWith('error:'))
      .map(item => [item.name, JSON.parse(expected[item.name]).error.code]))
    expect(codes).toEqual({
      'error:audio-kind-missing': 'ENGINE_AUDIO_INVALID',
      'error:audio-kind-unknown': 'ENGINE_AUDIO_INVALID',
      'error:unknown-operation': 'ENGINE_UNKNOWN_OPERATION',
      'error:prototype-operation': 'ENGINE_UNKNOWN_OPERATION',
      'error:invalid-json': 'ENGINE_INVALID_JSON',
      'error:non-object': 'ENGINE_INVALID_INPUT',
      'error:array': 'ENGINE_INVALID_INPUT',
      'error:missing-files': 'ENGINE_INVALID_INPUT',
      'error:file-not-text': 'ENGINE_INVALID_INPUT',
      'error:content-type': 'ENGINE_INVALID_INPUT',
      'error:content-invalid': 'ENGINE_CONTENT_INVALID',
      'error:yaml-invalid': 'ENGINE_CONTENT_INVALID',
      'error:project-format': 'ENGINE_PROJECT_INVALID',
      'error:game-settings': 'ENGINE_PROJECT_INVALID',
      'error:package-manifest-missing': 'ENGINE_CONTENT_INVALID',
      'error:package-manifest-json': 'ENGINE_CONTENT_INVALID',
      'error:package-manifest-fields': 'ENGINE_CONTENT_INVALID',
    })
  })
})

describe('content round trips', () => {
  async function source(name: string) {
    return readFile(resolve(repoRoot, name.slice(name.indexOf(':') + 1)), 'utf8')
  }

  it('returns every unchanged document byte for byte', async () => {
    const unchanged = cases.filter(item => item.name.startsWith('stringify-unchanged:'))
    expect(unchanged.length).toBeGreaterThan(60)
    for (const item of unchanged)
      expect(JSON.parse(expected[item.name]).result, item.name).toBe(await source(item.name))
  })

  it('keeps unknown frontmatter keys and bodies when authors edit fields', async () => {
    const edited = cases.filter(item => item.name.startsWith('stringify-edited:'))
    for (const item of edited) {
      const original = await source(item.name)
      const output: string = JSON.parse(expected[item.name]).result
      for (const key of frontmatterKeys(original))
        expect(frontmatterKeys(output), `${item.name} lost ${key}`).toContain(key)
      if (!item.name.endsWith('.character.md'))
        expect(body(output), item.name).toBe(body(original))
    }
  })

  it('keeps unknown character sections and author preamble', () => {
    const output: string = JSON.parse(expected['stringify-edited:apps/studio-ios/engine/fixtures/round-trip/adv/characters/xiaoyun.character.md']).result
    expect(output).toContain('favoriteSnack: 葵花籽')
    expect(output).toContain('作者在标题之前写的说明，任何客户端都应保留。')
    expect(output).toContain('## 灵感来源\n\n一个未知小节，任何客户端都应保留。')
    expect(output).toContain('## 性格\n\n改写后的性格。')
    expect(output).toContain('targetId: ghost')
    expect(output).toContain('smile:\n    src: assets/characters/xiaoyun-smile.webp')
  })
})

describe('project operations', () => {
  it('indexes a snapshot with the same discovery rules as Studio', () => {
    const index = JSON.parse(expected['index:round-trip']).result
    expect(index.chapters.map((chapter: { file: string }) => chapter.file)).toEqual(['adv/chapters/one.adv.md', 'adv/chapters/two.adv.md'])
    expect(index.characters.map((character: { id: string }) => character.id)).toEqual(['hamster', 'xiaoyun'])
    // An asset manifest replaces document-based audio, as in Studio.
    expect(index.audios).toEqual([{ file: 'adv/assets.json#bgm/theme', name: 'Theme', assetId: 'bgm/theme', duration: 20, tags: ['night'] }])
  })

  it('validates with located issues and repairs broken links', () => {
    const validation = JSON.parse(expected['validate:round-trip']).result
    expect(validation.passed).toBe(false)
    expect(validation.issues).toContainEqual({ type: 'error', category: 'character', file: 'adv/chapters/two.adv.md', message: '陌生人' })
    const fixed = JSON.parse(expected['fix:round-trip']).result
    expect(Object.keys(fixed.writes).sort()).toEqual(['adv/characters/xiaoyun.character.md', 'adv/locations/home.md', 'adv/scenes/balcony.md'])
    expect(fixed.writes['adv/locations/home.md']).not.toContain('attic')
    expect(fixed.writes['adv/locations/home.md']).toContain('mapPin')
  })

  it('locates authoring diagnostics in the unsaved buffer', () => {
    const result = JSON.parse(expected['authoring-override:round-trip']).result
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'ADV_RUNTIME_UNKNOWN_TARGET',
      file: 'adv/chapters/one.adv.md',
      line: 3,
    }))
  })

  it('normalizes music source pages without WHATWG URL', () => {
    const manifest = JSON.parse(expected['manifest:round-trip']).result
    expect(manifest.path).toBe('adv/assets.json')
    expect(manifest.manifest.assets.find((asset: { id: string }) => asset.id === 'bgm/theme').music.source.url).toBe('https://suno.com/song/round-trip')
  })

  it('maps legacy chapter folders like the CLI', () => {
    const legacy = JSON.parse(expected['legacy:hamster-public-md']).result
    expect(legacy.chapters.length).toBeGreaterThan(0)
    expect(Object.keys(legacy.files)).toContain('adv/settings/game.json')
    expect(JSON.parse(expected['compile:hamster-public-md']).ok).toBe(true)
  })

  it('prepares every native starter template for offline compilation', async () => {
    const { result } = JSON.parse(await call('project.templates', '{}'))
    for (const templateId of [...result.templates, result.quickStart]) {
      const { result: { files } } = JSON.parse(await call('project.fromTemplate', JSON.stringify({
        templateId,
        name: '本机试玩',
        playable: true,
      })))
      const player = JSON.parse(await call('project.playerConfig', JSON.stringify({
        files,
        baseUrl: 'advjs-player://project/',
        native: true,
      })))
      expect(player.ok, templateId).toBe(true)
      expect(player.result.diagnostics.filter((item: { severity: string }) => item.severity === 'error'), templateId).toEqual([])
      expect(player.result.program.entry.chapterId, templateId).toBe('01')
      expect(Object.keys(player.result.sourceMap.nodes).length, templateId).toBeGreaterThan(0)
    }
  })

  it('creates projects from the shared templates', () => {
    const templates = JSON.parse(expected.templates).result
    expect(templates.templates).toEqual(['visual-novel-starter', 'school-romance', 'mystery-detective', 'fantasy-adventure', 'modern-urban'])
    for (const id of [...templates.templates, templates.quickStart]) {
      const files = JSON.parse(expected[`template:${id}`]).result.files
      expect(Object.keys(files)).toContain('README.md')
      expect(files['README.md']).toContain('# 星海 Story 1')
      expect(Object.keys(files).some(path => path.endsWith('.adv.md'))).toBe(true)
    }
    expect(expected['template:unknown-template']).toBe(expected['template:visual-novel-starter'])
  })

  it('derives slugs like Web Studio', () => {
    expect(JSON.parse(expected['slug:mixed']).result).toEqual({ slug: 'my-星海-story', valid: true })
    expect(JSON.parse(expected['slug:symbols']).result).toEqual({ slug: '', valid: false })
  })

  it('plans portable packages with the Web manifest and safe paths only', () => {
    const plan = JSON.parse(expected['package:round-trip']).result
    expect(plan.manifest).toEqual({
      name: '往返样例',
      version: '1.0.0',
      exportedAt: '2026-10-21T00:00:00.000Z',
      stats: { characters: 2, chapters: 2, scenes: 2, audios: 1, knowledge: 0 },
    })
    const paths = plan.entries.map((entry: { path: string }) => entry.path)
    expect(paths).toContain('adv.config.json')
    expect(paths).toContain('adv/assets/characters.json')
    expect(paths).toContain('adv/assets/bgm/theme.m4a')
    expect(paths.every((path: string) => path === 'adv.config.json' || path.startsWith('adv/'))).toBe(true)
    const inspected = JSON.parse(expected['package-inspect:valid']).result
    expect(inspected.unsafePaths).toEqual(['../escape.md', '/absolute.md', 'adv/.git/config', 'adv\\windows.md', 'C:/drive.md', 'adv//empty.md'])
  })

  it('plans standalone static bundles with shared shell files and escaped metadata', async () => {
    const response = JSON.parse(await call('package.standalone', JSON.stringify({
      files: {
        'adv/settings/game.json': JSON.stringify({
          description: 'Night <script> & "story"',
          cover: 'adv/assets/cover/cover.png',
        }),
        'adv/chapters/01.adv.md': '> Hello.\n',
      },
      paths: ['adv/settings/game.json', 'adv/chapters/01.adv.md', 'adv/assets/cover/cover.png'],
      name: 'My <Story>',
      exportedAt: '2026-10-21T00:00:00.000Z',
    })))
    expect(response.ok).toBe(true)
    expect(response.result.slug).toBe('my-story')
    expect(response.result.filename).toBe('my-story-standalone.zip')
    expect(response.result.entries.map((e: { path: string }) => e.path)).toEqual([
      'adv/assets/cover/cover.png',
      'adv/chapters/01.adv.md',
      'adv/settings/game.json',
    ])
    const shell = response.result.shellFiles
    expect(Object.keys(shell).sort()).toEqual(['README.md', '_redirects', 'index.html', 'manifest.webmanifest', 'vercel.json'])
    expect(shell['index.html']).toContain('<title>My &lt;Story&gt; — ADV.JS</title>')
    expect(shell['index.html']).toContain('Night &lt;script&gt; &amp; &quot;story&quot;')
    expect(shell['index.html']).toContain('<img src="adv/assets/cover/cover.png"')
    expect(shell._redirects).toContain('/index.html')
    expect(JSON.parse(shell['vercel.json']).rewrites[0].destination).toBe('/index.html')
    expect(JSON.parse(shell['manifest.webmanifest'])).toMatchObject({
      name: 'My <Story>',
      description: 'Night <script> & "story"',
      display: 'standalone',
    })
  })

  it('analyzes chapter branch graph for native canvas rendering', async () => {
    const response = JSON.parse(await call('chapter.branchGraph', JSON.stringify({
      content: [
        '【Harbor】',
        '> The lantern flickers.',
        '',
        '- [Follow beacon](#beacon)',
        '- [Stay here](#harbor-end)',
        '',
        '【Beacon】 {#beacon}',
        '> Safe at last.',
      ].join('\n'),
    })))
    expect(response.ok).toBe(true)
    expect(response.result.sceneCount).toBe(2)
    expect(response.result.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'start', kind: 'start' }),
      expect.objectContaining({ kind: 'scene', label: 'Harbor' }),
      expect.objectContaining({ kind: 'choices' }),
      expect.objectContaining({ kind: 'option', label: 'Follow beacon' }),
      expect.objectContaining({ kind: 'option', label: 'Stay here' }),
      expect.objectContaining({ kind: 'scene', label: 'Beacon' }),
    ]))
    expect(response.result.edges.length).toBeGreaterThanOrEqual(4)
  })

  it('builds bounded story node AI context with canonical projectRevision', async () => {
    const response = JSON.parse(await call('project.storyNodeContext', JSON.stringify({
      files: {
        'adv.config.json': JSON.stringify({ id: 'engine-ctx', root: 'adv' }),
        'adv/settings/game.json': JSON.stringify({
          title: 'Engine Context',
          entryChapterId: 'ch1',
          chapters: [
            { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
            { id: 'ch2', sources: ['chapters/ch2.adv.md'] },
          ],
        }),
        'adv/chapters/ch1.adv.md': [
          '---',
          'title: 第一章',
          'plotSummary: 引擎测试摘要',
          '---',
          '',
          '# 开场 {#start}',
          '',
          '> 欢迎。',
          '',
          '- [下一章](ch2#next)',
        ].join('\n'),
        'adv/chapters/ch2.adv.md': '# 下一章 {#next}\n\n> 到达。\n',
      },
      chapterId: 'ch1',
    })))
    expect(response.ok).toBe(true)
    expect(response.result.schemaVersion).toBe(1)
    expect(response.result.projectRevision).toMatch(/^sha256:[a-f0-9]{64}$/u)
    expect(response.result.plotSummary).toBe('引擎测试摘要')
    expect(response.result.outgoing.some((edge: any) => edge.crossChapter && edge.to.chapterId === 'ch2')).toBe(true)
    expect(response.result.markdown).toContain('# ADV.JS Story Context')
  })

  it('reviews Markdown story proposals with semantic diff, revision guard, and path allowlist', async () => {
    const files = {
      'adv.config.json': JSON.stringify({ id: 'engine-prop', root: 'adv' }),
      'adv/settings/game.json': JSON.stringify({
        title: 'Engine Proposal',
        entryChapterId: 'ch1',
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': '# 开场 {#start}\n\n> 旧台词。\n',
    }
    const ctx = JSON.parse(await call('project.storyNodeContext', JSON.stringify({ files, chapterId: 'ch1' })))
    const revision = ctx.result.projectRevision as string

    const ok = JSON.parse(await call('project.reviewStoryProposal', JSON.stringify({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: revision,
        summary: 'Update opening line',
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: '# 开场 {#start}\n\n> 新台词。\n',
        }],
      },
    })))
    expect(ok.ok).toBe(true)
    expect(ok.result.canApply).toBe(true)
    expect(ok.result.writes).toHaveLength(1)
    expect(ok.result.nodeChanges.length).toBeGreaterThan(0)

    const stale = JSON.parse(await call('project.reviewStoryProposal', JSON.stringify({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: `sha256:${'0'.repeat(64)}`,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: '# 开场 {#start}\n\n> 新台词。\n',
        }],
      },
    })))
    expect(stale.ok).toBe(true)
    expect(stale.result.canApply).toBe(false)
    expect(stale.result.writes).toEqual([])
    expect(stale.result.blockedReasons[0]).toContain('ADV_STORY_PROPOSAL_REVISION_MISMATCH')

    const forbidden = JSON.parse(await call('project.reviewStoryProposal', JSON.stringify({
      files,
      proposal: {
        schemaVersion: 1,
        projectRevision: revision,
        patches: [{
          kind: 'raw-text',
          path: 'adv.config.json',
          content: '{}',
        }],
      },
    })))
    expect(forbidden.ok).toBe(false)
    expect(forbidden.error.code).toBe('ENGINE_CONTENT_INVALID')
  })

  it('supports native projects without adv.config.json in both story context and proposal review', async () => {
    const files = {
      'adv/settings/game.json': JSON.stringify({
        title: 'Native Project',
        entryChapterId: 'ch1',
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': '# 开场 {#start}\n\n> 原生项目测试。\n',
    }
    const ctx = JSON.parse(await call('project.storyNodeContext', JSON.stringify({
      files,
      chapterId: 'ch1',
      native: true,
    })))
    expect(ctx.ok).toBe(true)
    expect(ctx.result.anchor.chapterId).toBe('ch1')

    const review = JSON.parse(await call('project.reviewStoryProposal', JSON.stringify({
      files,
      native: true,
      proposal: {
        schemaVersion: 1,
        projectRevision: ctx.result.projectRevision,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: '# 开场 {#start}\n\n> 原生项目已更新。\n',
        }],
      },
    })))
    expect(review.ok).toBe(true)
    expect(review.result.canApply).toBe(true)
    expect(review.result.writes).toHaveLength(1)
  })

  it('computes canonical projectRevision even when the baseline project has compilation errors', async () => {
    const brokenFiles = {
      'adv/settings/game.json': JSON.stringify({
        title: 'Broken Baseline',
        entryChapterId: 'ch1',
        chapters: [{ id: 'ch1', sources: ['chapters/ch1.adv.md'] }],
      }),
      'adv/chapters/ch1.adv.md': '# 开场 {#start}\n\n- [坏链接](#missing)\n',
    }
    const rev = JSON.parse(await call('project.canonicalRevision', JSON.stringify({
      files: brokenFiles,
      native: true,
    })))
    expect(rev.ok).toBe(true)
    expect(rev.result.projectRevision).toMatch(/^sha256:[\da-f]{64}$/u)

    const fixedReview = JSON.parse(await call('project.reviewStoryProposal', JSON.stringify({
      files: brokenFiles,
      native: true,
      proposal: {
        schemaVersion: 1,
        projectRevision: rev.result.projectRevision,
        patches: [{
          kind: 'raw-text',
          path: 'adv/chapters/ch1.adv.md',
          content: '# 开场 {#start}\n\n> 已修复。\n',
        }],
      },
    })))
    expect(fixedReview.ok).toBe(true)
    expect(fixedReview.result.beforeErrorCount).toBeGreaterThan(0)
    expect(fixedReview.result.afterErrorCount).toBe(0)
    expect(fixedReview.result.canApply).toBe(true)
  })
})
