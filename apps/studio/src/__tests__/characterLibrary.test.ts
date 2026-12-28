import type { BrowserAuthClient } from '@yunlefun/auth/session'
import type { IFileSystem } from '../utils/fs'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { createStudioSession, localStudioOrigin, resolveStudioService } from '../auth/yunle-studio'
import { useAuthStore } from '../stores/useAuthStore'
import { importLibraryCharacter, saveLibraryCharacter } from '../utils/characterLibrary'
import { StudioLibraryError } from '../utils/studioLibrary'

const path = 'adv/characters/梅.character.md'
const source = '---\nid: 梅\nname: 梅\ncustom: red\n---\n# Draft\n'
const entry = { id: '梅', name: '梅', revision: 'r1', updatedAt: '2026-12-27T00:00:00Z' }

function workspace() {
  const files = new Map([[path, source]])
  const fs = {
    exists: async (name: string) => files.has(name),
    listFiles: async () => [...files.keys()],
    readFile: async (name: string) => files.get(name),
    writeFile: vi.fn(async (name: string, content: string) => { files.set(name, content) }),
    flush: vi.fn(async () => {}),
  } as unknown as IFileSystem
  const library = {
    saveCharacter: vi.fn(async () => entry),
    getCharacter: vi.fn(async () => ({ ...entry, source: `${source}Revised` })),
  }
  return { files, fs, library, assertCurrent: vi.fn(), confirm: vi.fn(async () => true) }
}

describe('personal character library', () => {
  it('matches by frontmatter ID, respects author filenames and refuses ambiguous duplicates', async () => {
    const w = workspace()
    const renamed = 'adv/characters/first.character.md'
    w.files.delete(path)
    w.files.set(renamed, source)
    await saveLibraryCharacter(w, '梅')
    expect(w.library.saveCharacter).toHaveBeenCalledWith('梅', '梅', source, null)
    await importLibraryCharacter(w, entry)
    expect(w.files.has(path)).toBe(false)
    expect(w.files.get(renamed)).toBe(`${source}Revised`)
    w.files.set(path, source)
    await expect(importLibraryCharacter(w, entry)).rejects.toThrow('ADV_STUDIO_SOURCE_CONFLICT')
  })

  it('creates with an explicit null revision and updates only the confirmed version', async () => {
    const w = workspace()
    await saveLibraryCharacter(w, '梅')
    expect(w.library.saveCharacter).toHaveBeenCalledWith('梅', '梅', source, null)
    expect(w.confirm).not.toHaveBeenCalled()
    w.confirm.mockResolvedValueOnce(false)
    await saveLibraryCharacter(w, '梅', entry)
    expect(w.library.saveCharacter).toHaveBeenCalledTimes(1)
    await saveLibraryCharacter(w, '梅', entry)
    expect(w.library.saveCharacter).toHaveBeenLastCalledWith('梅', '梅', source, 'r1')
  })

  it('preserves custom fields and prose, and never replaces an edited project file silently', async () => {
    const w = workspace()
    w.files.clear()
    expect(await importLibraryCharacter(w, entry)).toBe(true)
    expect(w.confirm).not.toHaveBeenCalled()
    expect(w.files.get(path)).toBe(`${source}Revised`)
    w.files.set(path, source)
    w.confirm.mockResolvedValueOnce(false)
    expect(await importLibraryCharacter(w, entry)).toBe(false)
    expect(w.files.get(path)).toBe(source)
    expect(w.fs.flush).toHaveBeenCalledTimes(1)
  })

  it.each(['save', 'import'])('stops %s if the file changes while confirming', async (operation) => {
    const w = workspace()
    w.confirm.mockImplementation(async () => {
      w.files.set(path, 'changed elsewhere')
      return true
    })
    await expect(operation === 'save' ? saveLibraryCharacter(w, '梅', entry) : importLibraryCharacter(w, entry)).rejects.toThrow('ADV_STUDIO_SOURCE_CONFLICT')
    expect(w.library.saveCharacter).not.toHaveBeenCalled()
    expect(w.fs.writeFile).not.toHaveBeenCalled()
  })

  it.each(['save', 'import'])('stops %s if a duplicate ID appears while confirming', async (operation) => {
    const w = workspace()
    w.confirm.mockImplementation(async () => {
      w.files.set('adv/characters/second.character.md', source)
      return true
    })
    await expect(operation === 'save' ? saveLibraryCharacter(w, '梅', entry) : importLibraryCharacter(w, entry)).rejects.toThrow('ADV_STUDIO_SOURCE_CONFLICT')
    expect(w.library.saveCharacter).not.toHaveBeenCalled()
    expect(w.fs.writeFile).not.toHaveBeenCalled()
  })

  it('rejects changed cloud revisions, inconsistent source and stale scopes', async () => {
    const w = workspace()
    await expect(importLibraryCharacter(w, { ...entry, revision: 'old' })).rejects.toMatchObject({ status: 409 })
    w.library.getCharacter.mockResolvedValueOnce({ ...entry, source: source.replace('id: 梅', 'id: other') })
    await expect(importLibraryCharacter(w, entry)).rejects.toThrow()
    w.confirm.mockImplementation(async () => {
      w.assertCurrent.mockImplementation(() => {
        throw new Error('switched')
      })
      return true
    })
    await expect(importLibraryCharacter(w, entry)).rejects.toThrow('switched')
    expect(w.fs.writeFile).not.toHaveBeenCalled()
  })
})

