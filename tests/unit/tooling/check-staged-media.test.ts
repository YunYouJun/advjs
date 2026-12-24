import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBlockedMediaPaths } from '../../../scripts/check-staged-media.mjs'

const repoRoot = resolve(import.meta.dirname, '../../..')

describe('check-staged-media', () => {
  it('allows every currently tracked media file in the repository', () => {
    const tracked = execFileSync('git', ['ls-files', '-z'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).split('\0').filter(Boolean)

    expect(findBlockedMediaPaths(tracked)).toEqual([])
  })

  it('blocks accidental screenshots, recordings, and stray media files', () => {
    const blocked = findBlockedMediaPaths([
      'debug.png',
      'docs/guide/shot.png',
      'docs/reports/capture.png',
      'evidence/home-dark.png',
      'temp/hamster-art/preview.webp',
      'demo/starter/public/Screenshot 2026-12-24.png',
      'apps/studio/public/Screen Shot 2026-12-24 at 11.55.00.png',
      '截屏2026-12-24.png',
      'docs/demo.mp4',
      'docs/public/Screen Recording 2026-12-24.mov',
      'docs/public/屏幕录制2026-12-24.mov',
    ])

    expect(blocked.map(item => item.path)).toEqual([
      'debug.png',
      'docs/guide/shot.png',
      'docs/reports/capture.png',
      'evidence/home-dark.png',
      'temp/hamster-art/preview.webp',
      'demo/starter/public/Screenshot 2026-12-24.png',
      'apps/studio/public/Screen Shot 2026-12-24 at 11.55.00.png',
      '截屏2026-12-24.png',
      'docs/demo.mp4',
      'docs/public/Screen Recording 2026-12-24.mov',
      'docs/public/屏幕录制2026-12-24.mov',
    ])
  })

  it('allows legitimate asset directories and ignores non-media files', () => {
    expect(findBlockedMediaPaths([
      'docs/public/og.png',
      'demo/starter/public/img/characters/a.png',
      'apps/studio-ios/StudioApp/Assets.xcassets/AppIcon.appiconset/icon.png',
      'tests/fixtures/audio/public/variants/cover.png',
      'examples/ai-contest/rain/assets/demo-recording.gif',
      'docs/guide/evidence.md',
      'packages/client/index.ts',
    ])).toEqual([])
  })
})
