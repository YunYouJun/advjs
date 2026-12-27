import type { IFileSystem } from './fs'
import type { LibraryCharacterSummary, StudioLibrary } from './studioLibrary'
import { projectCharacterPath, readLibraryCharacter } from '@advjs/core'
import { commitStudioContentSource, readStudioContentSource } from './projectContentMutation'
import { StudioLibraryError } from './studioLibrary'

interface Transfer {
  fs: IFileSystem
  library: Pick<StudioLibrary, 'getCharacter' | 'saveCharacter'>
  assertCurrent: () => void
  confirm: (name: string) => Promise<boolean>
}

/** Save exactly the version on disk that was presented for confirmation. */
export async function saveLibraryCharacter({ fs, library, assertCurrent, confirm }: Transfer, id: string, existing?: LibraryCharacterSummary) {
  const path = projectCharacterPath(id)
  const { content } = await readStudioContentSource(fs, path, assertCurrent)
  if (!content || (existing && existing.id !== id))
    throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  const entry = readLibraryCharacter(content, id)
  if (existing) {
    if (!await confirm(existing.name))
      return
    if ((await readStudioContentSource(fs, path, assertCurrent)).content !== content)
      throw new Error('ADV_STUDIO_SOURCE_CONFLICT')
  }
  assertCurrent()
  return library.saveCharacter(id, entry.name, entry.source, existing?.revision ?? null)
}

export async function importLibraryCharacter({ fs, library, assertCurrent, confirm }: Transfer, selected: LibraryCharacterSummary) {
  const { id } = selected
  const local = await readStudioContentSource(fs, projectCharacterPath(id), assertCurrent)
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
  assertCurrent()
  await commitStudioContentSource(local, entry.source, assertCurrent)
  return true
}
