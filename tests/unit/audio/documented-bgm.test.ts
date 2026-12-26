import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mdParseSync } from '@advjs/parser'
import { describe, expect, it } from 'vitest'
import { compileProject } from '../../../packages/core/src/project'
import { createAdvRuntime } from '../../../packages/core/src/runtime'

function bgmExamples(guide: string) {
  const source = readFileSync(resolve(import.meta.dirname, '../../../docs/guide', guide), 'utf8')
  return mdParseSync(source).children.flatMap((node) => {
    // Match operations, not the audio migration map's bgm/... asset IDs.
    if (node.type !== 'code' || !/\btype["']?\s*:\s*["']?bgm\b/u.test(node.value))
      return []
    // AdvScript examples already contain their own inner fences.
    return node.lang === 'yaml' ? source.slice(node.position!.start.offset, node.position!.end.offset) : node.value
  })
}

function compileExample(content: string, format: 'adv-md' | 'flow' = 'adv-md') {
  const assets = [
    ['bgm/summer-day', 'bgm'],
    ['bgm/star-revelation', 'bgm'],
    ['audio_019d137e-7abc-7000-8000-000000000001', 'bgm'],
    ['audio_019d137e-7abc-7000-8000-000000000002', 'ambience'],
    ['audio_019d137e-7abc-7000-8000-000000000003', 'sfx'],
  ].map(([id, kind]) => ({ id, type: 'audio', kind, path: `audio/${id}.wav` }))

  return compileProject({ files: {
    'adv.config.json': JSON.stringify({ id: 'bgm-guide', root: 'adv', format }),
    'adv/settings/game.json': JSON.stringify({ title: 'BGM' }),
    'adv/assets.json': JSON.stringify({ schemaVersion: 2, id: 'bgm-guide', defaultProfile: 'local', profiles: { local: { provider: 'project' } }, assets }),
    [format === 'flow' ? 'adv/chapters/intro.chapter.json' : 'adv/chapters/intro.adv.md']: content,
  } })
}

describe('documented BGM operations', () => {
  it.each([
    ['advscript/code.md', 'bgm/summer-day', 2],
    ['audio.md', 'bgm/summer-day', 2],
    ['runtime/presentation.md', 'bgm/star-revelation', 2],
    ['authoring-music.md', 'bgm/summer-day', 1],
  ] as const)('compiles and applies the BGM instructions in %s', async (guide, assetId, count) => {
    const examples = bgmExamples(guide)
    expect(examples).toHaveLength(count)
    const content = examples.map((example, index) => `${example}\n\n> Scene ${index}`).join('\n\n')
    const { diagnostics, project } = await compileExample(content)
    expect(diagnostics).toEqual([])
    const runtime = createAdvRuntime({ program: project.program! })
    expect((await runtime.start()).state.stage.audio.bgm?.assetId).toBe(assetId)
    if (count === 2)
      expect((await runtime.next()).state.stage.audio.bgm).toBeNull()
  })

  it('compiles the audio node from the Flow guide', async () => {
    const examples = bgmExamples('flow-projects.md')
    expect(examples).toHaveLength(1)
    const chapter = { schemaVersion: 1, id: 'intro', title: 'Intro', nodes: [JSON.parse(examples[0]!), { id: 'listen', type: 'narration', text: 'Listen' }] }
    const { diagnostics, project } = await compileExample(JSON.stringify(chapter), 'flow')
    expect(diagnostics).toEqual([])
    const runtime = createAdvRuntime({ program: project.program! })
    expect((await runtime.start()).state.stage.audio.bgm?.assetId).toBe('audio_019d137e-7abc-7000-8000-000000000001')
  })

  it.each(['name: summer-day', 'src: /audio/summer-day.wav', 'stop: true', 'bgmSrc: music.wav', 'url: /music.wav'])('rejects legacy BGM with %s', async (field) => {
    const { diagnostics, project } = await compileExample(['```yaml', 'type: bgm', field, '```'].join('\n'))
    expect(project.program).toBeUndefined()
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'ADV_AUDIO_LEGACY_OPERATION', severity: 'error' }))
  })
})
