// @vitest-environment node

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runCheck } from '../../../packages/advjs/node/commands/check'
import { advInit, AVAILABLE_TEMPLATES } from '../../../packages/advjs/node/commands/init'

describe('adv init --template mystery', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'advjs-init-mystery-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('lists mystery among available templates', () => {
    expect(AVAILABLE_TEMPLATES).toContain('default')
    expect(AVAILABLE_TEMPLATES).toContain('galgame')
    expect(AVAILABLE_TEMPLATES).toContain('mystery')
  })

  it('scaffolds a mystery project that passes adv check with zero issues', async () => {
    await advInit({ root: dir, template: 'mystery', name: '雨夜钟楼' })

    expect(existsSync(join(dir, 'adv.config.json'))).toBe(true)
    expect(existsSync(join(dir, 'adv', 'settings', 'game.json'))).toBe(true)
    expect(existsSync(join(dir, 'adv', 'characters', 'lin.character.md'))).toBe(true)
    expect(existsSync(join(dir, 'adv', 'chapters', 'deduction', '01-showdown.adv.md'))).toBe(true)
    expect(readFileSync(join(dir, 'adv', 'world.md'), 'utf-8')).toContain('雨夜钟楼')

    const result = await runCheck({ root: join(dir, 'adv'), cwd: dir })
    expect(result.issues).toEqual([])
    expect(result.passed).toBe(true)
  })
})
