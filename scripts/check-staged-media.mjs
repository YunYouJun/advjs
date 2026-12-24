#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { basename, extname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const MEDIA_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.bmp',
  '.tiff',
  '.mov',
  '.mp4',
  '.webm',
  '.mkv',
])

const ALWAYS_BLOCKED_PATH_PATTERNS = [
  /(?:^|\/)(?:evidence|temp|\.playwright-mcp|test-results|playwright-report)\//i,
  /^docs\/reports\//i,
]

const ALWAYS_BLOCKED_BASENAME_PATTERNS = [
  /^Screenshot\b/i,
  /^Screen Shot\b/i,
  /^Screen Recording\b/i,
  /^截屏/,
  /^屏幕录制/,
]

const ALLOWED_MEDIA_DIR_PATTERNS = [
  /^docs\/public\//,
  /^apps\/desktop\/assets\//,
  /^apps\/studio\/(?:icons|public)\//,
  /^apps\/studio-ios\/(?:.*\/)?(?:Assets\.xcassets|spike\/fixtures|Fixtures|Resources)\//,
  /^demo\/[^/]+\/(?:public|assets)\//,
  /^editor\/[^/]+\/(?:public|assets)\//,
  /^examples\/[^/]+\/(?:[^/]+\/)*(?:public|assets)\//,
  /^packages\/[^/]+\/(?:public|assets)\//,
  /^themes\/[^/]+\/(?:public|assets)\//,
  /^playground\/(?:public|assets)\//,
  /^tests\/fixtures\//,
]

function normalizePath(filePath) {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '')
}

/**
 * Return staged media paths that look like accidental screenshots, recordings,
 * or media committed outside the repository's asset directories.
 *
 * @param {string[]} paths - Repository-relative paths to inspect.
 * @returns {Array<{ path: string, reason: string }>} Blocked media paths and the reason each was rejected.
 */
export function findBlockedMediaPaths(paths) {
  const blocked = []

  for (const rawPath of paths) {
    const path = normalizePath(rawPath)
    if (!MEDIA_EXTENSIONS.has(extname(path).toLowerCase()))
      continue

    const name = basename(path)
    if (ALWAYS_BLOCKED_BASENAME_PATTERNS.some(pattern => pattern.test(name))) {
      blocked.push({
        path,
        reason: 'looks like a default macOS screenshot or screen recording filename',
      })
      continue
    }

    if (ALWAYS_BLOCKED_PATH_PATTERNS.some(pattern => pattern.test(path))) {
      blocked.push({
        path,
        reason: 'sits in a verification evidence, report, or temporary directory',
      })
      continue
    }

    if (!ALLOWED_MEDIA_DIR_PATTERNS.some(pattern => pattern.test(path))) {
      blocked.push({
        path,
        reason: 'is outside the allowed product/demo/fixture asset directories',
      })
    }
  }

  return blocked
}

function getStagedPaths() {
  const output = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
    { encoding: 'utf8' },
  )
  return output.split('\0').filter(Boolean)
}

function main() {
  if (process.env.ADVJS_ALLOW_MEDIA_COMMIT === '1')
    return

  const blocked = findBlockedMediaPaths(getStagedPaths())
  if (!blocked.length)
    return

  console.error('拦截到疑似误提交的截图或媒体文件（Blocked accidental screenshot/media files）：')
  for (const item of blocked)
    console.error(`  - ${item.path} (${item.reason})`)
  console.error('')
  console.error('请按 AGENTS.md 将验收截图/录屏放在 evidence/ 或 /tmp/ 下，勿提交到仓库。')
  console.error('如确属产品素材或有意保留的示例资源，请移至对应资源目录，或临时使用：')
  console.error('  ADVJS_ALLOW_MEDIA_COMMIT=1 git commit ...')
  process.exitCode = 1
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint)
  main()
