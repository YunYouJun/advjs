import type { MusicGenerationJob, VoiceGenerationJob } from '@advjs/audio'
import type { AdvAgentIntegrationStatus, AdvCharacterAvatar, AdvGameConfig, AdvProjectCompileResult, AdvProjectFileMap, AdvVoiceLibrarySnapshot, AdvVoiceSelectInput } from '@advjs/types'
import type { EditorMusicJobsPort, EditorMusicJobsReviewedPlan, EditorMusicJobsSnapshot, EditorVoiceJobsPort, EditorVoiceJobsReviewedPlan, EditorVoiceJobsSnapshot } from '../../../../../packages/advjs/shared/editor-audio'
import type { ProjectFileChange } from '../../workspaces/project'
import type { BrowserProjectDirectory, BrowserProjectFile } from '../browser/project'
import { createAdvAssetCatalog } from '@advjs/assets'
import { resolveRuntimeAudioAsset } from '@advjs/audio'

export interface LocalEditorSession {
  origin: string
  token: string
}

export interface LocalBridgeProject {
  files: AdvProjectFileMap
  filePaths?: string[]
  virtualFiles?: string[]
  result: AdvProjectCompileResult
  root: string
}

export interface LocalBridgeChange {
  event: string
  path: string
}

export interface LocalBridgeWatch {
  done: Promise<void>
  stop: () => void
}

export interface LocalBridgeAdapterOptions extends LocalEditorSession {
  fetch?: typeof globalThis.fetch
}

export interface LocalFileHandle extends BrowserProjectFile {
  path: string
  createWritable: () => Promise<{
    close: () => Promise<void>
    write: (content: string | Blob) => Promise<void>
  }>
}

export interface LocalDirectoryHandle extends BrowserProjectDirectory {
  path: string
  getDirectoryHandle: (name: string) => Promise<LocalDirectoryHandle>
  getFileHandle: (name: string) => Promise<LocalFileHandle>
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', '::1', 'localhost'])
const API_PREFIX = '/__advjs/api/'

export function parseLocalEditorSession(value: string): LocalEditorSession | undefined {
  try {
    const url = new URL(value)
    const token = new URLSearchParams(url.hash.slice(1)).get('advjs-token')
    if (!token || url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname))
      return undefined
    return { origin: url.origin, token }
  }
  catch {
    return undefined
  }
}

function compareText(left: string, right: string) {
  return left.localeCompare(right, 'en')
}

function joinPath(parent: string, name: string) {
  return parent ? `${parent}/${name}` : name
}

