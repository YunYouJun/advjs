import type { ProjectSourcePatch } from '@advjs/core'
import type { ProjectFileChange, ProjectWorkspace, ProjectWorkspaceSnapshot } from '../../workspaces/project'
import type { BrowserProjectDirectory, BrowserProjectFile } from './project'
import { applyProjectPatches, compileProject, createMarkdownCompiler } from '@advjs/core'
import { resolveBrowserPreviewConfig } from './preview'
import { compileEditorProject, readBrowserProjectFiles } from './project'

interface WritableBrowserProjectFile extends BrowserProjectFile {
  createWritable: () => Promise<{
    close: () => Promise<void>
    write: (content: string | Blob) => Promise<void>
  }>
}

interface WritableBrowserProjectDirectory extends BrowserProjectDirectory {
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<WritableBrowserProjectDirectory>
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<WritableBrowserProjectFile>
  removeEntry: (name: string) => Promise<void>
}

async function getFileHandle(root: WritableBrowserProjectDirectory, path: string, create = false) {
  if (!path || path.startsWith('/') || path.split('/').some(part => ['..', '.git', 'node_modules'].includes(part)))
    throw new Error('Unsafe project path')
  const segments = path.split('/').filter(Boolean)
  const fileName = segments.pop()
  if (!fileName)
    throw new Error(`Project file path is required: ${path}`)
  let directory = root
  for (const segment of segments)
    directory = await directory.getDirectoryHandle(segment, { create })
  return await directory.getFileHandle(fileName, { create })
}

