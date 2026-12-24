import { createVRM, createVRMScene, getVrmManager } from '@advjs/plugin-babylon'
import { Engine, SceneLoader } from '@babylonjs/core'
import { createPracticeModel } from './practice'
import { setupViewport } from './scene'
import { createGizmoManager } from './utils'
import '@babylonjs/loaders'
import './vrm-loader'

/** Stage a replacement in its own scene. A failed import must leave the current pose editable. */
async function loadStage(engine: Engine, file?: File) {
  const scene = createVRMScene(engine)
  try {
    if (file)
      await createVRM(scene, 'file:', file)
    const manager = file ? getVrmManager(scene) : createPracticeModel(scene)
    if (!manager || scene.isDisposed)
      throw new Error('No VRM model loaded')

    const camera = setupViewport(scene, manager.rootMesh)
    return { scene, camera, manager }
  }
  catch (error) {
    scene.dispose()
    throw error
  }
}

export type VrmStage = Awaited<ReturnType<typeof loadStage>> & {
  gizmos: ReturnType<typeof createGizmoManager>
}

export function setup(canvas: HTMLCanvasElement) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true })
  // The toolbar owns progress. A rejected scene never becomes ready to hide Babylon's overlay.
  const showLoadingScreen = SceneLoader.ShowLoadingScreen
  SceneLoader.ShowLoadingScreen = false
  let disposed = false
  let stage: VrmStage | undefined
  const resize = new ResizeObserver(() => engine.resize())
  if (canvas.parentElement)
    resize.observe(canvas.parentElement)
  engine.runRenderLoop(() => stage?.scene.render())

  return {
    async open(file?: File) {
      const next = await loadStage(engine, file)
      if (disposed) {
        next.scene.dispose()
        throw new Error('VRM editor was closed during import')
      }
      // Babylon 5 shares the pointer drag plane across scenes. Disposing the old
      // layer after creating new handles would invalidate their picking plane.
      stage?.scene.dispose()
      stage = { ...next, gizmos: createGizmoManager(next.scene) }
      return stage
    },
    dispose() {
      disposed = true
      SceneLoader.ShowLoadingScreen = showLoadingScreen
      resize.disconnect()
      engine.stopRenderLoop()
      engine.dispose()
    },
  }
}