export function createLocalBridgeAdapter(options: LocalBridgeAdapterOptions) {
  const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
  const assetBlobUrls = new Set<string>()
  const previewBlobUrls = new Set<string>()
  let disposed = false
  let previewGeneration = 0

  function assertActive(generation?: number) {
    if (disposed || (generation !== undefined && generation !== previewGeneration))
      throw new DOMException('Local asset request was superseded or disposed', 'AbortError')
  }

  async function request(path: string, init: RequestInit = {}) {
    const response = await fetcher(`${options.origin}${API_PREFIX}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${options.token}`,
        ...init.headers,
      },
    })
    if (!response.ok) {
      const detail = await response.json().catch(() => undefined) as { error?: string } | undefined
      throw new Error(detail?.error ?? `Local Editor request failed (${response.status})`)
    }
    return response
  }

  async function loadProject() {
    return await (await request('project')).json() as LocalBridgeProject
  }

  async function loadCodexStatus() {
    return await (await request('agent/codex')).json() as AdvAgentIntegrationStatus
  }

  async function readFile(path: string) {
    return await (await request(`file?path=${encodeURIComponent(path)}`)).text()
  }

  async function readAsset(path: string) {
    return await (await request(`asset?path=${encodeURIComponent(path)}`)).blob()
  }

  async function createAssetBlobUrl(path: string, generation?: number) {
    assertActive(generation)
    const blob = await readAsset(path)
    assertActive(generation)
    const url = URL.createObjectURL(blob)
    ;
    (generation !== undefined ? previewBlobUrls : assetBlobUrls).add(url)
    return url
  }

  async function readAssetBlobUrl(path: string, preview = false) {
    return await createAssetBlobUrl(path, preview ? previewGeneration : undefined)
  }

  async function resolvePreviewConfig(
    compilation: AdvProjectCompileResult,
    previewConfig: AdvGameConfig,
  ): Promise<AdvGameConfig> {
    assertActive()
    const generation = ++previewGeneration
    for (const url of previewBlobUrls)
      URL.revokeObjectURL(url)
    previewBlobUrls.clear()
    const portraitUrls = new Map<string, Promise<string>>()
    async function portraitUrl(src: string | undefined) {
      assertActive(generation)
      if (!src || /^(?:https?:|blob:|data:)/u.test(src))
        return src
      if (!portraitUrls.has(src))
        portraitUrls.set(src, createAssetBlobUrl(src, generation))
      return await portraitUrls.get(src)
    }
    const characters = await Promise.all((previewConfig.characters ?? []).map(async (character) => {
      const avatar = await portraitUrl(character.avatar).catch(() => undefined)
      const avatars = character.avatars
        ? Object.fromEntries((await Promise.all(Object.entries(character.avatars).map(async ([status, portrait]): Promise<[string, AdvCharacterAvatar][]> => {
            try {
              return [[status, { ...portrait, src: await portraitUrl(portrait.src) as string }]]
            }
            catch {
              // Missing optional variants must not prevent previewing the story.
              return []
            }
          }))).flat())
        : undefined
      return { ...character, avatar, ...(avatars ? { avatars } : {}) }
    }))
    assertActive(generation)
    const manifest = compilation.project.assets
    if (!manifest || !manifest.assets.length)
      return { ...previewConfig, characters }
    const catalog = createAdvAssetCatalog(manifest, {
      profile: manifest.profiles.local ? 'local' : undefined,
      adapter: {
        async resolve(asset) {
          if (asset.provider === 'project')
            return await createAssetBlobUrl(asset.location, generation)
          if (/^(?:https?:|blob:|data:)/u.test(asset.location))
            return asset.location
          if (!asset.baseUrl)
            throw new Error(`Asset profile "${asset.profile}" has no baseUrl`)
          return new URL(asset.location, asset.baseUrl).href
        },
      },
    })
    const projectScenes = new Map(compilation.project.scenes.map(scene => [scene.id, scene]))
    const scenes = await Promise.all(previewConfig.scenes.map(async (scene) => {
      const assetId = projectScenes.get(scene.id)?.assetId
      if (!assetId)
        return scene
      const resolved = await catalog.resolve(assetId)
      return { ...scene, src: resolved.src }
    }))
    const audio = previewConfig.audio && {
      ...previewConfig.audio,
      assets: Object.fromEntries(await Promise.all(Object.entries(previewConfig.audio.assets).map(async ([id, asset]) => {
        const native = catalog.get(id)
        if (!native)
          return [id, asset]
        return [id, await resolveRuntimeAudioAsset(native, async variant => (await catalog.resolve(id, { variant })).src)]
      }))),
    }
    assertActive(generation)
    return { ...previewConfig, characters, scenes, audio }
  }

  async function writeProjectFile(path: string, content: string) {
    return await (await request(`file?path=${encodeURIComponent(path)}`, {
      body: content,
      method: 'PUT',
    })).json()
  }

  async function writeFiles(changes: ProjectFileChange[]) {
    await request('changes', { method: 'POST', body: JSON.stringify(changes), headers: { 'content-type': 'application/json' } })
  }

  async function importAsset(path: string, file: Blob) {
    await request(`asset?path=${encodeURIComponent(path)}`, { method: 'PUT', body: file })
  }
  async function removeImportedAsset(path: string, file: Blob) {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('')
    await request(`asset?path=${encodeURIComponent(path)}`, { method: 'DELETE', headers: { 'if-match': hash } })
  }

  function dispose() {
    disposed = true
    previewGeneration++
    for (const url of previewBlobUrls) URL.revokeObjectURL(url)
    previewBlobUrls.clear()
    for (const url of assetBlobUrls) URL.revokeObjectURL(url)
    assetBlobUrls.clear()
  }

  function createDirectoryHandle(files: AdvProjectFileMap, name: string, paths = Object.keys(files)): LocalDirectoryHandle {
    function directory(path: string, directoryName: string): LocalDirectoryHandle {
      const childPrefix = path ? `${path}/` : ''
      const childNames = new Set<string>()
      for (const filePath of paths) {
        if (!filePath.startsWith(childPrefix))
          continue
        const child = filePath.slice(childPrefix.length).split('/')[0]
        if (child)
          childNames.add(child)
      }

      const handle: LocalDirectoryHandle = {
        kind: 'directory',
        name: directoryName,
        path,
        async getDirectoryHandle(childName) {
          const childPath = joinPath(path, childName)
          if (!paths.some(filePath => filePath.startsWith(`${childPath}/`)))
            throw new DOMException(`Directory not found: ${childPath}`, 'NotFoundError')
          return directory(childPath, childName)
        },
        async getFileHandle(childName) {
          const childPath = joinPath(path, childName)
          if (!paths.includes(childPath))
            throw new DOMException(`File not found: ${childPath}`, 'NotFoundError')
          return file(childPath, childName)
        },
        async* values() {
          for (const childName of [...childNames].sort(compareText)) {
            const childPath = joinPath(path, childName)
            if (paths.includes(childPath))
              yield file(childPath, childName)
            else
              yield directory(childPath, childName)
          }
        },
      }
      return handle
    }

    function file(path: string, fileName: string): LocalFileHandle {
      return {
        kind: 'file',
        name: fileName,
        path,
        async createWritable() {
          let nextContent = files[path] ?? ''
          return {
            async close() {
              await writeProjectFile(path, nextContent)
              files[path] = nextContent
            },
            async write(content) {
              nextContent = typeof content === 'string' ? content : await content.text()
            },
          }
        },
        async getFile() {
          if (/\.(?:aac|avif|bmp|flac|gif|jpe?g|m4a|mp3|mp4|ogg|ogv|opus|png|svg|wav|webm|webp|mov)$/iu.test(path)) {
            const blob = await readAsset(path)
            return new File([blob], fileName, { type: blob.type })
          }
          const content = await readFile(path)
          return new File([content], fileName, {
            lastModified: Date.now(),
            type: 'text/plain',
          })
        },
      }
    }

    return directory('', name)
  }

  function watch(onChange: (change: LocalBridgeChange) => void): LocalBridgeWatch {
    const controller = new AbortController()
    const done = (async () => {
      const response = await request('events', { signal: controller.signal })
      const reader = response.body?.getReader()
      if (!reader)
        return
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done)
          break
        buffer += decoder.decode(value, { stream: true }).replaceAll('\r\n', '\n')
        let boundary = buffer.indexOf('\n\n')
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          const data = block
            .split('\n')
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice('data:'.length).trimStart())
            .join('\n')
          if (data)
            onChange(JSON.parse(data) as LocalBridgeChange)
          boundary = buffer.indexOf('\n\n')
        }
      }
    })().catch((error) => {
      if (!controller.signal.aborted)
        throw error
    })
    return {
      done,
      stop: () => controller.abort(),
    }
  }

  return {
    createDirectoryHandle,
    dispose,
    importAsset,
    removeImportedAsset,
    readAssetBlobUrl,
    readAsset,
    writeFiles,
    loadCodexStatus,
    loadProject,
    origin: options.origin,
    readFile,
    voiceLibrary: async (signal?: AbortSignal) => await (await request('voice-library', { signal })).json() as AdvVoiceLibrarySnapshot,
    voiceProviderStatus: {
      read: async signal => await (await request('audio/provider-status', { signal })).json(),
      doctor: async (providerId, signal) => await (await request('audio/provider-status/doctor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerId }), signal })).json(),
    } satisfies import('@advjs/types').VoiceProviderStatusPort,
    voiceMaintenance: {
      read: async signal => await (await request('audio/providers', { signal })).json(),
      plan: async (input, signal) => await (await request('audio/providers/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      execute: async (input, signal) => await (await request('audio/providers/execute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      stop: async (providerId, signal) => { await request('audio/providers/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerId }), signal }) },
      enable: async (providerId, signal) => { await request('audio/providers/enable', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerId }), signal }) },
    } satisfies import('@advjs/types').VoiceProviderMaintenancePort,
    voiceAlignment: {
      alignTake: async (input, signal) => await (await request('audio/alignment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
    } satisfies import('@advjs/types').VoiceAlignmentPort,
    voiceDesign: {
      read: async signal => await (await request('audio/voice-design', { signal })).json(),
      saveVersion: async (input, signal) => await (await request('audio/voice-design/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      planPreview: async (input, signal) => await (await request('audio/voice-design/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      executePreview: async (input, signal) => await (await request('audio/voice-design/execute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      readPreview: async (id, signal) => await (await request(`audio/voice-design/previews/${encodeURIComponent(id)}`, { signal })).json(),
      cancelPreview: async (id, signal) => await (await request(`audio/voice-design/previews/${encodeURIComponent(id)}/cancel`, { method: 'POST', signal })).json(),
      readPreviewAudio: async (id, signal) => await (await request(`audio/voice-design/previews/${encodeURIComponent(id)}/media`, { signal })).blob(),
      registerSample: async (input, signal) => await (await request('audio/voice-design/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      selectSample: async (input, signal) => await (await request('audio/voice-design/select', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
      applyProfile: async (input, signal) => await (await request('audio/voice-design/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json(),
    } satisfies import('@advjs/types').VoiceDesignPort,
    voiceJobs: {
      read: async (signal?: AbortSignal) => await (await request('audio/jobs', { signal })).json() as EditorVoiceJobsSnapshot,
      plan: async (input, signal) => await (await request('audio/jobs/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as EditorVoiceJobsReviewedPlan,
      enqueue: async (input, signal) => await (await request('audio/jobs/enqueue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as VoiceGenerationJob,
      command: async (input, signal) => await (await request('audio/jobs/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as VoiceGenerationJob,
    } satisfies EditorVoiceJobsPort,
    musicJobs: {
      read: async (signal?: AbortSignal) => await (await request('audio/music-jobs', { signal })).json() as EditorMusicJobsSnapshot,
      plan: async (input, signal) => await (await request('audio/music-jobs/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as EditorMusicJobsReviewedPlan,
      enqueue: async (input, signal) => await (await request('audio/music-jobs/enqueue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as MusicGenerationJob,
      command: async (input, signal) => await (await request('audio/music-jobs/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal })).json() as MusicGenerationJob,
    } satisfies EditorMusicJobsPort,
    selectVoiceSample: async (input: AdvVoiceSelectInput) => await (await request('voice-selection', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json() as AdvVoiceLibrarySnapshot,
    readVoiceAudio: async (assetId: string, signal?: AbortSignal) => await (await request(`voice-audio?assetId=${encodeURIComponent(assetId)}`, { signal })).blob(),
    resolvePreviewConfig,
    token: options.token,
    watch,
    writeFile: writeProjectFile,
  }
}

export type LocalBridgeAdapter = ReturnType<typeof createLocalBridgeAdapter>
