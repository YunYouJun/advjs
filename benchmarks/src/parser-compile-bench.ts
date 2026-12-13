import type { AdvAst, AdvProjectFileMap } from '@advjs/types'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { compileProject, indexProjectContent } from '@advjs/core/project'
import { parseAst, projectGlossarySource } from '@advjs/parser'

function buildChapterMarkdown(chapterIndex: number): string {
  const lines: string[] = [
    `# Chapter ${chapterIndex + 1}`,
    '',
    '```adv',
    `scene: { id: "scene-${chapterIndex % 5}", transition: "fade" }`,
    '```',
    '',
  ]

  for (let i = 0; i < 16; i++) {
    const idSuffix = `${chapterIndex}-${i}`
    const glossaryNote = i % 4 === 0 ? ` [^term-${chapterIndex % 4}]` : ''
    lines.push(`**Heroine**: Line ${idSuffix} speaks calmly about the academy.${glossaryNote}`)
    lines.push(`**Protagonist**: Reply ${idSuffix} confirms the schedule for tomorrow.`)
  }

  lines.push(
    '',
    `- [Continue chapter ${chapterIndex + 1}](#next-${chapterIndex})`,
    `- [Inspect clues](#clues-${chapterIndex})`,
    '',
    `## Next {#next-${chapterIndex}}`,
    '',
    `Narration inspects chapter ${chapterIndex + 1} cleanly.`,
    '',
    `## Clues {#clues-${chapterIndex}}`,
    '',
    `Narration closes chapter ${chapterIndex + 1} cleanly.`,
  )

  return lines.join('\n')
}

function buildSyntheticProject(chapterCount = 50): {
  files: AdvProjectFileMap
  glossary: string
  sampleChapter: string
} {
  const glossary = [
    '[^term-0]: **Academy** — Coastal boarding school in the southern ward.',
    '[^term-1]: Ordinary plain definition without rich markup.',
    '[^term-2]: Archive of *starlight* instrumentation.',
    '[^term-3]: Harbor ferry operating every half hour.',
  ].join('\n\n')

  const files: Record<string, string> = {
    'adv.config.json': JSON.stringify({
      id: 'bench-project',
      format: 'adv-md',
      root: 'adv',
      entryChapterId: 'chapter-01',
    }),
    'adv/settings/game.json': JSON.stringify({
      title: 'Benchmark Story',
      entryChapterId: 'chapter-01',
      chapters: Array.from({ length: chapterCount }, (_, index) => {
        const pad = String(index + 1).padStart(2, '0')
        return {
          id: `chapter-${pad}`,
          title: `Chapter ${index + 1}`,
          sources: [`chapters/chapter-${pad}.adv.md`],
        }
      }),
    }),
    'adv/glossary.md': glossary,
    'adv/characters/heroine.character.md': '---\nid: heroine\nname: Heroine\n---\n',
    'adv/characters/protagonist.character.md': '---\nid: protagonist\nname: Protagonist\n---\n',
  }

  for (let s = 0; s < 5; s++) {
    files[`adv/scenes/scene-${s}.md`] = [
      '---',
      `id: scene-${s}`,
      `name: Scene ${s}`,
      'type: image',
      '---',
      '',
    ].join('\n')
  }

  let sampleChapter = ''
  for (let c = 0; c < chapterCount; c++) {
    const pad = String(c + 1).padStart(2, '0')
    const content = buildChapterMarkdown(c)
    if (c === 0)
      sampleChapter = content
    files[`adv/chapters/chapter-${pad}.adv.md`] = content
  }

  return { files, glossary, sampleChapter }
}

async function measureMs(label: string, iterations: number, fn: () => Promise<void> | void) {
  await fn() // warmup
  const start = performance.now()
  for (let i = 0; i < iterations; i++)
    await fn()
  const totalMs = performance.now() - start
  const perOpMs = totalMs / iterations
  process.stdout.write(`${label}: total=${totalMs.toFixed(2)}ms avg=${perOpMs.toFixed(2)}ms (${iterations} runs)\n`)
}

async function main() {
  const { files, glossary, sampleChapter } = buildSyntheticProject(50)
  const plainChapter = Array.from({ length: 30 }, (_, i) => `**Heroine**: Plain dialogue line ${i}.`).join('\n\n')

  await measureMs('parseAst(sampleChapter with glossary, 50x)', 50, async () => {
    await parseAst(sampleChapter, glossary)
  })

  await measureMs('parseAst(plainChapter no glossary, 100x)', 100, async () => {
    await parseAst(plainChapter)
  })

  const glossaryRefs = new Map<string, string | AdvAst.GlossaryDefinition>([
    ['term-0', { text: 'Academy — Coastal boarding school in the southern ward.', content: [{ type: 'paragraph' as const, children: [{ type: 'strong' as const, children: [{ type: 'text' as const, value: 'Academy' }] }, { type: 'text' as const, value: ' — Coastal boarding school in the southern ward.' }] }] }],
    ['term-1', 'Ordinary plain definition without rich markup.'],
  ])

  await measureMs('projectGlossarySource(sampleChapter, 100x)', 100, () => {
    projectGlossarySource(sampleChapter, glossaryRefs)
  })

  await measureMs('indexProjectContent(50 chapters, 10x)', 10, () => {
    indexProjectContent({ files })
  })

  await measureMs('compileProject(50 chapters, 5x)', 5, async () => {
    const result = await compileProject({ files }, { allowEmptyAssetManifest: true })
    if (result.diagnostics.some(d => d.severity === 'error'))
      throw new Error(`Unexpected compile errors: ${JSON.stringify(result.diagnostics)}`)
  })
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
