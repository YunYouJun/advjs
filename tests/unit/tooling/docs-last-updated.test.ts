import type { MarkdownEnv } from 'vitepress'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMarkdownRenderer, disposeMdItInstance } from 'vitepress'
import { beforeEach, expect, it, vi } from 'vitest'
import { skipUntrackedDates } from '../../../docs/.vitepress/config/last-updated'

let root: string
let docs: string

beforeEach(() => {
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'])
    vi.stubEnv(key, undefined)
  root = realpathSync(mkdtempSync(join(tmpdir(), 'advjs-doc-dates-')))
  docs = join(root, 'docs')
  mkdirSync(docs)
  return () => {
    disposeMdItInstance()
    rmSync(root, { recursive: true, force: true })
    vi.unstubAllEnvs()
  }
})

async function renderPage(file: string, source = '# Title', route = file) {
  const md = await createMarkdownRenderer(docs, { config: renderer => skipUntrackedDates(renderer, docs) })
  const env: MarkdownEnv = { relativePath: route, realPath: join(docs, file), path: join(docs, route), cleanUrls: true }
  await md.renderAsync(source, env)
  return env.frontmatter?.lastUpdated
}

it('skips per-page Git lookups for generated and newly staged files before page data is built', async () => {
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=hooks-disabled', ...args], { cwd: root })
  git('init', '-q')
  mkdirSync(join(docs, 'about'))
  writeFileSync(join(docs, 'about/privacy.md'), '# Privacy')
  git('add', 'docs')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'docs')
  writeFileSync(join(docs, 'draft.md'), '# Draft')
  git('add', 'docs/draft.md')

  expect(await renderPage('api/types.md')).toBe(false)
  expect(await renderPage('draft.md')).toBe(false)
  expect(await renderPage('about/privacy.md', '# Privacy', 'privacy.md')).toBeUndefined()
  expect(await renderPage('about/privacy.md', '---\nlastUpdated: false\n---\n# Privacy')).toBe(false)
})

it('skips undated pages outside Git and preserves explicit dates', async () => {
  expect(await renderPage('guide.md')).toBe(false)
  expect(await renderPage('guide.md', '---\nlastUpdated: 2024-02-03\n---\n# Guide')).toEqual(new Date('2024-02-03'))
})
