import type { InjectionKey } from 'vue'
import type { CloudFileInfo } from './cloudSync'

export interface LibraryCharacterSummary {
  id: string
  name: string
  revision: string
  updatedAt: string
}
export interface LibraryCharacter extends LibraryCharacterSummary {
  source: string
}

export class StudioLibraryError extends Error {
  constructor(readonly status: number) {
    super(`Studio Library HTTP ${status}`)
  }
}

export function projectFilePrefix(project: { projectId: string, cosPrefix?: string }) {
  const value = project.cosPrefix || project.projectId
  const slug = value.replace(/^adv-projects\//u, '').replace(/\/$/u, '')
  if (!slug || slug.includes('/') || slug.startsWith('.') || /[\\:?#%]/u.test(slug))
    throw new Error('Invalid Studio project key')
  return `adv-projects/${slug}/`
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createStudioLibrary(
  origin: string,
  authorize: () => Promise<{ token: string, assertCurrent: () => void }>,
  fetcher: typeof fetch = fetch,
) {
  async function request<T>(path: string, read: (response: Response) => Promise<T>, init: RequestInit = {}, session?: Awaited<ReturnType<typeof authorize>>) {
    const { token, assertCurrent } = session ?? await authorize()
    assertCurrent()
    const response = await fetcher(`${origin}/v1/advjs/${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    })
    assertCurrent()
    if (!response.ok)
      throw new StudioLibraryError(response.status)
    const result = await read(response)
    assertCurrent()
    return result
  }

  const json = <T>(path: string, init?: RequestInit) => request<T>(path, response => response.json(), init)
  const fileUrl = (key: string) => `files/content?key=${encodeURIComponent(key)}`
  return {
    health: () => json<{ uid: string, maxFileBytes: number }>('library'),
    listCharacters: async () => (await json<{ characters: LibraryCharacterSummary[] }>('characters')).characters,
    getCharacter: (id: string) => json<LibraryCharacter>(`characters/${encodeURIComponent(id)}`),
    saveCharacter: (id: string, name: string, source: string, expectedRevision: string | null) =>
      json<LibraryCharacterSummary>(`characters/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, source, expectedRevision }),
      }),
    listFiles: async (prefix: string) => (await json<{ files: CloudFileInfo[] }>(`files?prefix=${encodeURIComponent(prefix)}`)).files,
    async upload(key: string, body: Blob, contentType: string) {
      const session = await authorize()
      const digest = await sha256(body)
      const file = await request<CloudFileInfo & { sha256: string }>(fileUrl(key), response => response.json(), {
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'X-Content-SHA256': digest },
        body,
      }, session)
      if (file.sha256 !== digest || file.key !== key || file.size !== body.size)
        throw new StudioLibraryError(422)
      return file
    },
    download: (key: string) => request(fileUrl(key), async (response) => {
      const blob = await response.blob()
      if (await sha256(blob) !== response.headers.get('X-Content-SHA256'))
        throw new StudioLibraryError(422)
      return blob
    }),
    deleteFile: (key: string) => request(fileUrl(key), async () => {}, { method: 'DELETE' }),
  }
}

export type StudioLibrary = ReturnType<typeof createStudioLibrary>
export const studioLibraryKey: InjectionKey<StudioLibrary> = Symbol('studio:library')
