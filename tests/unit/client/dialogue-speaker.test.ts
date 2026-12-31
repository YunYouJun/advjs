import type { AdvCharacter, RuntimeNode } from '@advjs/types'
import { describe, expect, it, vi } from 'vitest'
import { dialogueSpeaker, projectDialogueTachies } from '../../../packages/client/runtime/dialogue-speaker'
import { createProgramView } from '../../../packages/client/runtime/program-view'
import { compileMarkdownProgram } from '../../../packages/core/src/compiler'
import { createAdvRuntime } from '../../../packages/core/src/runtime'

const cast: AdvCharacter[] = [
  { id: 'keeper', name: '灯塔守望者', aliases: ['阿汐'], tachies: { default: { src: 'keeper.webp' }, smile: { src: 'smile.webp' } } },
  { id: 'post', name: '邮差', aliases: ['小云'], tachies: { default: { src: 'post.webp' } } },
  { id: 'radio', name: '电台' },
]

async function story(content: string) {
  const { program, diagnostics } = await compileMarkdownProgram({ id: 'voices', chapters: [{ id: 'port', content }] })
  expect(diagnostics.filter(issue => issue.severity === 'error')).toEqual([])
  const runtime = createAdvRuntime({ program: program! })
  const view = createProgramView(program!)
  const sprites = () => Object.fromEntries(projectDialogueTachies(runtime.state, cast, runtime.current, view))
  await runtime.start()
  return { runtime, sprites, view, program: program! }
}

describe('speaker projection', () => {
  it('prefers the canonical ID and otherwise resolves a character name or alias once', () => {
    const node: RuntimeNode = { id: '1', kind: 'dialog', data: { character: '阿汐', speakerId: 'post' } }
    expect(dialogueSpeaker(cast, node)).toBe(cast[1])
    expect(dialogueSpeaker(cast, { ...node, data: { character: '阿汐' } })).toBe(cast[0])
    expect(dialogueSpeaker(cast, { ...node, data: { character: '邮差' } })).toBe(cast[1])
    expect(dialogueSpeaker(cast, { ...node, kind: 'narration' })).toBeUndefined()
    expect(dialogueSpeaker(cast, { ...node, data: { speakerId: 'narrator' } })).toBeUndefined()
  })

  it('switches expressions and speakers with back, forward and restore without adding stage data to a save', async () => {
    const { runtime, sprites } = await story('@阿汐（smile）\n开灯了。\n\n@post（unknown）\n船到港了。\n\n@电台\n收到。\n\n> 雨停了。')
    const first = { keeper: { status: 'smile', position: 'center', automatic: true } }
    expect(sprites()).toEqual(first)
    const saved = runtime.snapshot()
    expect(saved.state.stage.tachies).toEqual({})
    await runtime.next()
    expect(sprites()).toEqual({ post: { status: 'default', position: 'center', automatic: true } })
    runtime.back()
    expect(sprites()).toEqual(first)
    runtime.forward()
    expect(Object.keys(sprites())).toEqual(['post'])
    await runtime.next()
    expect(sprites()).toEqual({})
    await runtime.next()
    expect(sprites()).toEqual({})
    runtime.restore(saved)
    expect(sprites()).toEqual(first)
    expect(runtime.state.stage.tachies).toEqual({})
  })

  it('skips history for immutable chapters without stage commands and still respects mutable edits', async () => {
    const { runtime, view, program } = await story('@小云\n你好。')
    const visited = ['port#pose']
    const scan = vi.spyOn(visited, 'some')
    const state = { ...runtime.state, visited }
    const project = (source: typeof program) => projectDialogueTachies(state, cast, runtime.current, source)
    expect(project(view).has('post')).toBe(true)
    expect(scan).not.toHaveBeenCalled()
    expect(project(program).has('post')).toBe(true)
    program.chapters.port.nodes.pose = { id: 'pose', kind: 'effects', data: { operations: [{ type: 'tachie', exit: ['post'] }] } }
    expect(project(program).has('post')).toBe(false)
    expect(project(view).has('post')).toBe(true)
  })

  it('honors staged expressions and transforms, using a dialogue expression only for an unpinned slot', async () => {
    const enter = { type: 'tachie', enter: [{ name: '阿汐', position: 'left', scale: 0.9, mirror: true }, { name: 'post', position: 'right', status: 'default' }] }
    const exit = { type: 'tachie', exit: ['阿汐', 'post'] }
    const block = (value: unknown) => ['```advnode', JSON.stringify([value]), '```'].join('\n')
    const { runtime, sprites } = await story(['@小云\n等我。', block(enter), '@keeper（smile）\n在这里。', '@邮差（smile）\n看到了。', block(exit), '@小云\n我先走了。'].join('\n\n'))
    expect(sprites().post.automatic).toBe(true)
    await runtime.next()
    const first = sprites()
    expect(first.keeper).toEqual({ status: 'smile', position: 'left', scale: 0.9, mirror: true })
    expect(runtime.state.stage.tachies.阿汐.status).toBe('')
    await runtime.next()
    expect(sprites().keeper.status).toBe('')
    expect(sprites().post).toEqual({ status: 'default', position: 'right' })
    const both = runtime.snapshot()
    await runtime.next()
    expect(sprites()).toEqual({})
    const empty = runtime.snapshot()
    runtime.restore(both)
    expect(Object.keys(sprites())).toEqual(['keeper', 'post'])
    runtime.restore(empty)
    expect(sprites()).toEqual({})
    runtime.back()
    runtime.back()
    runtime.back()
    expect(sprites().post.automatic).toBe(true)
  })
})
