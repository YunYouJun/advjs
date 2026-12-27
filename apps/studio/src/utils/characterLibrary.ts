import type { IFileSystem } from './fs'
import type { LibraryCharacterSummary, StudioLibrary } from './studioLibrary'
import { listProjectEntries, PROJECT_CONTENT_LOCATIONS, projectCharacterPath, readLibraryCharacter } from '@advjs/core'
import { commitStudioContentSource, readStudioContentSource } from './projectContentMutation'
import { StudioLibraryError } from './studioLibrary'

interface Transfer {
  fs: IFileSystem
  library: Pick<StudioLibrary, 'getCharacter' | 'saveCharacter'>
  assertCurrent: () => void
  confirm: (name: string) => Promise<boolean>
}

/** A project may have renamed the file while keeping its stable frontmatter ID. */
async function localCharacter(fs: IFileSystem, id: string, assertCurrent: () => void) {
  const canonical = await readStudioContentSource(fs, projectCharacterPath(id), assertCurrent)
  const paths = await fs.listFiles(...PROJECT_CONTENT_LOCATIONS.character)
  const files: Record<string, string> = {}
  for (const path of paths) {
    assertCurrent()
    files[path] = path === canonical.path && canonical.content !== null ? canonical.content : await fs.readFile(path)
  }
  assertCurrent()
  const matches = listProjectEntries(files, paths, 'character').filter(entry => entry.data?.id === id)
  if (matches.length > 1)
    throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  const path = matches[0]?.path
  if (!path || path === canonical.path)
    return canonical
  return { fs, path, content: files[path]! }
}

/** Save exactly the version on disk that was presented for confirmation. */
export async function saveLibraryCharacter({ fs, library, assertCurrent, confirm }: Transfer, id: string, existing?: LibraryCharacterSummary) {
  const { path, content } = await localCharacter(fs, id, assertCurrent)
  if (!content || (existing && existing.id !== id))
    throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  const entry = readLibraryCharacter(content, id)
  if (existing) {
    if (!await confirm(existing.name))
      return
    const current = await localCharacter(fs, id, assertCurrent)
    if (current.path !== path || current.content !== content)
      throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  }
  assertCurrent()
  return library.saveCharacter(id, entry.name, entry.source, existing?.revision ?? null)
}

export async function importLibraryCharacter({ fs, library, assertCurrent, confirm }: Transfer, selected: LibraryCharacterSummary) {
  const { id } = selected
  const local = await localCharacter(fs, id, assertCurrent)
  const remote = await library.getCharacter(id)
  assertCurrent()
  if (remote.id !== id || remote.revision !== selected.revision || remote.name !== selected.name)
    throw new StudioLibraryError(409)
  const entry = readLibraryCharacter(remote.source, id)
  if (entry.name !== selected.name)
    throw new StudioLibraryError(422)
  if (local.content !== null && local.content !== entry.source) {
    const previous = readLibraryCharacter(local.content, id)
    if (!await confirm(previous.name))
      return false
  }
  // A second file with the same ID could appear during the request or confirmation.
  if ((await localCharacter(fs, id, assertCurrent)).path !== local.path)
    throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  await commitStudioContentSource(local, entry.source, assertCurrent)
  return true
}
