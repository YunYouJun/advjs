import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { compileMarkdownProgram } from '../../packages/core/src/compiler'
import { stops } from './journey'

async function compile(file: string, chapter: string, id: string) {
  const content = await readFile(new URL(`./${file}.adv.md`, import.meta.url), 'utf8')
  const result = await compileMarkdownProgram({ id, chapters: [{ id: chapter, content }] })
  if (!result.program || result.diagnostics.some(d => d.severity === 'error'))
    throw new Error(`${file}: ${JSON.stringify(result.diagnostics)}`)
  await writeFile(new URL(`./${file}.json`, import.meta.url), `${JSON.stringify(result.program, null, 2)}\n`)
}

async function main() {
  await compile('letter', 'letter', 'star-letter')
  for (const stop of stops)
    await compile(`postcards/${stop}`, `post-${stop}`, `star-letter-post-${stop}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
