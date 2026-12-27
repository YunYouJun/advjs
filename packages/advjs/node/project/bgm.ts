import type { BgmEditRequest } from '@advjs/core'
import { planProjectBgmEdit } from '@advjs/core'
import { applyEditorFileChanges, EditorMutationError } from '../editor/mutations'
import { loadProject } from './index'
import { withProjectWriteLock } from './write-lock'

/** Rebuild a reviewed edit under the same project lock as Editor writes. */
export async function applyProjectBgmEdit(root: string, request: BgmEditRequest, expectedNextRevision: string) {
  return withProjectWriteLock(root, async (realRoot) => {
    const project = await loadProject({ root: realRoot })
    const plan = await planProjectBgmEdit(project.files, request, {
      plugins: Object.fromEntries(project.runtimePlugins.map(plugin => [plugin.name, plugin.version])),
    })
    if (plan.nextRevision !== expectedNextRevision || project.virtualFiles.includes(plan.path))
      throw new Error('ADV_BGM_REVISION_CONFLICT')
    try {
      await applyEditorFileChanges(realRoot, [{ path: plan.path, expected: plan.expected, content: plan.content }])
    }
    catch (error) {
      if (error instanceof EditorMutationError && error.statusCode === 409)
        throw new Error('ADV_BGM_REVISION_CONFLICT')
      throw error
    }
    return { path: plan.path, line: plan.line, projectRevision: plan.nextRevision }
  })
}
