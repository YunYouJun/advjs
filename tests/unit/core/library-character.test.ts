import { projectCharacterPath, readLibraryCharacter } from '@advjs/core'
import { describe, expect, it } from 'vitest'

describe('account character files', () => {
  const source = '---\nid: 梅_01\nname: " 梅 "\ncustom: { season: spring }\n---\n\n## 随笔\n\n不改动这一段。\n'

  it('uses the project character location and preserves the original source', () => {
    expect(readLibraryCharacter(source, '梅_01')).toEqual({
      name: '梅',
      id: '梅_01',
      path: 'adv/characters/梅_01.character.md',
      source,
    })
  })

  it.each(['', '../foo', 'a/b', 'a\\b', '.git', 'x%20', ' x '])('rejects unsafe file IDs %j', (id) => {
    expect(() => projectCharacterPath(id)).toThrow()
  })

  it('requires a matching ID and a valid character file', () => {
    expect(() => readLibraryCharacter(source, '梅_02')).toThrow()
    expect(() => readLibraryCharacter(source.replace(' 梅 ', '  '), '梅_01')).toThrow()
    expect(() => readLibraryCharacter(source.replace('custom:', 'id:'), '梅_01')).toThrow()
    expect(() => readLibraryCharacter('plain text', 'mei')).toThrow()
  })
})
