// @vitest-environment node

import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProjectGameConfig } from '@advjs/core'
import { expect, it } from 'vitest'
import { loadProject } from '../../../packages/advjs/node/project'
import { exportStudioFolder } from '../../../packages/advjs/node/project/studio'

it('projects adv.config.ts into the same settings in an offline Studio folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'adv-declarations-'))
  try {
    await mkdir(join(root, 'adv/chapters'), { recursive: true })
    await copyFile('tests/fixtures/game-settings/adv.config.ts', join(root, 'adv.config.ts'))
    await writeFile(join(root, 'adv/chapters/start.adv.md'), '> Hello')
    const source = await loadProject({ root })
    const native = await exportStudioFolder(root, 'offline')
    const loaded = await loadProject({ root: native })
    const config = createProjectGameConfig(loaded.result, loaded.files)
    expect(config.settings).toEqual(source.result.project.settings)
    expect(config.settings?.sections?.[0]?.items.map(item => item.icon)).toEqual(['hint', 'difficulty', 'shake'])
    await expect(exportStudioFolder(root, 'offline')).rejects.toThrow(/EEXIST/)
    const path = join(native, 'adv.config.json')
    const malformed = JSON.parse(await readFile(path, 'utf8'))
    malformed.settings.sections[0].items[0].default = 1
    await writeFile(path, JSON.stringify(malformed))
    const invalid = await loadProject({ root: native })
    expect(invalid.result.diagnostics.some(d => d.code === 'ADV_PROJECT_INVALID_SETTINGS')).toBe(true)
  }
  finally {
    await rm(root, { recursive: true })
  }
})
