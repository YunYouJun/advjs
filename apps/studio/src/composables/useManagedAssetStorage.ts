import type { AdvAssetEntry } from '@advjs/types'
import { inject, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthStore } from '../stores/useAuthStore'
import { useStudioStore } from '../stores/useStudioStore'
import { createManagedAssetUploader } from '../utils/assetUpload'
import { loadStudioAssetCatalog, upsertStudioProjectAsset } from '../utils/projectAssets'
import { sceneImageLocation, verifySceneImage } from '../utils/sceneImage'
import { projectFilePrefix, studioLibraryKey } from '../utils/studioLibrary'
import { inspectStudioImage } from '../utils/studioMediaInspectors'
import { cloudbaseAppInjectionKey } from './useCloudbase'
import { useProjectContent } from './useProjectContent'

function localAssetPath(path: string): string {
  return path.startsWith('adv/') ? path : `adv/assets/${path.replace(/^\//u, '')}`
}

/** Explicit local-first publishing path used by Studio asset cards. */
export function useManagedAssetStorage() {
  const cloudApp = inject(cloudbaseAppInjectionKey, null)
  const library = inject(studioLibraryKey, null)
  const authStore = useAuthStore()
  const studioStore = useStudioStore()
  const projectContent = useProjectContent()
  const publishing = ref(new Set<string>())
  let generation = 0
  function invalidate() {
    generation++
  }
  watch([() => authStore.userId, () => studioStore.currentProjectId, () => studioStore.currentProject?.cosPrefix], invalidate, { flush: 'sync' })
  onBeforeUnmount(invalidate)
  const uploader = cloudApp
    ? createManagedAssetUploader({
        callFunction: options => cloudApp.callFunction(options) as Promise<{ result?: unknown }>,
      })
    : undefined

  async function transfer(assetId: string, direction: 'upload' | 'download') {
    const project = studioStore.currentProject
    const fs = projectContent.getFs()
    if (!authStore.isLoggedIn || !library || !project || !fs || isPublishing(assetId))
      throw new Error('STUDIO_IMAGE_UNAVAILABLE')
    const epoch = generation
    function assertCurrent() {
      if (generation !== epoch || fs !== projectContent.getFs() || !authStore.isLoggedIn)
        throw new Error('ADV_STUDIO_CONTENT_SCOPE_CHANGED')
    }
    publishing.value.add(assetId)
    try {
      const { asset, path } = await sceneImageLocation(fs, assetId)
      assertCurrent()
      const key = projectFilePrefix(project) + path
      const file = direction === 'upload' ? await fs.readBlob(path) : await library.download(key)
      const { image, data } = await inspectStudioImage(file)
      assertCurrent()
      verifySceneImage(asset, image)
      const blob = new Blob([data], { type: image.mimeType })
      if (direction === 'upload') {
        await library.upload(key, blob, image.mimeType)
        assertCurrent()
      }
      return { blob, asset }
    }
    finally {
      publishing.value.delete(assetId)
    }
  }

  async function publish(assetId: string): Promise<AdvAssetEntry> {
    if (library)
      return (await transfer(assetId, 'upload')).asset
    if (!authStore.isLoggedIn)
      throw new Error('Login required')
    if (!uploader)
      throw new Error('Cloud publishing is not configured')
    const fs = projectContent.getFs()
    if (!fs)
      throw new Error('Publishing requires a local project')
    const catalog = await loadStudioAssetCatalog(fs)
    if (!catalog)
      throw new Error('Asset catalog was not found')
    const asset = catalog.get(assetId)
    if (!asset?.path) {
      catalog.dispose()
      throw new Error(`Local source is missing for ${assetId}`)
    }

    publishing.value = new Set(publishing.value).add(assetId)
    try {
      const blob = await fs.readBlob(localAssetPath(asset.path))
      const file = asset.mimeType && !blob.type
        ? blob.slice(0, blob.size, asset.mimeType)
        : blob
      const uploaded = await uploader.upload({
        projectId: studioStore.currentProjectId,
        assetId,
        fileName: asset.path.split('/').pop() || `${assetId.split('/').pop()}.bin`,
        file,
        kind: asset.kind,
        type: asset.type,
      })
      const merged: AdvAssetEntry = { ...asset, ...uploaded, path: asset.path }
      await upsertStudioProjectAsset(fs, merged, { catalogId: studioStore.currentProjectId })
      return merged
    }
    finally {
      catalog.dispose()
      const next = new Set(publishing.value)
      next.delete(assetId)
      publishing.value = next
    }
  }

  function isPublishing(assetId: string | undefined): boolean {
    return Boolean(assetId && publishing.value.has(assetId))
  }

  return {
    publish,
    publishing,
    isPublishing,
    privateFiles: Boolean(library),
    preview: async (id: string) => (await transfer(id, 'download')).blob,
  }
}
