import type { Scene, TransformNode } from '@babylonjs/core'
import type { GridMaterial } from '@babylonjs/materials'
import { createArcRotateCamera, createGridGround } from '@advjs/plugin-babylon'
import { Color3, Color4, HemisphericLight, Vector3 } from '@babylonjs/core'

export function setupViewport(scene: Scene, model: TransformNode) {
  const camera = createArcRotateCamera(scene)
  const { min, max } = model.getHierarchyBoundingVectors(true)
  const height = max.y - min.y
  if (Number.isFinite(height) && height > 0) {
    camera.setTarget(Vector3.Center(min, max))
    camera.radius = height * 0.57 / Math.tan(camera.fov / 2)
  }

  scene.autoClear = true
  scene.clearColor = new Color4(0.23, 0.25, 0.28, 1)
  const light = new HemisphericLight('studio', new Vector3(0, 1, -1), scene)
  light.intensity = 0.85
  const grid = createGridGround(scene).material as GridMaterial
  grid.mainColor = new Color3(0.21, 0.23, 0.26)
  grid.lineColor = new Color3(0.38, 0.41, 0.46)
  grid.opacity = 0.7
  return camera
}
