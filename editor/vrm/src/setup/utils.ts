import type { Scene } from '@babylonjs/core'
import { GizmoManager, UtilityLayerRenderer } from '@babylonjs/core'

export function createGizmoManager(scene: Scene) {
  const gizmos = new GizmoManager(scene, undefined, new UtilityLayerRenderer(scene))
  gizmos.rotationGizmoEnabled = true
  gizmos.usePointerToAttachGizmos = false
  scene.onDisposeObservable.addOnce(() => gizmos.dispose())
  return gizmos
}
