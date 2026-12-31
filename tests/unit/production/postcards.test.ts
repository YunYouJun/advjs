import type { Post } from '../../../demo/star-letter/postcards'
import { readFile } from 'node:fs/promises'
import { createAdvRuntime } from '@advjs/runtime'
import { expect, it } from 'vitest'
import { stops } from '../../../demo/star-letter/journey'
import { canReadPost, finishPost, loadPost, postVariables, replyKeys } from '../../../demo/star-letter/postcards'
import { parseTicket, ticketFor } from '../../../demo/star-letter/ticket'
import { runStoryRoutes } from '../../../packages/core/src/authoring'
import { compileMarkdownProgram } from '../../../packages/core/src/compiler'

const endings = {
  tram: [16, 21],
  romance: [17, 22],
  book: [17, 22],
  life: [17, 22],
  fantasy: [17, 22],
  scifi: [17, 22],
  letter: [38, 44],
}

for (const [i, stop] of stops.entries()) {
  it(`compiles both replies from the ${stop} postcard and checks continuation from every line`, async () => {
    const program = await loadPost(stop)
    const content = await readFile(new URL(`../../../demo/star-letter/postcards/${stop}.adv.md`, import.meta.url), 'utf8')
    const compiled = await compileMarkdownProgram({ id: `star-letter-post-${stop}`, chapters: [{ id: `post-${stop}`, content }] })
    expect(compiled.program).toEqual(program)
    for (const value of [true, false]) {
      const replies = Object.fromEntries(replyKeys.slice(0, i).map(key => [key, value]))
      const post: Post = { replies, reading: value }
      const initialVariables = postVariables(value, post)
      const report = await runStoryRoutes({ program, sourceMap: compiled.sourceMap, initialVariables }, [1, 2].map(n => ({
        name: `${stop}-${n}`,
        steps: [{ choiceId: `choice-${n}` }],
        verifySaves: true,
        expect: {
          end: `post-${stop}#node-${endings[stop][n - 1]}`,
          variables: stop === 'letter' ? undefined : { reply: n === 1 },
        },
      })))
      expect(report.choices.missing).toEqual([])
      expect(report.ends.hit).toBe(2)
      if (stop === 'letter') {
        for (let k = 0; k < replyKeys.length; k++) {
          expect(report.nodes.covered).toContain(`post-letter#node-${4 + k * 4 + (value ? 0 : 2)}`)
          expect(report.nodes.missing).toContain(`post-letter#node-${4 + k * 4 + (value ? 2 : 0)}`)
        }
      }
      else {
        expect(finishPost(i, post, value)?.replies[replyKeys[i]]).toBe(value)
      }
      const game = createAdvRuntime({ program, initialVariables })
      await game.start()
      const ticket = ticketFor(Array.from<boolean>({ length: i }).fill(value), game.snapshot(), post)
      expect(parseTicket(JSON.stringify(ticket))).toEqual(ticket)
      if (i > 0) {
        const swapped = { ...post, replies: { ...replies, signed: !value } }
        expect(() => parseTicket(JSON.stringify({ ...ticket, post: swapped }))).toThrow()
      }
      expect(() => parseTicket(JSON.stringify({ ...ticket, post: { replies, reading: !value } }))).toThrow()
    }
  })
}

it('requires six replies for the bonus, accepts negative replies and rejects future keys', async () => {
  const empty = { replies: {} }
  expect(canReadPost('letter', empty)).toBe(false)
  expect(canReadPost('letter', { replies: Object.fromEntries(replyKeys.map(key => [key, false])) })).toBe(true)
  expect(canReadPost('tram', { ...empty, reading: false })).toBe(false)
  expect(finishPost(2, empty, undefined)).toEqual(empty)
  expect(() => finishPost(2, { ...empty, reading: true }, undefined)).toThrow()
  const game = createAdvRuntime({ program: await loadPost('tram'), initialVariables: postVariables(true) })
  await game.start()
  const future = ticketFor([], game.snapshot(), { replies: { spoke: true }, reading: true })
  expect(() => parseTicket(JSON.stringify(future))).toThrow()
})
