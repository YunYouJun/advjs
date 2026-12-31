// Build-time tokens for the home page's project explorer: every file of every story project in
// `stories/<story>/`. Markdown runs through the shared AdvScript grammar and each token is named
// by the palette role it matches, so the pane highlights exactly like docs code blocks and the
// editors; JSON settings get the key / string / number roles.
import type { SourceLines } from './source-roles'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadStorySources } from './story-sources'

export type { SourceLines, SourceToken } from './source-roles'

/** Story id → project-relative file path → highlighted lines. */
declare const data: Record<string, Record<string, SourceLines>>
export { data }

export default {
  watch: ['../../../../../../demo/shared-stories/stories/*/**', '../../../../../../packages/parser/syntaxes/*.json'],
  async load(): Promise<Record<string, Record<string, SourceLines>>> {
    const dir = fileURLToPath(new URL('../../../../../../demo/shared-stories/stories/', import.meta.url))
    const projects = (await readdir(dir, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && entry.name !== 'compiled')
      .map(entry => entry.name)
    return loadStorySources(Object.fromEntries(projects.map(id => [id, join(dir, id)])))
  },
}
