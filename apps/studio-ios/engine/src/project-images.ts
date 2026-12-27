import type { AdvAssetManifest } from '@advjs/types'
import type { Input } from './input'
import { normalizeAdvAssetManifest, readAdvAssetManifestSource, resolveProjectAssetPath } from '@advjs/assets'
import { AUTHORING_GAME_SETTINGS_PATH, isSafeProjectPackagePath, projectImagePath, readProjectCover, writeProjectCover } from '@advjs/core/project'
import { optionalString, requireFileMap, requireString } from './input'
import { EngineFailure } from './protocol'

/** Resolve only project files, even when the publishing profile is the default. */
export function localSceneImages(manifest: AdvAssetManifest | undefined) {
  const paths = new Map<string, string>()
  if (!manifest)
    return paths
  const { profiles, defaultProfile } = manifest
  const profile = profiles.local?.provider === 'project' ? profiles.local : profiles[defaultProfile]
  if (profile?.provider !== 'project')
    return paths
  for (const asset of manifest.assets) {
    if (asset.type !== 'image' || asset.state === 'rejected')
      continue
    const path = resolveProjectAssetPath(profile, asset)
    if (path && isSafeProjectPackagePath(path))
      paths.set(asset.id, path)
  }
  return paths
}

export const projectImageOperations: Record<string, (input: Input) => unknown> = {
  'project.sceneImage': (input) => {
    const id = requireString(input, 'id')
    const source = readAdvAssetManifestSource(requireFileMap(input))
    const manifest = source ? normalizeAdvAssetManifest(source.manifest, { allowEmpty: true }) : undefined
    return { path: localSceneImages(manifest).get(id) }
  },
  'project.imagePath': (input) => {
    const kind = requireString(input, 'kind')
    if (kind !== 'character' && kind !== 'scene' && kind !== 'cover')
      throw new EngineFailure('ENGINE_INVALID_INPUT', 'Invalid image kind', 'kind')
    return projectImagePath(kind, requireString(input, 'id'), requireString(input, 'name'), requireString(input, 'digest'), requireString(input, 'extension'))
  },
  'project.readCover': input => ({ path: readProjectCover(optionalString(input, 'source')) }),
  'project.setCover': input => ({
    path: AUTHORING_GAME_SETTINGS_PATH,
    text: writeProjectCover(optionalString(input, 'source'), optionalString(input, 'path')),
  }),
}