export function createBrowserProjectWorkspace(root: BrowserProjectDirectory, markdownCompiler = createMarkdownCompiler()): ProjectWorkspace {
  const writableRoot = root as WritableBrowserProjectDirectory
  const assetUrls = new Set<string>()
  let previewUrls = new Set<string>()
  let snapshotSequence = 0
  let disposed = false
  let last: ProjectWorkspaceSnapshot | undefined

  function revoke(urls: Set<string>) {
    for (const url of urls) URL.revokeObjectURL(url)
    urls.clear()
  }

  async function readAsset(path: string) {
    if (disposed)
      throw new Error('Project workspace has been disposed')
    return await (await getFileHandle(writableRoot, path)).getFile() as Blob
  }

  async function snapshot(): Promise<ProjectWorkspaceSnapshot> {
    const sequence = ++snapshotSequence
    const files = await readBrowserProjectFiles(root)
    if (disposed || sequence !== snapshotSequence)
      throw new Error('Project preview load was cancelled')
    const project = await compileEditorProject({ files, id: root.name }, markdownCompiler)
    const urls = new Set<string>()
    let active = true
    try {
      project.previewConfig = await resolveBrowserPreviewConfig(project, async (path) => {
        const file = await readAsset(path)
        if (!active || disposed || sequence !== snapshotSequence)
          throw new Error('Project preview load was cancelled')
        const url = URL.createObjectURL(file)
        urls.add(url)
        return url
      })
      if (disposed || sequence !== snapshotSequence)
        throw new Error('Project preview load was cancelled')
    }
    catch (error) {
      active = false
      revoke(urls)
      throw error
    }
    active = false
    revoke(previewUrls)
    previewUrls = urls
    last = {
      kind: 'browser',
      name: root.name,
      project,
      root,
    }
    return last
  }

  async function commit(patches: readonly ProjectSourcePatch[]) {
    const current = last ?? await snapshot()
    const result = applyProjectPatches(current.project.files, patches)
    await writeFiles(result.changedPaths.map(path => ({ path, content: result.files[path], expected: current.project.files[path] ?? null })))
    return await snapshot()
  }

  async function writeFiles(changes: ProjectFileChange[]) {
    if (disposed)
      throw new Error('Project workspace has been disposed')
    const current = await readBrowserProjectFiles(root)
    for (const change of changes) {
      if (!change.path || change.path.startsWith('/') || change.path.includes('\\') || change.path.split('/').some(part => ['..', '.git', 'node_modules'].includes(part)))
        throw new Error('Unsafe project path')
      if ((current[change.path] ?? null) !== change.expected)
        throw new Error(`External changes conflict with the draft: ${change.path}`)
    }
    const written: ProjectFileChange[] = []
    const rolledBack: string[] = []
    const rollbackFailed: string[] = []
    let failedPath = ''
    async function readCurrentFile(path: string): Promise<string | null> {
      try {
        const handle = await getFileHandle(writableRoot, path)
        return await (await handle.getFile()).text()
      }
      catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError')
          return null
        throw err
      }
    }
    async function write(path: string, content: string | null) {
      if (content === null) {
        const parts = path.split('/')
        const name = parts.pop()!
        let parent = writableRoot
        for (const part of parts) parent = await parent.getDirectoryHandle(part)
        await parent.removeEntry(name)
      }
      else {
        const writer = await (await getFileHandle(writableRoot, path, true)).createWritable()
        await writer.write(content)
        await writer.close()
      }
    }
    try {
      for (const change of changes) {
        if (change.content === change.expected)
          continue
        failedPath = change.path
        if (disposed)
          throw new Error('Project workspace has been disposed')
        // Re-check the target immediately before each write to narrow multi-file races.
        const latestBefore = await readCurrentFile(change.path)
        if (disposed)
          throw new Error('Project workspace has been disposed')
        if (latestBefore !== change.expected)
          throw new Error(`External changes conflict with the draft: ${change.path}`)
        await write(change.path, change.content)
        written.push(change)
        failedPath = ''
      }
    }
    catch (error) {
      for (const change of [...written].reverse()) {
        try {
          const latest = await readCurrentFile(change.path)
          if (latest === change.content) {
            await write(change.path, change.expected)
            rolledBack.push(change.path)
          }
          else {
            rollbackFailed.push(change.path)
          }
        }
        catch {
          rollbackFailed.push(change.path)
        }
      }
      const unattempted = changes
        .filter(change => change.content !== change.expected && change.path !== failedPath && !written.some(w => w.path === change.path))
        .map(change => change.path)
      const detail = error instanceof Error ? error.message : String(error)
      const summary = [
        `Write failed at ${failedPath || 'unknown file'}: ${detail}`,
        `completed=[${written.map(w => w.path).join(', ')}]`,
        `rolledBack=[${rolledBack.join(', ')}]`,
        `rollbackFailed=[${rollbackFailed.join(', ')}]`,
        `unattempted=[${unattempted.join(', ')}]`,
      ].join('; ')
      throw new Error(summary, { cause: error })
    }
    try {
      return await snapshot()
    }
    catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(
        `Written to disk ([${written.map(w => w.path).join(', ')}]), but project reload failed: ${detail}`,
        { cause: error },
      )
    }
  }

  return {
    kind: 'browser',
    commit,
    snapshot,
    async readDocuments() {
      if (disposed)
        throw new Error('Project workspace has been disposed')
      const files = await readBrowserProjectFiles(root)
      if (disposed)
        throw new Error('Project workspace has been disposed')
      const compilation = await compileProject({ files, id: root.name }, { allowEmptyAssetManifest: true, markdownCompiler })
      return { files, catalog: compilation.project.assets }
    },
    writeFiles,
    async importAsset(path, file) {
      try {
        await getFileHandle(writableRoot, path)
        throw new Error(`Asset already exists: ${path}`)
      }
      catch (error) {
        if (!(error instanceof DOMException) || error.name !== 'NotFoundError')
          throw error
      }
      const writer = await (await getFileHandle(writableRoot, path, true)).createWritable()
      await writer.write(file)
      await writer.close()
    },
    readAsset,
    async removeImportedAsset(path, imported) {
      const file = await (await getFileHandle(writableRoot, path)).getFile() as Blob
      const digest = async (blob: Blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join(',')
      if (await digest(file) !== await digest(imported))
        throw new Error('Asset changed externally; cleanup refused')
      const parts = path.split('/')
      const name = parts.pop()!
      let parent = writableRoot
      for (const part of parts) parent = await parent.getDirectoryHandle(part)
      await parent.removeEntry(name)
    },
    async assetUrl(path) {
      const file = await readAsset(path)
      if (disposed)
        throw new Error('Project workspace has been disposed')
      const url = URL.createObjectURL(file)
      assetUrls.add(url)
      return url
    },
    dispose() {
      disposed = true
      snapshotSequence++
      markdownCompiler.clear()
      revoke(previewUrls)
      revoke(assetUrls)
    },
  }
}
