import { createProjectTemplateFiles, indexProjectContent } from '@advjs/core/project'
import { parseCharacterMd, parseLocationMd, parseSceneMd } from '@advjs/parser'
import { describe, expect, it } from 'vitest'
import { call } from '../src/index'

async function result(operation: string, input: object) {
  const response = JSON.parse(await call(operation, JSON.stringify(input)))
  expect(response.ok).toBe(true)
  return response.result
}

describe('native authoring and shared readers', () => {
  it('opens Web Studio scene images from split catalogs in the form and native player', async () => {
    const path = 'adv/scenes/pier.md'
    const id = 'background/pier'
    const files = {
      'adv.config.json': '{"format":"adv-md","root":"adv"}',
      'adv/chapters/start.adv.md': '> 船开了。',
      [path]: '---\nid: pier\nname: 渡口\ntype: image\nassetId: background/pier\n---\n',
      'adv/assets.json': JSON.stringify({
        schemaVersion: 2,
        id: 'ferry',
        defaultProfile: 'remote',
        profiles: {
          remote: { provider: 'http', baseUrl: 'https://example.invalid/' },
          local: { provider: 'project', root: 'adv/assets', fallback: 'remote' },
        },
        includes: ['assets/backgrounds.json'],
      }),
      'adv/assets/backgrounds.json': JSON.stringify({
        schemaVersion: 2,
        assets: [{ id, type: 'image', kind: 'background', path: 'pier.webp' }],
      }),
    }
    const input = { kind: 'scene', path, source: files[path] }
    const baseUrl = 'advjs-player://project/'
    const player = await result('project.playerConfig', { files, baseUrl, native: true })
    expect(player.diagnostics.filter((item: { severity: string }) => item.severity === 'error')).toEqual([])
    expect(player.gameConfig.scenes).toContainEqual(expect.objectContaining({ id: 'pier', src: `${baseUrl}adv/assets/pier.webp` }))
    expect(await result('project.sceneImage', { files, id })).toEqual({ path: 'adv/assets/pier.webp' })
    expect(await result('project.sceneImage', { files, id: 'missing' })).toEqual({})
    const renamed = await result('authoring.update', { ...input, data: { name: '小渡口' } })
    expect(parseSceneMd(renamed.text)).toMatchObject({ name: '小渡口', assetId: id })
    expect(renamed.text).not.toContain('src:')
    const replaced = await result('authoring.update', { ...input, data: { src: 'adv/new.webp', assetId: null } })
    expect(parseSceneMd(replaced.text).src).toBe('adv/new.webp')
    expect(replaced.text).not.toContain('assetId:')
    for (const asset of [{ state: 'rejected', path: 'pier.webp' }, { url: 'https://example.invalid/pier.webp' }, { path: '../pier.webp' }]) {
      files['adv/assets/backgrounds.json'] = JSON.stringify({ schemaVersion: 2, assets: [{ id, type: 'image', kind: 'background', ...asset }] })
      expect(await result('project.sceneImage', { files, id })).toEqual({})
    }
    expect(await result('project.sceneImage', { files: {}, id })).toEqual({})
    const direct = await result('project.playerConfig', {
      files: { ...files, [path]: replaced.text },
      baseUrl,
      native: true,
    })
    expect(direct.gameConfig.scenes).toContainEqual(expect.objectContaining({ id: 'pier', src: `${baseUrl}adv/new.webp` }))
  })

  it('validates a library source with the shared project rules and preserves its text', async () => {
    const source = '---\nid: 梅\nname: 小梅\nfuture: true\n---\n\n## 笔记\n\n手写正文。\n'
    expect(await result('authoring.libraryCharacter', { id: '梅', source })).toEqual({
      name: '小梅',
      id: '梅',
      path: 'adv/characters/梅.character.md',
      source,
    })
    for (const id of ['lin', '../梅']) {
      const invalid = JSON.parse(await call('authoring.libraryCharacter', JSON.stringify({ id, source })))
      expect(invalid).toMatchObject({ ok: false, error: { code: 'ENGINE_AUTHORING_INVALID' } })
    }
  })

  it('updates a display name over the existing source and leaves stable references intact', async () => {
    const source = '---\nid: lin\nname: 林\nfuture: { flags: [2, 3] }\n---\n\n## 外貌\n\n蓝衣。\n\n## 其他笔记\n\n手写正文 🌙\n'
    const path = 'adv/characters/import-origin.character.md'
    const { text } = await result('authoring.update', { kind: 'character', path, source, data: { name: '林夕' } })
    expect(parseCharacterMd(text)).toMatchObject({ id: 'lin', name: '林夕', appearance: '蓝衣。' })
    expect(text).toMatch(/future:\n {2}flags:/u)
    expect(text.slice(text.indexOf('\n\n## 外貌'))).toBe(source.slice(source.indexOf('\n\n## 外貌')))
  })

  it('round trips the independent location and scene fields', async () => {
    const location = '---\nid: quay\nname: 码头\nlinkedCharacters: [lin]\nlinkedScenes: [sunset]\ndefaultImagePrompt: 雾港\nfutureIndex: 2\n---\n\n地理资料\n'
    const { text: updated } = await result('authoring.update', { kind: 'location', path: 'adv/locations/quay.md', source: location, data: { name: '东码头' } })
    const parsed = parseLocationMd(updated)
    expect(parsed).toMatchObject({ name: '东码头', linkedCharacters: ['lin'], linkedScenes: ['sunset'], description: '地理资料' })
    expect(updated).toContain('futureIndex: 2')
    const scene = '---\nid: sunset\nname: 傍晚\n---\n'
    const { text } = await result('authoring.update', { kind: 'scene', path: 'adv/scenes/sunset.md', source: scene, data: { linkedLocation: parsed.id, imagePrompt: parsed.defaultImagePrompt } })
    expect(parseSceneMd(text)).toMatchObject({ linkedLocation: 'quay', imagePrompt: '雾港' })
  })

  it('indexes every speaker in the shared school-romance template', () => {
    const files = Object.fromEntries(createProjectTemplateFiles('school-romance', '校园恋爱').map(({ path, content }) => [path, content]))
    const names = new Set(indexProjectContent({ files }).characters.map(character => character.name))
    const speakers = [...files['adv/chapters/01.adv.md'].matchAll(/^@(\S+)$/gmu)].map(match => match[1])
    expect(new Set(speakers)).toEqual(names)
  })
})
