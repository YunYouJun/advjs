import type { ProjectSourcePatch } from '@advjs/core'
import type { ProjectWorkspace, ProjectWorkspaceSnapshot } from '../../workspaces/project'
import type { LocalBridgeAdapter } from './index'
import { applyProjectPatches, compileProject } from '@advjs/core'
import { createEditorProjectModel } from '../browser/project'

export function createLocalProjectWorkspace(adapter: LocalBridgeAdapter): ProjectWorkspace {
  let last: ProjectWorkspaceSnapshot | undefined
  async function snapshot(): Promise<ProjectWorkspaceSnapshot> {
    const loaded = await adapter.loadProject()
    const name = loaded.root.split(/[\\/]/u).filter(Boolean).at(-1) ?? 'project'
    const project = createEditorProjectModel(loaded.result, loaded.files)
    project.filePaths = loaded.filePaths
    project.virtualFiles = loaded.virtualFiles
    project.previewConfig = await adapter.resolvePreviewConfig(
      project.compilation,
      project.previewConfig,
    )
    last = {
      kind: 'local',
      recoveryId: `local:${loaded.root}`,
      name,
      project,
      root: adapter.createDirectoryHandle(loaded.files, name, loaded.filePaths),
    }
    return last
  }

  async function commit(patches: readonly ProjectSourcePatch[]) {
    const current = last ?? await snapshot()
    const result = applyProjectPatches(current.project.files, patches)
    await adapter.writeFiles(result.changedPaths.map(path => ({ path, content: result.files[path], expected: current.project.files[path] ?? null })))
    return await snapshot()
  }

  return {
    kind: 'local',
    commit,
    snapshot,
    async readDocuments() {
      const loaded = await adapter.loadProject()
      const compilation = await compileProject({ files: loaded.files }, { allowEmptyAssetManifest: true })
      return { files: loaded.files, catalog: compilation.project.assets }
    },
    writeFiles: async (changes) => {
      await adapter.writeFiles(changes)
      return await snapshot()
    },
    importAsset: adapter.importAsset,
    removeImportedAsset: adapter.removeImportedAsset,
    assetUrl: adapter.readAssetBlobUrl,
    readAsset: adapter.readAsset,
    voiceLibrary: signal => adapter.voiceLibrary(signal),
    voiceJobs: adapter.voiceJobs,
    musicJobs: adapter.musicJobs,
    voiceDesign: adapter.voiceDesign,
    voiceMaintenance: adapter.voiceMaintenance,
    voiceProviderStatus: adapter.voiceProviderStatus,
    voiceAlignment: adapter.voiceAlignment,
    selectVoiceSample: input => adapter.selectVoiceSample(input),
    readVoiceAudio: (assetId, signal) => adapter.readVoiceAudio(assetId, signal),
    dispose: adapter.dispose,
    subscribe: listener => adapter.watch((change) => {
      // The bridge writes a lock under .advjs and a temporary sibling before
      // renaming the actual chapter. Neither is part of the project snapshot.
      if (change.path === '.advjs' || change.path.startsWith('.advjs/')
        || /(?:^|\/)\.advjs-write-[\da-f-]{36}$/iu.test(change.path)) {
        return
      }
      listener(change)
    }),
  }
}
