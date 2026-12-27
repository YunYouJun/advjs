// @vitest-environment node

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mdParseSync } from '@advjs/parser'
import { describe, expect, it } from 'vitest'
import { compileProject } from '../../../packages/core/src/project'
import { createAdvRuntime } from '../../../packages/core/src/runtime'

function documentedProject() {
  const source = readFileSync(resolve(import.meta.dirname, '../../../docs/ai/formats.md'), 'utf8')
  const files: Record<string, string> = {}
  for (const block of mdParseSync(source).children) {
    if (block.type !== 'code' || !block.meta)
      continue
    // The VitePress tab label is the exact path the reader saves.
    const path = /^\[([^\]]+)\]$/u.exec(block.meta)?.[1]
    if (path) {
      expect(files).not.toHaveProperty([path])
      files[path] = block.value
    }
  }
  return files
}

describe('documented AI authoring project', () => {
  it('discovers the two Markdown chapters and resolves the documented character and scene without a legacy index', async () => {
    const files = documentedProject()
    expect(Object.keys(files)).toHaveLength(6)
    const { diagnostics, sourceMap, project } = await compileProject({ files })
    expect(diagnostics).toEqual([])
    expect(sourceMap).toMatchObject({
      config: 'adv.config.json',
      gameConfig: 'adv/settings/game.json',
      chapters: { start: ['adv/chapters/start.adv.md'], arrival: ['adv/chapters/arrival.adv.md'] },
      characters: { cheng: 'adv/characters/cheng.character.md' },
      scenes: { pier: 'adv/scenes/pier.md' },
    })
    expect(project.program?.entry.chapterId).toBe('start')
  })

  it.each([
    ['choice-1', 'arrival', '回家的地图', '回家的路'],
    ['choice-2', 'start', '另一杯热茶', '灯下的晚茶'],
  ])('plays %s through its final narration to its own explicit ending', async (choice, chapterId, narration, ending) => {
    const { project } = await compileProject({ files: documentedProject() })
    const runtime = createAdvRuntime({ program: project.program! })
    await runtime.start()
    expect(runtime.current?.data?.text).toContain('你的票')
    await runtime.next()
    expect(runtime.state.status).toBe('waiting-choice')
    await runtime.choose(choice)
    expect(runtime.state.cursor.chapterId).toBe(chapterId)
    expect(runtime.current?.kind).toBe('narration')
    expect(runtime.current?.data?.text).toContain(narration)
    await runtime.next()
    expect(runtime.state.status).toBe('ended')
    expect(runtime.current?.data?.text).toBe(ending)
  })

  it.each([
    ['@阿澄', '@陌生人', 'ADV_PROJECT_UNKNOWN_CHARACTER'],
    ['【渡口', '【山顶', 'ADV_PROJECT_UNKNOWN_SCENE'],
    ['arrival#shore', 'arrival#missing', 'ADV_RUNTIME_UNKNOWN_TARGET'],
  ])('rejects a broken reference to %s in the actual example', async (before, after, code) => {
    const files = documentedProject()
    const path = 'adv/chapters/start.adv.md'
    files[path] = files[path]!.replace(before, after)
    const { diagnostics, project } = await compileProject({ files })
    expect(project.program).toBeUndefined()
    expect(diagnostics).toContainEqual(expect.objectContaining({ path, code, severity: 'error' }))
  })
})
