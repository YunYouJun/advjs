import { copyFile, mkdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { planProjectPackage } from '@advjs/core'
import { loadProject } from './index'

/** Produce a standalone folder for Studio's Open Folder flow, without running modules on device. */
export async function exportStudioFolder(root: string, target: string) {
  const loaded = await loadProject({ root })
  const { project, diagnostics } = loaded.result
  const errors = diagnostics.filter(item => item.severity === 'error')
  if (errors.length)
    throw new Error(errors.map(item => item.message).join('\n'))
  if (project.root !== 'adv')
    throw new Error('Studio folder export requires the standard adv/ content root')
  const folder = resolve(root, target)
  const content = resolve(root, 'adv')
  if (folder === content || folder.startsWith(content + sep))
    throw new Error('Choose an output folder outside adv/')
  const files = { ...loaded.files }
  // Do not ship authoring services, credentials or executable plugin configuration.
  const { id, format, theme, entryChapterId, settings } = project
  files['adv.config.json'] = JSON.stringify({ id, root: 'adv', format, theme, entryChapterId, settings }, null, 2)
  if (files['game.config.json'] && !files['adv/settings/game.json'] && !files['adv/game.config.json'])
    files['adv/settings/game.json'] = files['game.config.json']
  const plan = await planProjectPackage({ files, paths: loaded.filePaths ?? [], name: id, exportedAt: new Date().toISOString() })
  const realRoot = await realpath(root)
  const entries = await Promise.all(plan.entries.map(async ({ path }) => {
    const source = files[path] === undefined ? await realpath(resolve(root, path)) : undefined
    if (source && relative(realRoot, source).split(sep)[0] === '..')
      throw new Error(`Resource outside project: ${path}`)
    return { path, source }
  }))
  await mkdir(dirname(folder), { recursive: true })
  await mkdir(folder)
  for (const { path, source } of entries) {
    const destination = resolve(folder, path)
    await mkdir(dirname(destination), { recursive: true })
    if (source)
      await copyFile(source, destination)
    else
      await writeFile(destination, files[path]!)
  }
  return folder
}
