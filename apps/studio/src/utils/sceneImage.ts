import type { AdvAssetEntry, AdvAssetLocationAdapter } from '@advjs/types'
import type { IFileSystem } from './fs'
import type { StudioImageMetadata } from './studioMediaInspectors'
import { ADV_ASSET_MANIFEST_PATH, ADV_LEGACY_ASSET_INDEX_PATH, createAdvAssetCatalog, isProjectImagePath, planAdvAssetManifestUpsert, projectImagePath } from '@advjs/core'
import { loadStudioAssetCatalog } from './projectAssets'
import { inspectStudioImage } from './studioMediaInspectors'

/** Resolve the catalog's actual local root. Never publish a remote fallback or a URL. */
const localPathAdapter: AdvAssetLocationAdapter = {
  resolve({ provider, location }) {
    if (provider !== 'project' || !isProjectImagePath(location))
      throw new Error('STUDIO_IMAGE_PATH')
    return location
  },
}

export async function sceneImageLocation(fs: IFileSystem, id: string) {
  const catalog = await loadStudioAssetCatalog(fs, localPathAdapter)
  try {
    const asset = catalog?.get(id)
    if (!catalog || asset?.type !== 'image' || !asset.path)
      throw new Error('STUDIO_IMAGE_MISSING')
    return { asset, path: (await catalog.resolve(id)).src }
  }
  finally {
    catalog?.dispose()
  }
}

export function verifySceneImage(asset: AdvAssetEntry, image: StudioImageMetadata) {
  if ((asset.sha256 && image.sha256 !== asset.sha256) || (asset.bytes !== undefined && image.bytes !== asset.bytes))
    throw new Error('STUDIO_IMAGE_CHANGED')
}

/** Prepare the scene, its asset record and its media for a single guarded commit. */
export async function planSceneImage(files: Record<string, string>, catalogId: string, sceneId: string, blob: Blob, decode?: Parameters<typeof inspectStudioImage>[1]) {
  if (!files[ADV_ASSET_MANIFEST_PATH] && files[ADV_LEGACY_ASSET_INDEX_PATH])
    throw new Error('STUDIO_IMAGE_LEGACY_CATALOG')
  const { image, data } = await inspectStudioImage(blob, decode)
  const extension = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType.slice(6)
  const path = projectImagePath('scene', sceneId, 'background', image.sha256, extension).slice('adv/assets/'.length)
  const id = `background/${sceneId}-${image.sha256.slice(0, 16)}`
  const asset: AdvAssetEntry = { id, type: 'image', kind: 'background', path, ...image }
  const { manifest, writes } = planAdvAssetManifestUpsert({ rootPath: ADV_ASSET_MANIFEST_PATH, files, asset, catalogId })
  const catalog = createAdvAssetCatalog(manifest, { profile: 'local', adapter: localPathAdapter })
  try {
    const resolved = await catalog.resolve(id)
    const media = { path: resolved.src, blob: new Blob([data], { type: image.mimeType }), sha256: image.sha256, bytes: image.bytes }
    return { id, writes, media }
  }
  finally {
    catalog.dispose()
  }
}
