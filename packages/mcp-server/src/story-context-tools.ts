import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { loadProject } from 'advjs'
import { Buffer } from 'node:buffer'
import { buildStoryNodeContext, reviewMarkdownStoryProposal } from '@advjs/core/project'
import { z } from 'zod'

interface StoryContextToolOptions {
  cwd: string
  projectLoader: typeof loadProject
}

const MAX_MCP_OUTPUT_BYTES = 256 * 1024
const MAX_ERROR_MESSAGE_CHARS = 512

function truncateErrorMessage(message: string): string {
  return message.length > MAX_ERROR_MESSAGE_CHARS
    ? `${message.slice(0, MAX_ERROR_MESSAGE_CHARS)}...`
    : message
}

function finalizeMcpResponse(
  response: {
    isError?: boolean
    content: Array<{ type: 'text', text: string }>
    structuredContent: Record<string, unknown>
  },
  limitCode: string,
  limitMessage: string,
) {
  if (Buffer.byteLength(JSON.stringify(response), 'utf8') > MAX_MCP_OUTPUT_BYTES) {
    const err = { code: limitCode, message: limitMessage }
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ error: err }) }],
      structuredContent: { error: err },
    }
  }
  return response
}

/** Read-only Story Map node/choice context tool for external coding agents. */
export function registerStoryContextTools(server: McpServer, options: StoryContextToolOptions) {
  const annotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }

  server.registerTool('adv_story_node_context', {
    description: 'Build a compact, read-only Markdown context package for one chapter, story node, or choice inside the current ADV.JS project. Returns exact source anchor, canonical projectRevision (SHA-256), optional plotSummary, bounded source snippet, incoming/outgoing transitions, and relevant diagnostics. No files are modified.',
    inputSchema: {
      chapterId: z.string().min(1).max(256).describe('Compiled chapter identifier'),
      nodeId: z.string().min(1).max(256).optional().describe('Optional compiled node identifier within the chapter'),
      choiceId: z.string().min(1).max(256).optional().describe('Optional choice identifier inside the target choices node'),
      contextLines: z.number().int().min(1).max(40).optional().describe('Lines before and after the focus line (default 12, max 40)'),
    },
    annotations,
  }, async ({ chapterId, nodeId, choiceId, contextLines }) => {
    try {
      const loaded = await options.projectLoader({ root: options.cwd })
      const result = await buildStoryNodeContext({
        files: loaded.files,
        chapterId,
        nodeId,
        choiceId,
        contextLines,
        compileOptions: {
          plugins: Object.fromEntries(loaded.runtimePlugins.map(plugin => [plugin.name, plugin.version])),
        },
      })
      return finalizeMcpResponse({
        content: [{ type: 'text' as const, text: result.markdown }],
        structuredContent: result as unknown as Record<string, unknown>,
      }, 'ADV_STORY_CONTEXT_OUTPUT_LIMIT', 'Story context output exceeds the 256 KiB MCP limit. Reduce contextLines and retry.')
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const separator = message.indexOf(':')
      const code = separator > 0 ? message.slice(0, separator) : ''
      const diagnostic = /^ADV_STORY_CONTEXT_[A-Z_]+$/u.test(code)
        ? { code, message: truncateErrorMessage(message.slice(separator + 1).trim()) }
        : { code: 'ADV_STORY_CONTEXT_FAILED', message: 'Could not build story node context. Check the project configuration and target identifiers.' }
      return finalizeMcpResponse({
        isError: true,
        content: [{ type: 'text' as const, text: JSON.stringify({ error: diagnostic }) }],
        structuredContent: { error: diagnostic },
      }, 'ADV_STORY_CONTEXT_OUTPUT_LIMIT', 'Story context error response exceeds the 256 KiB MCP limit.')
    }
  })

  server.registerTool('adv_story_proposal_plan', {
    description: 'Validate and review a schemaVersion 1 Markdown story proposal against the current ADV.JS project without modifying any files. Returns semantic + structural node diffs, bounded line-level file diffs, zero-error compilation gate status, and blocked reasons.',
    inputSchema: {
      proposal: z.union([
        z.string().min(1).describe('Raw JSON string conforming to MarkdownStoryProposal (schemaVersion: 1)'),
        z.record(z.string(), z.unknown()).describe('Structured MarkdownStoryProposal object (schemaVersion: 1)'),
      ]),
    },
    annotations,
  }, async ({ proposal }) => {
    try {
      const loaded = await options.projectLoader({ root: options.cwd })
      const review = await reviewMarkdownStoryProposal({
        files: loaded.files,
        proposal,
        compileOptions: {
          plugins: Object.fromEntries(loaded.runtimePlugins.map(plugin => [plugin.name, plugin.version])),
        },
      })
      const summaryLines = [
        `# ADV.JS Story Proposal Review`,
        `- canApply: ${review.canApply}`,
        `- projectRevision: ${review.projectRevision}`,
        `- currentRevision: ${review.currentRevision}`,
        `- afterRevision: ${review.afterRevision}`,
        `- counts: +${review.counts.added} ~${review.counts.modified} -${review.counts.removed} ?${review.counts.ambiguous}`,
        `- errors: before=${review.beforeErrorCount} after=${review.afterErrorCount}`,
      ]
      if (review.blockedReasons.length > 0)
        summaryLines.push(`- blockedReasons:\n${review.blockedReasons.map(reason => `  - ${reason}`).join('\n')}`)
      return finalizeMcpResponse({
        content: [{ type: 'text' as const, text: summaryLines.join('\n') }],
        structuredContent: review as unknown as Record<string, unknown>,
      }, 'ADV_STORY_PROPOSAL_OUTPUT_LIMIT', 'Story proposal review output exceeds the 256 KiB MCP limit. Split the proposal into smaller patches and retry.')
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const separator = message.indexOf(':')
      const code = separator > 0 ? message.slice(0, separator) : ''
      const diagnostic = /^ADV_STORY_PROPOSAL_[A-Z_]+$/u.test(code)
        ? { code, message: truncateErrorMessage(message.slice(separator + 1).trim()) }
        : { code: 'ADV_STORY_PROPOSAL_FAILED', message: 'Could not review story proposal. Check schemaVersion, patch paths, and proposal JSON.' }
      return finalizeMcpResponse({
        isError: true,
        content: [{ type: 'text' as const, text: JSON.stringify({ error: diagnostic }) }],
        structuredContent: { error: diagnostic },
      }, 'ADV_STORY_PROPOSAL_OUTPUT_LIMIT', 'Story proposal error response exceeds the 256 KiB MCP limit.')
    }
  })
}
