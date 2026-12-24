import type { HumanBonesType } from '@advjs/plugin-babylon'
import type { Scene } from '@babylonjs/core'
import { Color3, MeshBuilder, Quaternion, StandardMaterial, TransformNode } from '@babylonjs/core'

/** A small articulated practice model. No CDN access, downloads or third-party model assets. */
export function createPracticeModel(scene: Scene) {
  const rootMesh = new TransformNode('Orbit', scene)
  const humanoidBone: Partial<Record<HumanBonesType, TransformNode>> = {}
  function joint(name: HumanBonesType, parent: TransformNode, x: number, y: number, tilt = 0) {
    const node = new TransformNode(name, scene)
    node.parent = parent
    node.position.set(x, y, 0)
    node.rotationQuaternion = Quaternion.FromEulerAngles(0, 0, tilt)
    humanoidBone[name] = node
    return node
  }

  function material(color: string) {
    const paint = new StandardMaterial(color, scene)
    paint.diffuseColor = Color3.FromHexString(color)
    paint.specularColor = new Color3(0.24, 0.24, 0.24)
    return paint
  }
  const shell = material('#F3F0E5')
  const inset = material('#1B273A')
  const blue = material('#267CAC')
  const light = material('#83FFF3')
  light.emissiveColor = light.diffuseColor
  const signal = material('#FA9D3C')
  scene.imageProcessingConfiguration.exposure = 1

  function oval(parent: TransformNode, paint: StandardMaterial, x: number, y: number, z: number, width: number, height = width, depth = width) {
    const mesh = MeshBuilder.CreateSphere(parent.name, { segments: 16, diameterX: width, diameterY: height, diameterZ: depth }, scene)
    mesh.parent = parent
    mesh.position.set(x, y, z)
    mesh.material = paint
    return mesh
  }

  const hips = joint('hips', rootMesh, 0, 0.69)
  const spine = joint('spine', hips, 0, 0.11)
  const chest = joint('chest', spine, 0, 0.12)
  const neck = joint('neck', chest, 0, 0.27)
  const head = joint('head', neck, 0, 0.05, -0.1)
  oval(hips, blue, 0, 0, 0, 0.37, 0.22, 0.28)
  oval(spine, inset, 0, 0.02, 0, 0.29, 0.28)
  oval(chest, shell, 0, 0.09, 0, 0.43, 0.39, 0.31)
  oval(chest, blue, 0, 0.11, -0.14, 0.14, 0.14, 0.06)
  oval(chest, light, 0, 0.11, -0.17, 0.07, 0.07, 0.015)
  oval(neck, inset, 0, 0, 0, 0.2)
  oval(head, shell, 0, 0.19, 0, 0.55, 0.45, 0.43)
  oval(head, inset, 0, 0.18, -0.124, 0.49, 0.32, 0.24)
  oval(head, signal, 0, 0.425, 0, 0.083)

  const eyes = (['left', 'right'] as const).map((side, index) => {
    const sign = index === 0 ? 1 : -1
    oval(head, blue, sign * 0.26, 0.185, 0, 0.089, 0.18, 0.18)
    const arm = joint(`${side}UpperArm`, chest, sign * 0.23, 0.16, sign * 0.42)
    const elbow = joint(`${side}LowerArm`, arm, 0, -0.235, index === 0 ? 2.04 : 0)
    const hand = joint(`${side}Hand`, elbow, 0, -0.23)
    oval(arm, blue, 0, 0, 0, 0.158)
    oval(arm, shell, 0, -0.115, 0, 0.124, 0.25)
    oval(elbow, inset, 0, 0, 0, 0.118)
    oval(elbow, shell, 0, -0.115, 0, 0.142, 0.23)
    oval(hand, blue, 0, -0.035, 0, 0.136, 0.17)
    oval(hand, inset, -sign * 0.068, -0.02, -0.02, 0.055, 0.09)
    const leg = joint(`${side}UpperLeg`, hips, sign * 0.102, -0.04, sign * 0.08)
    const knee = joint(`${side}LowerLeg`, leg, 0, -0.27)
    const foot = joint(`${side}Foot`, knee, 0, -0.285)
    oval(leg, shell, 0, -0.115, 0, 0.16, 0.31)
    oval(knee, inset, 0, 0, 0, 0.147)
    oval(knee, shell, 0, -0.155, 0, 0.177, 0.3)
    oval(foot, blue, 0, -0.01, -0.045, 0.19, 0.16, 0.295)
    return oval(head, light, sign * 0.087, 0.19, -0.231, 0.044, 0.098, 0.028)
  })

  return {
    rootMesh,
    humanoidBone,
    getMorphingList: () => ['Blink'],
    morphing(_name: string, weight: number) {
      for (const eye of eyes)
        eye.scaling.y = 1 - 0.91 * weight
    },
  }
}
