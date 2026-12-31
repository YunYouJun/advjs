import type { RuntimeProgram } from '@advjs/runtime'
import { readFile } from 'node:fs/promises'
import { runtimeAddressKey } from '@advjs/runtime'
import { expect, it } from 'vitest'
import { prints } from '../../../demo/star-letter/album'
import { chapter, names, stops, transitions } from '../../../demo/star-letter/journey'
import english from '../../../demo/star-letter/locales/en.json'
import { loadPost, postTitles } from '../../../demo/star-letter/postcards'

const shell: Record<string, string> = english

function addresses(program: RuntimeProgram) {
  const keys: string[] = []
  for (const { id: chapterId, nodes } of Object.values(program.chapters)) {
    for (const { id: nodeId, kind, data } of Object.values(nodes)) {
      const key = runtimeAddressKey({ chapterId, nodeId })
      if (kind === 'dialog' || kind === 'narration') {
        keys.push(key)
        if (data?.character)
          expect(shell[String(data.character)]).toBeTruthy()
      }
      else if (kind === 'choices') {
        for (const choice of data?.options as { id: string }[])
          keys.push(`${key}/${choice.id}`)
      }
    }
  }
  return keys.sort()
}

for (const stop of stops) {
  it(`translates all visible nodes and all choices for ${stop} and its letter at their exact revisions`, async () => {
    for (const postcard of [true, false]) {
      const program = postcard ? await loadPost(stop) : (await chapter(stop)).program
      const id = postcard ? `post-${stop}` : stop
      const file = new URL(`../../../demo/star-letter/locales/en/${id}.en.json`, import.meta.url)
      const { hash, lines } = JSON.parse(await readFile(file, 'utf8'))
      expect(hash).toBe(program.hash)
      expect(Object.keys(lines).sort()).toEqual(addresses(program))
      expect(Object.values(lines).every(v => typeof v === 'string' && v.trim())).toBe(true)
    }
  })
}

it('covers all station names, bridges, optional letters, album captions and endings', () => {
  const titles = [...names, ...transitions.flat(), ...Object.values(postTitles), ...prints.flatMap(item => [item.title, item.note])]
  for (const text of titles)
    expect(shell[text], text).toBeTruthy()
})
