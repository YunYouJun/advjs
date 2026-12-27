import type { BgmEditRequest } from '@advjs/core'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { loadProject } from 'advjs'
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { computeCanonicalProjectRevision, indexProjectBgm, planProjectBgmEdit, projectBgmTargets } from '@advjs/core'
import { applyProjectBgmEdit } from 'advjs'
import { z } from 'zod'

const messages = new Map([
  ['ADV_BGM_TARGET_INVALID', 'Select a current editable target from adv_bgm_list. Do not guess paths, lines or ambiguous cues.'],
  ['ADV_BGM_REVISION_CONFLICT', 'The project changed. List the current targets and review a new plan.'],
  ['ADV_BGM_PLAN_EXPIRED', 'This plan is unknown, expired or already used. Request a new plan.'],
  ['ADV_BGM_DECLINED', 'The user did not approve this edit. No files changed.'],
  ['ADV_BGM_COMPILE_FAILED', 'The proposed edit did not compile. No files changed.'],
  ['ADV_BGM_UNCHANGED', 'The selected cue already matches this change.'],
  ['ADV_BGM_OUTPUT_LIMIT', 'Result exceeds the 256 KiB limit. Narrow the search or edit the source in Editor.'],
  ['ADV_AUDIO_OPERATION_ASSET_KIND', 'Choose a BGM asset ID in the native project catalog.'],
  ['ADV_AUDIO_MUSIC_REVIEW_REQUIRED', 'Review and approve the current recording in Editor first.'],
])

async function respond(work: () => Promise<Record<string, unknown>>) {
  try {
    const structuredContent = await work()
    const result = { content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent }
    if (Buffer.byteLength(JSON.stringify(result)) > 256 * 1024)
      throw new Error('ADV_BGM_OUTPUT_LIMIT')
    return result
  }
  catch (error) {
    const code = error instanceof Error && messages.has(error.message) ? error.message : 'ADV_BGM_FAILED'
    const structuredContent = { error: { code, message: messages.get(code) ?? 'Check the local project and its compiler diagnostics before retrying.' } }
    return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent }
  }
}

const id = z.string().min(1).max(512)
const duration = z.number().min(0).max(60_000)
const change = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set'),
    asset: id,
    gain: z.number().min(0).max(1).optional(),
    loop: z.boolean().optional(),
    fade: z.strictObject({ in: duration.optional(), out: duration.optional() }).optional(),
  }),
  z.strictObject({ action: z.literal('clear'), fade: z.strictObject({ out: duration.optional() }).optional() }),
])

export function registerBgmTools(server: McpServer, { cwd, projectLoader }: { cwd: string, projectLoader: typeof loadProject }) {
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  const plans = new Map<string, { request: BgmEditRequest, nextRevision: string, expires: number, location: string }>()

  server.registerTool('adv_bgm_list', {
    description: 'Read the native BGM library with review status and use counts (tracks), exact uses and stops (cues), or editable story nodes (targets). Filter by track ID, chapter, or search text. A failed compilation means counts are unavailable. No media, private briefs or credentials are returned.',
    annotations: readOnly,
    inputSchema: {
      view: z.enum(['tracks', 'cues', 'targets']).default('tracks'),
      asset: id.optional(),
      chapterId: id.optional(),
      query: z.string().max(128).optional(),
      offset: z.number().int().nonnegative().default(0),
      limit: z.number().int().min(1).max(100).default(30),
    },
  }, async ({ view, asset, chapterId, query, offset, limit }) => respond(async () => {
    const { files, result } = await projectLoader({ root: cwd })
    const { tracks, stops, complete } = indexProjectBgm(result)
    const matches = (text: string) => !query || text.toLowerCase().includes(query.trim().toLowerCase())
    const inChapter = (row: { chapterId: string }) => !chapterId || chapterId === row.chapterId
    const items = view === 'tracks'
      ? tracks.filter(track => (!asset || track.id === asset) && matches(`${track.id} ${track.title}`))
          .map(({ cues, ...track }) => ({ ...track, uses: complete ? cues.filter(inChapter).length : null }))
      : view === 'cues'
        ? [...tracks.flatMap(track => track.cues), ...stops].filter(cue => inChapter(cue) && (!asset || cue.operation.asset === asset)
          && matches(`${cue.chapterTitle} ${cue.nodeId} ${cue.operation.action} ${cue.operation.asset ?? ''}`))
        : projectBgmTargets(result).filter(row => inChapter(row) && (!asset || row.current?.asset === asset)
          && matches(`${row.chapterId} ${row.nodeId} ${row.text ?? ''}`))
    return { view, projectRevision: await computeCanonicalProjectRevision(files), complete, total: items.length, offset, items: items.slice(offset, offset + limit) }
  }))

  server.registerTool('adv_bgm_plan', {
    description: 'Dry run one BGM change. Copy projectRevision, chapterId and nodeId from adv_bgm_list(view="targets"). Set uses a reviewed native asset ID. Clear stops music. Fade times are milliseconds. Show the exact before/after diff to the user and ask for approval. Planning does not approve or write.',
    annotations: { ...readOnly, idempotentHint: false },
    inputSchema: z.strictObject({ projectRevision: z.string().regex(/^sha256:[a-f0-9]{64}$/u), chapterId: id, nodeId: id, change }),
  }, async request => respond(async () => {
    const loaded = await projectLoader({ root: cwd })
    const plan = await planProjectBgmEdit(loaded.files, request, {
      plugins: Object.fromEntries(loaded.runtimePlugins.map(plugin => [plugin.name, plugin.version])),
    })
    const planId = randomUUID()
    const expires = Date.now() + 10 * 60_000
    if (plans.size >= 32)
      plans.delete(plans.keys().next().value!)
    plans.set(planId, { request, nextRevision: plan.nextRevision, expires, location: `${plan.path}:${plan.line}` })
    return { planId, expiresAt: new Date(expires).toISOString(), path: plan.path, line: plan.line, before: plan.before, after: plan.after, change: request.change }
  }))

  server.registerTool('adv_bgm_apply', {
    description: 'Apply exactly one reviewed BGM plan after the user explicitly approves the diff. Never self-approve. The plan expires after ten minutes or one attempt. A changed project requires a new plan.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    inputSchema: z.strictObject({ planId: z.uuid(), confirmed: z.literal(true) }),
  }, async ({ planId }) => respond(async () => {
    const plan = plans.get(planId)
    plans.delete(planId)
    if (!plan || plan.expires <= Date.now())
      throw new Error('ADV_BGM_PLAN_EXPIRED')
    const elicitation = server.server.getClientCapabilities()?.elicitation
    if (elicitation && (elicitation.form || !elicitation.url)) {
      const reply = await server.server.elicitInput({
        mode: 'form',
        message: `ADV.JS BGM · ${plan.location}\n${JSON.stringify(plan.request.change)}`,
        requestedSchema: { type: 'object', properties: { approve: { type: 'boolean', title: 'Apply the reviewed BGM edit?', default: false } }, required: ['approve'] },
      })
      if (reply.action !== 'accept' || reply.content?.approve !== true)
        throw new Error('ADV_BGM_DECLINED')
    }
    if (plan.expires <= Date.now())
      throw new Error('ADV_BGM_PLAN_EXPIRED')
    return applyProjectBgmEdit(cwd, plan.request, plan.nextRevision)
  }))
}
