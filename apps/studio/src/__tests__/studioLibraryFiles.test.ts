// @vitest-environment node

import type { IFileSystem } from '../utils/fs'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { compileProject } from '@advjs/core'
import { stringifySceneMd } from '@advjs/parser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { configureStudioCloudFiles, downloadBlobFromCloud, listCloudFilesDetailed, uploadToCloud } from '../utils/cloudSync'
import { planSceneImage, sceneImageLocation, verifySceneImage } from '../utils/sceneImage'
import { createStudioLibrary, projectFilePrefix, StudioLibraryError } from '../utils/studioLibrary'

const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const image = new Blob([bytes], { type: 'image/png' })
const digest = createHash('sha256').update(bytes).digest('hex')
const decode = async () => ({ width: 1, height: 1 })
const origin = 'http://127.0.0.1:4380'
const authorize = async () => ({ token: 'local-test', assertCurrent: vi.fn() })
const config = { bucket: '', region: '' }
const prefix = projectFilePrefix({ projectId: 'ferry' })
const key = `${prefix}adv/assets/backgrounds/一.png`

afterEach(() => configureStudioCloudFiles(undefined))

describe('scene image catalog and private file sync', () => {
  it('compiles a new scene with the staged manifest and resolves its immutable image after reopening', async () => {
    const plan = await planSceneImage({}, 'ferry', 'pier', image, decode)
    expect(plan.media.path).toBe(`adv/assets/scenes/pier/background.${digest}.png`)
    const files: Record<string, string> = {
      'adv.config.json': '{"root":"adv","format":"adv-md"}',
      'adv/scenes/pier.md': stringifySceneMd({ id: 'pier', type: 'image', name: '渡口', assetId: plan.id }),
      'adv/chapters/start.adv.md': '【渡口，黄昏，外景】\n\n> 船开了。',
      ...plan.writes,
    }
    expect(JSON.stringify(files)).not.toMatch(/blob:|127\.0\.0\.1|adv-projects\//)
    const compiled = await compileProject({ files })
    expect(compiled.diagnostics).toEqual([])
    expect(compiled.project.scenes[0]?.assetId).toBe(plan.id)
    const fs = {
      exists: async (path: string) => Object.hasOwn(files, path),
      readFile: async (path: string) => files[path],
    } as IFileSystem
    const reopened = await sceneImageLocation(fs, plan.id)
    expect(reopened.path).toBe(plan.media.path)
    expect(reopened.asset).toMatchObject({ sha256: digest, bytes: bytes.length })
    expect(() => verifySceneImage(reopened.asset, { width: 1, height: 1, bytes: image.size, mimeType: 'image/png', sha256: 'other' })).toThrow('STUDIO_IMAGE_CHANGED')
  })

  it('honors non-default project roots and rejects invalid images before writing', async () => {
    const files = { 'adv/assets.json': JSON.stringify({ schemaVersion: 2, id: 'ferry', defaultProfile: 'local', profiles: { local: { provider: 'project', root: 'public/art' } }, assets: [] }) }
    const plan = await planSceneImage(files, 'ferry', 'pier', image, decode)
    expect(plan.media.path).toMatch(/^public\/art\/scenes\/pier\//)
    await expect(planSceneImage(files, 'ferry', 'pier', new Blob(['invalid'], { type: 'image/png' }), decode)).rejects.toThrow('STUDIO_IMAGE_FORMAT')
    await expect(planSceneImage({ 'adv/assets/index.json': '{}' }, 'ferry', 'pier', image, decode)).rejects.toThrow('STUDIO_IMAGE_LEGACY_CATALOG')
  })

  it('uses the same authenticated file contract for project upload, listing and preview', async () => {
    const file = { key, contentType: image.type, size: bytes.length, sha256: digest, lastModified: new Date().toISOString() }
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.origin).toBe(origin)
      expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
      const headers = new Headers(init?.headers)
      expect(headers.get('Authorization')).toBe('Bearer local-test')
      if (url.pathname === '/v1/advjs/files') {
        expect(url.searchParams.get('prefix')).toBe(prefix)
        return Response.json({ files: [file] })
      }
      expect(url.searchParams.get('key')).toBe(key)
      if (init?.method === 'PUT') {
        expect(headers.get('X-Content-SHA256')).toBe(digest)
        expect(init.body).toBe(image)
        return Response.json(file)
      }
      return new Response(image, { headers: { 'X-Content-SHA256': digest } })
    })
    configureStudioCloudFiles(createStudioLibrary(origin, authorize, request))
    await uploadToCloud(config, key, image)
    expect(await listCloudFilesDetailed(config, prefix)).toEqual([file])
    const stored = await downloadBlobFromCloud(config, key)
    expect(Buffer.from(await stored.arrayBuffer())).toEqual(bytes)
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('fails closed on corrupt media, incorrect receipts, quota and missing files', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response('corrupt', { headers: { 'X-Content-SHA256': digest } }))
      .mockResolvedValueOnce(Response.json({ key: 'wrong', size: image.size, sha256: digest }))
      .mockResolvedValueOnce(new Response(null, { status: 413 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
    const library = createStudioLibrary(origin, authorize, request)
    await expect(library.download(key)).rejects.toMatchObject({ status: 422 })
    await expect(library.upload(key, image, image.type)).rejects.toMatchObject({ status: 422 })
    await expect(library.upload(key, image, image.type)).rejects.toMatchObject({ status: 413 })
    await expect(library.download(key)).rejects.toMatchObject({ status: 404 })
  })

  it('does not continue uploading under another identity after hashing', async () => {
    const request = vi.fn()
    let current = true
    const library = createStudioLibrary(origin, async () => ({
      token: 'first',
      assertCurrent() {
        if (!current)
          throw new StudioLibraryError(401)
      },
    }), request)
    const upload = library.upload(key, image, image.type)
    current = false
    await expect(upload).rejects.toMatchObject({ status: 401 })
    expect(request).not.toHaveBeenCalled()
  })

  it('normalizes an existing project prefix without any path traversal', () => {
    expect(projectFilePrefix({ projectId: 'local', cosPrefix: 'adv-projects/ferry/' })).toBe(prefix)
    for (const projectId of ['a/other', '..', 'a\\b', 'x?y', 'x%20', '/'])
      expect(() => projectFilePrefix({ projectId })).toThrow()
  })
})
