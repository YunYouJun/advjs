import type { HomeCopy } from './copy'

export const clients = ['codex', 'claude-code', 'cursor', 'context'] as const
export type Client = typeof clients[number]
export const skills = [
  { name: 'adv-create', link: '/ai/skills/adv-create' },
  { name: 'adv-story-edit', link: '/ai/skills/' },
  { name: 'adv-debug', link: '/ai/skills/adv-debug' },
  { name: 'adv-review', link: '/ai/skills/adv-review' },
  { name: 'adv-theme', link: '/ai/skills/adv-theme' },
  { name: 'MCP Server / adv context', link: '/ai/mcp' },
]

export function workflowSteps(copy: HomeCopy['workflow'], client: Client) {
  const setup = [
    `adv init rain-letter --template default --name ${copy.game.includes(' ') ? JSON.stringify(copy.game) : copy.game}`,
    'cd rain-letter',
    ...client === 'context'
      ? ['adv context --chapter 1']
      : [`adv agent install --client ${client} --skills default --mcp`, `adv doctor . --client ${client}`],
  ]
  const lines = [
    setup,
    [copy.prompt],
    ['adv editor .'],
    ['adv check', 'adv build', 'adv deploy --provider cloudflare-pages --project rain-letter'],
  ]
  return copy.steps.map(({ title, text }, i) => ({
    title,
    text: i === 0 && client === 'context' ? copy.fallback : text,
    command: lines[i].join('\n'),
  }))
}