describe('studio identity', () => {
  it('pins production login and API endpoints to the registered HTTPS app', () => {
    const local = 'http://localhost:4380'
    const web = 'https://studio.advjs.org'
    expect(resolveStudioService(web, local)).toEqual({
      issuer: 'https://auth.yunle.fun/api/auth',
      origin: 'https://api.yunle.fun',
      resource: 'https://advjs-api.yunle.fun',
      redirectUri: 'https://studio.advjs.org/auth/callback',
      allowLocalhostHttp: false,
    })
    for (const host of ['http://studio.advjs.org', 'https://studio.advjs.org.example', 'https://studio.advjs.org:8443', 'https://preview.pages.dev', 'null', 'http://localhost:3455/path'])
      expect(resolveStudioService(host, local)).toBeUndefined()
    expect(resolveStudioService('http://localhost:3455', local)).toMatchObject({
      origin: local,
      issuer: `${local}/api/auth`,
      allowLocalhostHttp: true,
    })
  })

  it('requires a local app and an exact loopback origin', () => {
    const origin = 'http://127.0.0.1:4380'
    expect(localStudioOrigin(origin, 'localhost')).toBe(origin)
    expect(localStudioOrigin(origin, 'studio.advjs.org')).toBeUndefined()
    for (const config of [undefined, 'garbage', 'https://api.yunle.fun', 'https://localhost.example', `${origin}/path`, 'http://name@localhost:4380'])
      expect(localStudioOrigin(config, 'localhost')).toBeUndefined()
  })

  it('drops an outstanding request when an author logs out, even after signing in again', async () => {
    setActivePinia(createPinia())
    const mirror = useAuthStore()
    const token = Promise.withResolvers<string>()
    const sdk = { getAccessToken: () => token.promise, fetchUserInfo: async () => ({ userId: 'a', name: 'Author' }), clearSession: vi.fn() }
    const auth = createStudioSession(resolveStudioService('http://127.0.0.1:3455', 'http://127.0.0.1:4380')!, mirror, sdk as unknown as BrowserAuthClient)
    await auth.refresh()
    expect(mirror.userId).toBe('a')
    expect(mirror.session).toBeUndefined()
    const pending = auth.library.listCharacters()
    await auth.logout()
    expect(mirror.isLoggedIn).toBe(false)
    await auth.refresh()
    token.resolve('test')
    await expect(pending).rejects.toBeInstanceOf(StudioLibraryError)
    expect(sdk.clearSession).toHaveBeenCalledOnce()
  })
})
