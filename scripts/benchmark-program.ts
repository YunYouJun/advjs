import type { RuntimeProgram } from '../packages/runtime/src'
import { strict as assert } from 'node:assert'
import { hashRuntimeProgram } from '../packages/core/src/compiler/hash'
import { compileMarkdownProgram } from '../packages/core/src/compiler/markdown'

/** Each chapter has an exit and, except for the last, a route to the next station. */
export async function compileBenchmark(chapters: number, length: number) {
  const sources = Array.from({ length: chapters }, (_, chapter) => {
    const lines = Array.from({ length: length - 8 }, (_, i) => `> 第${chapter}站第${i}封信，小云把车票藏在一颗星星里。`)
    const choices = ['- [寄出回信](#letter)']
    if (chapter + 1 < chapters)
      choices.unshift(`- [下一站](c${chapter + 1}#arrival)`)
    return {
      id: `c${chapter}`,
      content: [
        `【车站${chapter}，白天，内景】 {#arrival}`,
        `\`\`\`yaml\ntype: background\nname: station-${chapter}\n\`\`\``,
        '\`\`\`yaml\ntype: actions\nactions:\n  - type: variables/increment\n    key: visits\n\`\`\`',
        ...lines,
        choices.join('\n'),
        '## 回信 {#letter}',
        `> 你把第${chapter}站的星光寄回了云乐坊。`,
        '\`\`\`yaml\ntype: end\n\`\`\`',
      ].join('\n\n'),
    }
  })
  const start = performance.now()
  const compiled = await compileMarkdownProgram({ id: 'benchmark', chapters: sources })
  const compileMs = performance.now() - start
  assert.ok(compiled.program, JSON.stringify(compiled.diagnostics.slice(0, 5)))
  const { hash, ...body } = compiled.program
  const hashStart = performance.now()
  const verified = await hashRuntimeProgram(body)
  const hashMs = performance.now() - hashStart
  assert.equal(hash, verified)
  const count = Object.values(body.chapters).reduce((sum, item) => sum + item.order.length, 0)
  assert.equal(count, chapters * length)
  return { program: compiled.program, compileMs, hashMs, nodes: count, sourceMap: compiled.sourceMap }
}

export function buildExitRoutes(program: RuntimeProgram) {
  return Object.values(program.chapters).map((chapter, i) => {
    const end = Object.values(chapter.nodes).find(node => node.kind === 'end')!
    return {
      name: chapter.id,
      steps: [...Array.from({ length: i }, () => ({ label: '下一站' })), { label: '寄出回信' }],
      expect: { end: `${chapter.id}#${end.id}`, variables: { visits: i + 1 } },
    }
  })
}
