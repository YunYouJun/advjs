import type { IFileSystem } from '../utils/fs'
import { createStandaloneBundleShell } from '@advjs/core/project'

/**
 * Build a "standalone" portable project bundle for static hosting.
 *
 * The bundle collects all project files under `adv/` and layers on the shared
 * deployable shell (`index.html`, `_redirects`, `vercel.json`,
 * `manifest.webmanifest`, `README.md`).
 */
export async function buildStandaloneBundle(
  fs: IFileSystem,
  projectName: string,
  options: { description?: string, cover?: string, viewerUrl?: string } = {},
): Promise<Blob> {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()

  let allFiles: { path: string, content: string }[]
  try {
    allFiles = await fs.collectAllFiles('adv')
  }
  catch {
    throw new Error('No adv/ directory found in project')
  }

  for (const { path, content } of allFiles)
    zip.file(path, content)

  // Best-effort binary collection (mirrors exportProject).
  const binaryExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp3', '.wav', '.ogg', '.m4a']
  for (const ext of binaryExts) {
    try {
      const binaryFiles = await fs.listFilesByExts('adv', [ext])
      for (const binaryPath of binaryFiles) {
        if (zip.file(binaryPath))
          continue
        try {
          const blobUrl = await fs.readBlobUrl(binaryPath)
          const resp = await fetch(blobUrl)
          const blob = await resp.blob()
          URL.revokeObjectURL(blobUrl)
          zip.file(binaryPath, blob)
        }
        catch { /* skip */ }
      }
    }
    catch { /* no files */ }
  }

  const shell = createStandaloneBundleShell({
    projectName,
    description: options.description,
    cover: options.cover,
    viewerUrl: options.viewerUrl,
    bundleUrl: typeof location !== 'undefined' ? location.href : './',
  })
  for (const [path, content] of Object.entries(shell))
    zip.file(path, content)

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}
