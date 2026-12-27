import type { MarkdownEnv, MarkdownRenderer } from 'vitepress'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

// VitePress looks up dates before transformPageData. A miss in its batch
// history cache spawns a separate git log, even for each generated API page.
export function skipUntrackedDates(md: MarkdownRenderer, docsDir: string) {
  // Use HEAD rather than the index so newly staged pages are skipped too.
  const tree = spawnSync('git', ['ls-tree', '-rz', '--name-only', 'HEAD', '--', '.'], {
    cwd: docsDir,
    encoding: 'utf8',
  })
  const files = tree.status === 0 ? tree.stdout.split('\0') : []
  const committed = new Set(files.filter(file => file.endsWith('.md')).map(file => resolve(docsDir, file)))

  md.core.ruler.push('advjs-last-updated', ({ env }) => {
    const { frontmatter, realPath, relativePath } = env as MarkdownEnv
    if (!frontmatter || !realPath)
      return

    const needsGit = !(frontmatter.lastUpdated instanceof Date)
    if (relativePath.startsWith('api/') || (needsGit && !committed.has(resolve(realPath))))
      frontmatter.lastUpdated = false
  })
}
