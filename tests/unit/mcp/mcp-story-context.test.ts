// @vitest-environment node

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { join } from 'pathe'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadProject } from '../../../packages/advjs/node/project'
import { createAdvMcpServer } from '../../../packages/mcp-server/src/index'

describe('read-only adv_story_node_context MCP tool', () => {
  let client: Client
  let directory: string
  let previousCwd: string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'advjs-mcp-context-'))
    await mkdir(join(directory, 'adv/chapters'), { recursive: true })
    await mkdir(join(directory, 'adv/settings'), { recursive: true })
    await writeFile(join(directory, 'adv.config.json'), JSON.stringify({ id: 'ctx-mcp', root: 'adv' }))
    await writeFile(join(directory, 'adv/settings/game.json'), JSON.stringify({
      title: 'MCP Context',
      entryChapterId: 'ch1',
      chapters: [
        { id: 'ch1', sources: ['chapters/ch1.adv.md'] },
        { id: 'ch2', sources: ['chapters/ch2.adv.md'] },
      ],
    }))
    await writeFile(join(directory, 'adv/chapters/ch1.adv.md'), [
      '---',
      'title: 第一章',
      'plotSummary: MCP 测试摘要',
      '---',
      '',
      '# 开场 {#start}',
      '',
      '> 测试正文。',
      '',
      '- [继续](ch2#next)',
      '',
    ].join('\n'))
    await writeFile(join(directory, 'adv/chapters/ch2.adv.md'), '# 下一章 {#next}\n\n> 到达。\n')
    previousCwd = process.cwd()
    process.chdir(directory)
    const server = createAdvMcpServer({ projectLoader: loadProject })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    client = new Client({ name: 'context-test', version: '0.0.0' })
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  })

  afterEach(async () => {
    await client.close()
    process.chdir(previousCwd)
    await rm(directory, { recursive: true, force: true })
  })

  it('registers adv_story_node_context as a read-only tool and returns markdown + structured content', async () => {
    const tools = (await client.listTools()).tools
    const tool = tools.find(item => item.name === 'adv_story_node_context')
    expect(tool).toBeDefined()
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true })

    const response = await client.callTool({
      name: 'adv_story_node_context',
      arguments: { chapterId: 'ch1' },
    })
    expect(response.isError).not.toBe(true)
    const textBlock = response.content[0]
    expect(textBlock?.type).toBe('text')
    if (textBlock?.type === 'text') {
      expect(textBlock.text).toContain('MCP 测试摘要')
      expect(textBlock.text).toContain('sha256:')
    }
    expect(response.structuredContent).toMatchObject({
      schemaVersion: 1,
      plotSummary: 'MCP 测试摘要',
      projectRevision: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
    })
  })

  it('supports choiceId lookup and returns structured errors for unknown targets', async () => {
    const chapterRes = await client.callTool({
      name: 'adv_story_node_context',
      arguments: { chapterId: 'ch1' },
    })
    const structured = chapterRes.structuredContent as any
    const choiceEdge = structured.outgoing.find((edge: any) => edge.kind === 'choice')
    const choiceRes = await client.callTool({
      name: 'adv_story_node_context',
      arguments: { chapterId: choiceEdge.from.chapterId, nodeId: choiceEdge.from.nodeId, choiceId: choiceEdge.choiceId },
    })
    expect(choiceRes.isError).not.toBe(true)
    expect((choiceRes.structuredContent as any).anchor.choiceLabel).toBe('继续')

    const missing = await client.callTool({
      name: 'adv_story_node_context',
      arguments: { chapterId: 'ch1', nodeId: 'does-not-exist' },
    })
    expect(missing.isError).toBe(true)
    expect((missing.structuredContent as any).error.code).toBe('ADV_STORY_CONTEXT_NODE_NOT_FOUND')
  })

  it('registers read-only adv_story_proposal_plan without writing files', async () => {
    const tools = (await client.listTools()).tools
    const tool = tools.find(item => item.name === 'adv_story_proposal_plan')
    expect(tool).toBeDefined()
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true })

    const ctx = await client.callTool({
      name: 'adv_story_node_context',
      arguments: { chapterId: 'ch1' },
    })
    const revision = (ctx.structuredContent as any).projectRevision as string

    const ok = await client.callTool({
      name: 'adv_story_proposal_plan',
      arguments: {
        proposal: {
          schemaVersion: 1,
          projectRevision: revision,
          patches: [{
            kind: 'raw-text',
            path: 'adv/chapters/ch1.adv.md',
            content: '# 开场 {#start}\n\n> 新内容。\n\n- [继续](ch2#next)\n',
          }],
        },
      },
    })
    expect(ok.isError).not.toBe(true)
    expect((ok.structuredContent as any).canApply).toBe(true)
    expect((ok.structuredContent as any).writes).toHaveLength(1)

    // Verify original file on disk was NOT modified.
    const { readFile } = await import('node:fs/promises')
    expect(await readFile(join(directory, 'adv/chapters/ch1.adv.md'), 'utf8')).toContain('测试正文。')

    const stale = await client.callTool({
      name: 'adv_story_proposal_plan',
      arguments: {
        proposal: {
          schemaVersion: 1,
          projectRevision: `sha256:${'0'.repeat(64)}`,
          patches: [{
            kind: 'raw-text',
            path: 'adv/chapters/ch1.adv.md',
            content: '# 开场 {#start}\n\n> 新内容。\n',
          }],
        },
      },
    })
    expect(stale.isError).not.toBe(true)
    expect((stale.structuredContent as any).canApply).toBe(false)
    expect((stale.structuredContent as any).blockedReasons[0]).toContain('ADV_STORY_PROPOSAL_REVISION_MISMATCH')

    const forbidden = await client.callTool({
      name: 'adv_story_proposal_plan',
      arguments: {
        proposal: {
          schemaVersion: 1,
          projectRevision: revision,
          patches: [{ kind: 'raw-text', path: 'adv.config.json', content: '{}' }],
        },
      },
    })
    expect(forbidden.isError).toBe(true)
    expect((forbidden.structuredContent as any).error.code).toBe('ADV_STORY_PROPOSAL_PATH_FORBIDDEN')

    // Oversized forbidden patch kind error response must stay well under the 256 KiB ceiling.
    const hugeKind = 'x'.repeat(160_000)
    const hugeErr = await client.callTool({
      name: 'adv_story_proposal_plan',
      arguments: {
        proposal: {
          schemaVersion: 1,
          projectRevision: revision,
          patches: [{ kind: hugeKind, path: 'adv/chapters/ch1.adv.md', content: 'x' }],
        },
      },
    })
    expect(hugeErr.isError).toBe(true)
    expect(new TextEncoder().encode(JSON.stringify(hugeErr)).byteLength).toBeLessThanOrEqual(256 * 1024)
  })
})
