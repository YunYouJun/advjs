// @vitest-environment node

import type { RemoteApp } from '../types/remote'
import type { IFileSystem } from '../utils/fs'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { compileProject } from '@advjs/core'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useStudioAdvConfig } from '../composables/useStudioAdvConfig'
import { createManagedAssetUploader } from '../utils/assetUpload'
import { configureManagedCloudSync, downloadBlobFromCloud, uploadToCloud } from '../utils/cloudSync'
import { upsertStudioProjectAsset } from '../utils/projectAssets'

const { createAssetService } = createRequire(import.meta.url)('../../tests/contracts/advjsAssets/service.js')
const project = vi.hoisted(() => ({ content: undefined as unknown }))
vi.mock('../composables/useProjectContent', () => ({ useProjectContent: () => project.content }))
vi.mock('../stores/useStudioStore', () => ({ useStudioStore: () => ({ currentProject: { name: 'Ferry' } }) }))

const image = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')], { type: 'image/png' })
const path = 'adv/assets/backgrounds/pier.png'
const assetId = 'background/sunset'
const key = `adv-projects/ferry/${path}`
const config = { bucket: '', region: '' }

// Use the archived service for its real reservation, finalization and preview checks.
// Only storage, metadata persistence and the function envelope are local substitutes.
function serviceFor(origin: string, uploaded: () => Blob) {
  let upload: unknown
  let asset: unknown
  return createAssetService({
    clock: () => new Date(),
    defaultQuotaBytes: 1024,
    drivePreviewToken: 'unused-in-user-preview',
    id: (prefix: string) => `${prefix}-1`,
    repository: {
      createUpload: (record: unknown) => { upload = record },
      getUpload: () => upload,
      getAssetByPath: (owner: string, projectId: string, relative: string) =>
        owner === 'author' && projectId === 'ferry' && relative === path ? asset : undefined,
      commitUpload: ({ object }: { object: object }) => {
        asset = { ...object, status: 'ready' }
        return asset
      },
    },
    storage: {
      createUploadGrant: ({ contentType, expiresAt }: { contentType: string, expiresAt: number }) =>
        ({ url: `${origin}/upload`, headers: { 'Content-Type': contentType }, expiresAt }),
      finalize: async () => ({
        bytes: uploaded().size,
        contentType: uploaded().type,
        sha256: createHash('sha256').update(new Uint8Array(await uploaded().arrayBuffer())).digest('hex'),
        versionId: 'v1',
        privateKey: 'private/ferry/pier.png',
      }),
      preview: ({ expiresAt }: { expiresAt: number }) => ({ url: `${origin}/preview`, expiresAt }),
    },
  })
}

function openProject(root: string) {
  return {
    exists: async (file: string) => readFile(join(root, file)).then(() => true, () => false),
    mkdir: async (dir: string) => { await mkdir(join(root, dir), { recursive: true }) },
    readFile: (file: string) => readFile(join(root, file), 'utf8'),
    writeFile: (file: string, content: string) => writeFile(join(root, file), content),
    readBlobUrl: async (file: string) => URL.createObjectURL(new Blob([await readFile(join(root, file))], { type: 'image/png' })),
  } as IFileSystem
}

describe('local Studio image hosting contract probe', () => {
  it('checks the scene publisher against the archived project-file reservation contract before any PUT', async () => {
    const service = serviceFor('http://127.0.0.1', () => image)
    const fetcher = vi.fn()
    const uploader = createManagedAssetUploader({
      callFunction: async ({ data }) => ({ result: await service.reserveUpload('author', data) }),
    }, { fetcher })
    await expect(uploader.upload({ projectId: 'ferry', assetId, fileName: 'pier.png', file: image, kind: 'background', type: 'image' }))
      .rejects
      .toMatchObject({ code: 'INVALID_INPUT', message: expect.stringContaining('adv-projects/') })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('round-trips a PNG through the sync client and resolves the saved scene by logical ID after reopening', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adv-studio-image-'))
    let stored = new Blob()
    const server = createServer(async (req, res) => {
      if (req.method === 'PUT' && req.url === '/upload') {
        const chunks: Buffer[] = []
        for await (const chunk of req)
          chunks.push(chunk)
        stored = new Blob([Buffer.concat(chunks)], { type: req.headers['content-type'] })
        res.writeHead(200).end()
      }
      else if (req.method === 'GET' && req.url === '/preview') {
        res.writeHead(200, { 'Content-Type': stored.type }).end(Buffer.from(await stored.arrayBuffer()))
      }
      else {
        res.writeHead(404).end()
      }
    })
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string')
        throw new Error('Expected a loopback port')
      const service = serviceFor(`http://127.0.0.1:${address.port}`, () => stored)
      const callFunction: RemoteApp['callFunction'] = async ({ name, data }) => {
        expect(name).toBe('advjsAssets')
        switch (data.action) {
          case 'reserveUpload': return { result: { ok: true, upload: await service.reserveUpload('author', data) } }
          case 'finalizeUpload': return { result: { ok: true, asset: await service.finalizeUpload('author', data.uploadId) } }
          case 'createPreview': return { result: { ok: true, preview: await service.createUserPreview('author', data.key) } }
          default: throw new Error(`Unexpected action ${data.action}`)
        }
      }
      configureManagedCloudSync({ callFunction } as RemoteApp)
      await uploadToCloud(config, key, image)
      const downloaded = await downloadBlobFromCloud(config, key)
      expect(downloaded.type).toBe(image.type)
      expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(new Uint8Array(await image.arrayBuffer()))

      const fs = openProject(root)
      await fs.mkdir(dirname(path))
      await writeFile(join(root, path), Buffer.from(await downloaded.arrayBuffer()))
      await upsertStudioProjectAsset(fs, { id: assetId, type: 'image', kind: 'background', path: 'backgrounds/pier.png' }, { catalogId: 'ferry' })
      const source = {
        'adv.config.json': '{"root":"adv","format":"adv-md"}',
        'adv/scenes/pier.md': `---\nid: pier\nname: 渡口\ntype: image\nassetId: ${assetId}\n---\n`,
        'adv/chapters/start.adv.md': '【渡口，黄昏，外景】\n\n> 船开了。',
      }
      for (const [file, text] of Object.entries(source)) {
        await fs.mkdir(dirname(file))
        await fs.writeFile(file, text)
      }
      const reopened = openProject(root)
      const paths = [...Object.keys(source), 'adv/assets.json', 'adv/assets/backgrounds.json']
      const files = Object.fromEntries(await Promise.all(paths.map(async file => [file, await reopened.readFile(file)])))
      expect(JSON.stringify(files)).not.toMatch(/127\.0\.0\.1|blob:|private\//u)
      const compiled = await compileProject({ files })
      expect(compiled.diagnostics).toEqual([])
      expect(compiled.project.scenes[0]?.assetId).toBe(assetId)
      project.content = { getFs: () => reopened, characters: ref([]), chapters: ref([]), scenes: ref(compiled.project.scenes), audios: ref([]) }
      const preview = useStudioAdvConfig()
      try {
        await preview.refresh()
        const scene = preview.gameConfigRef.value.scenes?.[0]
        if (scene?.type !== 'image')
          throw new Error('Missing preview image')
        expect(scene.src).toMatch(/^blob:/u)
        const response = await fetch(scene.src)
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(await image.arrayBuffer()))
      }
      finally {
        preview.dispose()
      }
    }
    finally {
      server.close()
      server.closeAllConnections()
      await rm(root, { recursive: true, force: true })
    }
  })
})
