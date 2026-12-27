import { describe, expect, it } from 'vitest'
import { indexProjectBgm } from '../../../packages/core/src/project/bgm'
import { compileProject } from '../../../packages/core/src/project/compile'

const start = { type: 'bgm', action: 'set', asset: 'rain', gain: 0.35 }
const stop = { type: 'bgm', action: 'clear', fade: { out: 300 } }
const files = {
  'adv.config.json': JSON.stringify({ id: 'bgm', root: 'adv', format: 'adv-md' }),
  'adv/assets.json': JSON.stringify({
    schemaVersion: 2,
    id: 'soundtrack',
    defaultProfile: 'local',
    profiles: { local: { provider: 'project', root: 'adv/assets' } },
    assets: [
      { id: 'rain', title: '雨', type: 'audio', kind: 'bgm', path: 'rain.wav' },
      { id: 'sun', type: 'audio', kind: 'bgm', path: 'sun.wav' },
      { id: 'door', type: 'audio', kind: 'sfx', path: 'door.wav' },
    ],
  }),
}
function block(operation: object) {
  return ['```advnode', JSON.stringify([operation]), '```'].join('\n')
}

describe('project BGM index', () => {
  it('distinguishes actual track uses, unused music, and branch-independent stops across chapters', async () => {
    const compilation = await compileProject({
      files: {
        ...files,
        'adv/chapters/intro.adv.md': `# 起点\n\n${block(start)}\n\n出门。`,
        'adv/chapters/outro.adv.md': `${block(start)}\n\n回家。\n\n${block(stop)}`,
      },
    })
    const index = indexProjectBgm(compilation)
    expect(index.complete).toBe(true)
    expect(index.tracks.map(track => track.id)).toEqual(['rain', 'sun'])
    expect(index.tracks[0]!.cues).toMatchObject([
      { chapterId: 'intro', source: { path: 'adv/chapters/intro.adv.md', line: 3 }, operation: start },
      { chapterId: 'outro', source: { path: 'adv/chapters/outro.adv.md', line: 1 }, operation: start },
    ])
    expect(index.tracks[1]!.cues).toEqual([])
    expect(index.stops).toMatchObject([{ chapterId: 'outro', source: { line: 7 }, operation: stop }])
  })

  it('reports the exact authored node for native Flow and marks incomplete compilations', async () => {
    const path = 'adv/chapters/intro.chapter.json'
    const document = {
      ...files,
      'adv.config.json': JSON.stringify({ id: 'bgm', root: 'adv', format: 'flow' }),
      [path]: JSON.stringify({ schemaVersion: 1, id: 'intro', title: '雨', nodes: [
        { id: 'cue', type: 'audio', operations: [start] },
        { id: 'end', type: 'end' },
      ] }),
    }
    const index = indexProjectBgm(await compileProject({ files: document }))
    expect(index.complete).toBe(true)
    expect(index.tracks[0]!.cues).toMatchObject([{ chapterTitle: '雨', nodeId: 'cue', source: { path }, operation: start }])
    expect(indexProjectBgm(await compileProject({ files: { ...document, [path]: '{}' } })).complete).toBe(false)
  })
})
