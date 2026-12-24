import { GLTFLoader } from '@babylonjs/loaders/glTF/2.0/glTFLoader'
import { VRM, VRMManager } from 'babylon-vrm-loader'

// babylon-vrm-loader 2.0 clears its GLTFLoader before the scene is disposed.
// Keep its material/mesh handlers, but tie the manager's lifetime to the scene.
// This registration is local to the standalone VRM editor's bundle.
GLTFLoader.UnregisterExtension('VRM')
GLTFLoader.RegisterExtension('VRM', (loader) => {
  const extension = new VRM(loader)
  const scene = loader.babylonScene
  const firstMesh = scene.meshes.length - 1 // Includes the glTF root.
  const firstNode = scene.transformNodes.length
  const firstMaterial = scene.materials.length
  extension.onReady = () => {
    const vrm = loader.gltf.extensions?.VRM
    if (!vrm)
      return

    const manager = new VRMManager(vrm, scene, firstMesh, firstNode, firstMaterial)
    scene.metadata ??= {}
    scene.metadata.vrmManagers ??= []
    scene.metadata.vrmManagers.push(manager)
    scene.onDisposeObservable.addOnce(() => manager.dispose())
  }
  return extension
})
