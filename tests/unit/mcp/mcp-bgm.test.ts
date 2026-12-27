// @vitest-environment node

import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { createMusicMetadata } from '@advjs/audio'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareProjectGame } from '../../../packages/advjs/node/commands/build/project'
import { loadProject } from '../../../packages/advjs/node/project'
import { createAdvRuntime } from '../../../packages/core/src/runtime'
import { createAdvMcpServer } from '../../../packages/mcp-server/src/index'
import { createEditorVoiceDesignFixture } from '../../fixtures/audio/editor-voice-design'

const path = 'adv/chapters/intro.adv.md'
const original = '（下雨了。）\r\n\r\n（雨停了。）\r\n'
const set = { action: 'set', asset: 'rain', gain: 0.4, loop: false, fade: { in: 120, out: 340 } }
const clear = { action: 'clear', fade: { out: 420 } }

describe('bGM management over the MCP transport', () => {
  let fixture: Awaited<ReturnType<typeof createEditorVoiceDesignFixture>>
  let cwd: string
  let client: Client
  const resolve = (file: string) => join(fixture.root, file)
  const read = (file = path) => readFile(resolve(file), 'utf8')
  const write = (file: string, contents: string) => writeFile(resolve(file), contents)

  async function connect(approval?: boolean) {
    const server = createAdvMcpServer({ projectLoader: loadProject })
    const [local, remote] = InMemoryTransport.createLinkedPair()
    const connection = new Client({ name: 'bgm-test', version: '1' }, { capabilities: approval === undefined ? {} : { elicitation: { form: {} } } })
    if (approval !== undefined)
      connection.setRequestHandler(ElicitRequestSchema, async () => ({ action: 'accept' as const, content: { approve: approval } }))
    await Promise.all([server.connect(remote), connection.connect(local)])
    return connection
  }
  beforeEach(async () => {
    cwd = process.cwd()
    fixture = await createEditorVoiceDesignFixture()
    const music = createMusicMetadata({ usage: 'background', source: { type: 'manual' }, brief: { summary: 'PRIVATE_BRIEF' }, rights: { license: 'fixture' } })
    const asset = { id: 'rain', title: '雨', type: 'audio', kind: 'bgm', sha256: fixture.sha256, bytes: fixture.bytes.length, path: 'rain.wav', mimeType: 'audio/wav' }
    const catalog = JSON.parse(await read('adv/assets.json'))
    catalog.assets.push(
      { ...asset, music: { ...music, review: { status: 'approved', sha256: fixture.sha256, reviewedAt: '2026-10-12T08:00:00.000Z' } } },
      { ...asset, id: 'pending', path: 'pending.wav', music },
      { ...asset, id: 'door', kind: 'sfx', path: 'door.wav' },
    )
    await write('adv/assets.json', JSON.stringify(catalog))
    await writeFile(resolve('public/media/rain.wav'), fixture.bytes)
    await writeFile(resolve('public/media/door.wav'), fixture.bytes)
    await write(path, original)
    process.chdir(fixture.root)
    client = await connect()
  })
  afterEach(async () => {
    await client.close()
    process.chdir(cwd)
    await rm(fixture.directory, { recursive: true, force: true })
  })

  async function call(name: string, args: Record<string, unknown> = {}, error?: string) {
    const result = await client.callTool({ name: `adv_bgm_${name}`, arguments: args })
    const block = result.content[0]
    if (block?.type !== 'text')
      throw new Error('Expected JSON text')
    const value = JSON.parse(block.text)
    expect(result.structuredContent).toEqual(value)
    if (error) {
      expect(result.isError).toBe(true)
      expect(value.error.code).toBe(error)
    }
    else {
      expect(value.error).toBeUndefined()
      expect(result.isError).not.toBe(true)
    }
    return value
  }
  async function target(query: string) {
    const list = await call('list', { view: 'targets', query })
    expect(list.total).toBe(1)
    const { chapterId, nodeId } = list.items[0]
    return { projectRevision: list.projectRevision, chapterId, nodeId }
  }
  const apply = (planId: string, error?: string) => call('apply', { planId, confirmed: true }, error)

  it('lists review and references, previews without writing, applies set and clear, then exports the playable recording', async () => {
    const tools = (await client.listTools()).tools.filter(tool => tool.name.startsWith('adv_bgm_'))
    expect(tools.map(tool => tool.annotations?.readOnlyHint)).toEqual([true, true, false])
    const library = await call('list')
    expect(library.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'rain', uses: 0, review: expect.objectContaining({ canBind: true }) }),
      expect.objectContaining({ id: 'pending', review: expect.objectContaining({ canBind: false }) }),
    ]))
    expect(JSON.stringify(library)).not.toContain('PRIVATE_BRIEF')
    const plan = await call('plan', { ...await target('下雨'), change: set })
    expect(plan).toMatchObject({ path, line: 1, before: '' })
    expect(await read()).toBe(original)
    for (const args of [{ confirmed: false }, { confirmed: true, content: 'unexpected' }]) {
      const invalid = await client.callTool({ name: 'adv_bgm_apply', arguments: { planId: plan.planId, ...args } })
      expect(invalid.isError).toBe(true)
      expect(await read()).toBe(original)
    }
    await apply(plan.planId)
    expect(await read()).toBe(plan.after + original)
    await apply(plan.planId, 'ADV_BGM_PLAN_EXPIRED')
    const stop = await call('plan', { ...await target('雨停'), change: clear })
    const result = await apply(stop.planId)
    const cues = await call('list', { view: 'cues' })
    expect(cues.projectRevision).toBe(result.projectRevision)
    expect(cues.items.map((row: { operation: object }) => row.operation)).toEqual([{ type: 'bgm', ...set }, { type: 'bgm', ...clear }])
    expect((await call('list', { asset: 'rain' })).items[0].uses).toBe(1)
    expect((await read()).replaceAll('\r\n', '')).not.toContain('\n')
    const loaded = await loadProject({ root: fixture.root })
    const prepared = await prepareProjectGame(loaded)
    expect(Object.keys(prepared.game.bgm.library!)).toEqual(['rain'])
    expect([...prepared.resources.values()]).toContainEqual(fixture.bytes)
    const runtime = createAdvRuntime({ program: loaded.result.project.program! })
    expect((await runtime.start()).state.stage.audio.bgm).toMatchObject({ assetId: 'rain', gain: 0.4, loop: false, fadeInMs: 120, fadeOutMs: 340 })
    expect((await runtime.next()).state.stage.audio.bgm).toBeNull()
    expect(fixture.calls).toEqual([])
  })

  it('preserves an authored ID, dialogue and mixed effects when replacing a YAML cue', async () => {
    const prefix = '（开场。）\n\n'
    const block = ['```yaml', '- type: bgm', '  id: station', '  action: set', '  asset: rain', '  gain: 0.25', '- type: sfx', '  action: play', '  asset: door', '```'].join('\n')
    const suffix = '\n\n@Hero\n走吧。\n'
    await write(path, prefix + block + suffix)
    const list = await call('list', { view: 'targets', asset: 'rain' })
    expect(list.total).toBe(1)
    const { chapterId, nodeId } = list.items[0]
    const plan = await call('plan', { chapterId, nodeId, projectRevision: list.projectRevision, change: clear })
    expect(plan.before).toBe(block)
    expect(JSON.parse(plan.after.split('\n').slice(1, -1).join('\n'))).toEqual([
      { type: 'bgm', id: 'station', ...clear },
      { type: 'sfx', action: 'play', asset: 'door' },
    ])
    await apply(plan.planId)
    expect(await read()).toBe(prefix + plan.after + suffix)
  })

  it('rejects ambiguous cues, invalid or unapproved assets, unsafe input, and later catalog edits', async () => {
    const address = await target('下雨')
    for (const asset of ['door', 'missing', 'pending']) {
      await call('plan', { ...address, change: { ...set, asset } }, asset === 'pending' ? 'ADV_AUDIO_MUSIC_REVIEW_REQUIRED' : 'ADV_AUDIO_OPERATION_ASSET_KIND')
    }
    for (const change of [{ ...set, src: 'rain.wav' }, { ...clear, asset: 'rain' }, { ...set, gain: 2 }])
      expect((await client.callTool({ name: 'adv_bgm_plan', arguments: { ...address, change } })).isError).toBe(true)
    await call('plan', { ...address, nodeId: '../other', change: clear }, 'ADV_BGM_TARGET_INVALID')
    const plan = await call('plan', { ...address, change: set })
    await write('adv/assets.json', `${await read('adv/assets.json')}\n`)
    await apply(plan.planId, 'ADV_BGM_REVISION_CONFLICT')
    expect(await read()).toBe(original)
    await write(path, ['```advnode', JSON.stringify([{ type: 'bgm', ...set }, { type: 'bgm', ...clear }]), '```', '', original].join('\n'))
    const list = await call('list', { view: 'cues' })
    expect(list.total).toBe(2)
    await call('plan', { projectRevision: list.projectRevision, chapterId: 'intro', nodeId: list.items[0].nodeId, change: set }, 'ADV_BGM_TARGET_INVALID')
  })

  it('respects client refusal, single-session plans, expiry and concurrent source edits', async () => {
    const request = { ...await target('下雨'), change: set }
    const oldPlan = await call('plan', request)
    await client.close()
    client = await connect(false)
    await apply(oldPlan.planId, 'ADV_BGM_PLAN_EXPIRED')
    await apply((await call('plan', request)).planId, 'ADV_BGM_DECLINED')
    expect(await read()).toBe(original)
    await client.close()
    client = await connect(true)
    const expired = await call('plan', request)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(expired.expiresAt))
    try {
      await apply(expired.planId, 'ADV_BGM_PLAN_EXPIRED')
    }
    finally { clock.mockRestore() }
    const next = await call('plan', request)
    await write(path, '作者继续写了新的台词。')
    await apply(next.planId, 'ADV_BGM_REVISION_CONFLICT')
    expect(await read()).toBe('作者继续写了新的台词。')
  })

  it('replaces only the selected Flow operations array and keeps author fields, sibling nodes and sound effects intact', async () => {
    await rm(resolve(path))
    await write('adv.config.json', JSON.stringify({ id: 'editor-jobs', root: 'adv', format: 'flow' }))
    const flowPath = 'adv/chapters/intro.chapter.json'
    const sound = { type: 'sfx', action: 'play', asset: 'door' }
    const document = JSON.stringify({ schemaVersion: 1, id: 'intro', title: 'Intro', nodes: [
      { id: 'intro', type: 'narration', text: '[] } "operations":' },
      { id: 'music', type: 'audio', opaque: { nested: [1, 2] }, operations: [sound, { type: 'bgm', ...set }] },
      { id: 'end', type: 'end' },
    ] }, null, 2)
    await write(flowPath, document)
    const plan = await call('plan', { ...await target('music'), change: clear })
    expect(JSON.parse(plan.after)).toEqual([sound, { type: 'bgm', ...clear }])
    await apply(plan.planId)
    expect(await read(flowPath)).toBe(document.replace(plan.before, plan.after))
  })
})
