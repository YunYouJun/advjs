// @vitest-environment node

import type { Rolldown } from 'vite'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { advScriptPlugin } from '@advjs/core/vite'
import { createAdvRuntime, defineAdvPlugin } from '@advjs/runtime'
import { build } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'

const tempDirs: string[] = []

async function createTempProject() {
  const dir = await mkdtemp(join(tmpdir(), 'advjs-vite-script-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0))
    await rm(dir, { recursive: true, force: true })
})

describe('@advjs/core/vite advScriptPlugin', () => {
  it('compiles dynamically imported .adv.md into a lazy chunk without compiler code and passes ?raw through', async () => {
    const root = await createTempProject()
    const storyText = [
      '## Opening {#start}',
      '',
      '@Alice',
      'Hello from Vite plugin!',
      '',
      '```yaml',
      'type: end',
      '```',
      '',
    ].join('\n')
    await writeFile(join(root, 'story.adv.md'), storyText)
    await writeFile(
      join(root, 'main.ts'),
      [
        'export async function loadStory() {',
        '  const [{ default: program }, { default: raw }] = await Promise.all([',
        '    import(\'./story.adv.md\'),',
        '    import(\'./story.adv.md?raw\'),',
        '  ])',
        '  return { program, raw }',
        '}',
        '',
      ].join('\n'),
    )

    const result = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [advScriptPlugin()],
      build: {
        write: false,
        minify: false,
        lib: {
          entry: join(root, 'main.ts'),
          formats: ['es'],
          fileName: 'main',
        },
      },
    })

    const output = (Array.isArray(result) ? result : [result])
      .filter((item): item is Rolldown.RolldownOutput => 'output' in item)
      .flatMap(item => item.output)
    const chunks = output.filter(item => item.type === 'chunk')
    const mainChunk = chunks.find(item => item.isEntry)
    const storyChunk = chunks.find(item => !item.isEntry && item.code.includes('Hello from Vite plugin!'))

    expect(mainChunk).toBeDefined()
    expect(storyChunk).toBeDefined()
    expect(mainChunk!.code).not.toContain('Hello from Vite plugin!')

    const combined = chunks.map(item => item.code).join('\n')
    expect(combined).not.toContain('compileMarkdownProgram')
    expect(combined).not.toContain('remark-parse')
    expect(combined).not.toContain('unified')
    expect(combined).toContain('## Opening {#start}')
  })

  it('supports resolveSource, addWatchFile, concurrent distinct options, and Windows-style paths', async () => {
    const plugin = advScriptPlugin({
      resolveSource({ path, code, addWatchFile }) {
        if (path.endsWith('/alpha.adv.md')) {
          addWatchFile('/virtual/shared-alpha.adv.md')
          return {
            id: 'alpha-program',
            chapters: [{ id: 'alpha', content: code, sourcePath: 'alpha.adv.md' }],
            requiredPlugins: { host: '1.0.0' },
          }
        }
        if (path.endsWith('/beta.adv.md')) {
          addWatchFile('/virtual/shared-beta.adv.md')
          return {
            id: 'beta-program',
            chapters: [{ id: 'beta', content: code, sourcePath: 'beta.adv.md' }],
          }
        }
        return null
      },
    })

    const watched: string[] = []
    const transform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform!.handler
    const ctx = { addWatchFile: (file: string) => watched.push(file) } as any

    const [alpha, beta, skipped, raw, url, inline] = await Promise.all([
      transform.call(ctx, '@A\nAlpha\n', 'C:\\game\\stories\\alpha.adv.md'),
      transform.call(ctx, '@B\nBeta\n', '/game/stories/beta.adv.md'),
      transform.call(ctx, '@C\nSkip\n', '/game/stories/ignored.adv.md'),
      transform.call(ctx, '@A\nAlpha\n', '/game/stories/alpha.adv.md?raw'),
      transform.call(ctx, '@A\nAlpha\n', '/game/stories/alpha.adv.md?url'),
      transform.call(ctx, '@A\nAlpha\n', '/game/stories/alpha.adv.md?inline'),
    ])

    expect(skipped).toBeNull()
    expect(raw).toBeNull()
    expect(url).toBeNull()
    expect(inline).toBeNull()
    expect(watched).toEqual(expect.arrayContaining(['/virtual/shared-alpha.adv.md', '/virtual/shared-beta.adv.md']))

    const alphaCode = typeof alpha === 'string' ? alpha : alpha!.code
    const betaCode = typeof beta === 'string' ? beta : beta!.code
    expect(alphaCode).toContain('"id":"alpha-program"')
    expect(alphaCode).toContain('"host":"1.0.0"')
    expect(betaCode).toContain('"id":"beta-program"')
  })

  it('throws when compiler returns no program even with warning-only diagnostics, while allowing valid warning-only plugin scripts', async () => {
    const onDiagnostics = vi.fn()
    const plugin = advScriptPlugin({
      requiredPlugins: { host: '1.0.0' },
      variables: { flag: false },
      onDiagnostics,
    })
    const transform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform!.handler
    const ctx = { addWatchFile: () => {} } as any

    const executableOnly = [
      '```js',
      'state.variables.flag = true',
      '```',
      '',
    ].join('\n')
    await expect(transform.call(ctx, executableOnly, '/game/exec.adv.md')).rejects.toThrow('ADV_RUNTIME_EXECUTABLE_SCRIPT')

    const withPluginAction = [
      '@Guide',
      'Choose an option.',
      '',
      '- [Ping](#done)',
      '',
      '  ```yaml',
      '  id: ping',
      '  actions:',
      '    - type: host/ping',
      '  ```',
      '',
      '## Done {#done}',
      '',
      '```yaml',
      'type: end',
      '```',
      '',
    ].join('\n')
    const valid = await transform.call(ctx, withPluginAction, '/game/plugin.adv.md')
    expect(typeof valid === 'string' ? valid : valid?.code).toContain('"id":"plugin"')
    expect(onDiagnostics).toHaveBeenCalled()

    const badYaml = ['```yaml', 'type: [unterminated', '```', ''].join('\n')
    await expect(transform.call(ctx, badYaml, '/game/bad.adv.md')).rejects.toThrow(/bad\.adv\.md:\d.*ADV_RUNTIME_PARSE_ERROR/u)

    const underscoreOut = await transform.call(ctx, '@A\nIntro\n', '/game/_intro.adv.md')
    const plainIntroOut = await transform.call(ctx, '@A\nIntro\n', '/game/intro.adv.md')
    const underscoreJson = JSON.parse((typeof underscoreOut === 'string' ? underscoreOut : underscoreOut!.code).replace(/^export default\s+/u, ''))
    const plainIntroJson = JSON.parse((typeof plainIntroOut === 'string' ? plainIntroOut : plainIntroOut!.code).replace(/^export default\s+/u, ''))
    expect(underscoreJson.id).toMatch(/^intro-[a-f0-9]{8}$/u)
    expect(plainIntroJson.id).toBe('intro')
    expect(underscoreJson.id).not.toBe(plainIntroJson.id)

    const caseSensitive = [
      '@A',
      'Start',
      '',
      '- [Finish](SceneA#done)',
      '',
      '  ```yaml',
      '  id: go',
      '  ```',
      '',
      '## Done {#done}',
      '',
      '```yaml',
      'type: end',
      '```',
      '',
    ].join('\n')
    const sceneOut = await transform.call(ctx, caseSensitive, '/game/SceneA.adv.md')
    expect(typeof sceneOut === 'string' ? sceneOut : sceneOut?.code).toContain('"id":"SceneA"')

    const parseProgram = (out: string | { code: string } | null | undefined) =>
      JSON.parse((typeof out === 'string' ? out : out!.code).replace(/^export default\s+/u, ''))
    const prologueJson = parseProgram(await transform.call(ctx, '@A\nPrologue\n', '/game/序章.adv.md'))
    const epilogueJson = parseProgram(await transform.call(ctx, '@A\nEpilogue\n', '/game/尾声.adv.md'))
    expect(prologueJson.id).toMatch(/^story-[a-f0-9]{8}$/u)
    expect(epilogueJson.id).toMatch(/^story-[a-f0-9]{8}$/u)
    expect(prologueJson.id).not.toBe(epilogueJson.id)

    const ch1Json = parseProgram(await transform.call(ctx, '@A\nSame\n', '/game/第1章.adv.md'))
    const act1Json = parseProgram(await transform.call(ctx, '@A\nSame\n', '/game/第1幕.adv.md'))
    expect(ch1Json.id).toMatch(/^1-[a-f0-9]{8}$/u)
    expect(act1Json.id).toMatch(/^1-[a-f0-9]{8}$/u)
    expect(ch1Json.id).not.toBe(act1Json.id)
    const hostPlugin = defineAdvPlugin({ name: 'host', version: '1.0.0' })
    const ch1Runtime = createAdvRuntime({ program: ch1Json, plugins: [hostPlugin] })
    const act1Runtime = createAdvRuntime({ program: act1Json, plugins: [hostPlugin] })
    await ch1Runtime.start()
    expect(() => act1Runtime.restore(ch1Runtime.snapshot())).toThrow()

    const sceneAJson = parseProgram(await transform.call(ctx, '@A\nSame\n', '/game/场景A.adv.md'))
    const finaleAJson = parseProgram(await transform.call(ctx, '@A\nSame\n', '/game/终局A.adv.md'))
    expect(sceneAJson.id).not.toBe(finaleAJson.id)
  })

  it('detects cross-directory ID collisions, supports repeated dev transforms, and allows options.programId', async () => {
    const colliding = advScriptPlugin()
    const collidingTransform = typeof colliding.transform === 'function' ? colliding.transform : colliding.transform!.handler
    const collidingBuildStart = typeof colliding.buildStart === 'function' ? colliding.buildStart : colliding.buildStart!.handler
    const ctx = { addWatchFile: () => {} } as any

    const first = await collidingTransform.call(ctx, '@A\nFirst\n', '/game/a/intro.adv.md')
    const repeated = await collidingTransform.call(ctx, '@A\nUpdated\n', '/game/a/intro.adv.md')
    expect(typeof first === 'string' ? first : first?.code).toContain('"id":"intro"')
    expect(typeof repeated === 'string' ? repeated : repeated?.code).toContain('Updated')
    await expect(collidingTransform.call(ctx, '@A\nSecond\n', '/game/b/intro.adv.md')).rejects.toThrow(/Duplicate ADV\.JS program ID "intro"/u)

    collidingBuildStart.call(ctx, {} as any)
    const afterReset = await collidingTransform.call(ctx, '@A\nSecond\n', '/game/b/intro.adv.md')
    expect(typeof afterReset === 'string' ? afterReset : afterReset?.code).toContain('"id":"intro"')

    const custom = advScriptPlugin({
      programId: ({ path }) => path.endsWith('/a/intro.adv.md') ? 'chapter-a' : 'chapter-b',
    })
    const customTransform = typeof custom.transform === 'function' ? custom.transform : custom.transform!.handler
    const customA = await customTransform.call(ctx, '@A\nA\n', '/game/a/intro.adv.md')
    const customB = await customTransform.call(ctx, '@B\nB\n', '/game/b/intro.adv.md')
    expect(typeof customA === 'string' ? customA : customA?.code).toContain('"id":"chapter-a"')
    expect(typeof customB === 'string' ? customB : customB?.code).toContain('"id":"chapter-b"')
  })

  it('preserves fog-harbor program IDs and hashes when compiling examples/2d-rpg via advScriptPlugin', async () => {
    const { harborSource, deliverySource } = await import('../../../examples/2d-rpg/compile')
    const harborFile = resolve('examples/2d-rpg/src/harbor.adv.md')
    const deliveryFile = resolve('examples/2d-rpg/src/delivery.adv.md')
    const plugin = advScriptPlugin({
      resolveSource({ path, code, addWatchFile }) {
        if (path.endsWith('/harbor.adv.md'))
          return harborSource(code)
        if (path.endsWith('/delivery.adv.md'))
          return deliverySource(code, addWatchFile)
        return null
      },
    })
    const transform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform!.handler
    const ctx = { addWatchFile: () => {} } as any
    const harborOut = await transform.call(ctx, await readFile(harborFile, 'utf8'), harborFile)
    const deliveryOut = await transform.call(ctx, await readFile(deliveryFile, 'utf8'), deliveryFile)
    const harborJson = JSON.parse((typeof harborOut === 'string' ? harborOut : harborOut!.code).replace(/^export default\s+/u, ''))
    const deliveryJson = JSON.parse((typeof deliveryOut === 'string' ? deliveryOut : deliveryOut!.code).replace(/^export default\s+/u, ''))

    expect(harborJson.id).toBe('fog-harbor')
    expect(harborJson.hash).toBe('b13b318a308c8f2149a2901a442845fc41e93b1e02fde39b6061af35c3f64d3b')
    expect(deliveryJson.id).toBe('fog-harbor-delivery')
    expect(Object.keys(deliveryJson.chapters)).toEqual(['delivery', 'letter', 'ending'])
  })
})
