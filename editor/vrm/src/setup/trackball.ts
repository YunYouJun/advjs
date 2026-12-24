import type { Matrix } from '@babylonjs/core/Maths/math.vector'
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'

/** Normalized pad coordinates, with +Y up. In a left-handed view the near hemisphere faces -Z. */
export function trackballPoint(x: number, y: number) {
  const z = -Math.sqrt(Math.max(0, 1 - x * x - y * y))
  return new Vector3(x, y, z).normalize()
}

/** Transform both directions before taking the cross product, including for mirrored parents. */
export function rotateOnTrackball(start: Quaternion, from: Vector3, to: Vector3, viewToParent: Matrix) {
  const localFrom = Vector3.TransformNormal(from, viewToParent).normalize()
  const localTo = Vector3.TransformNormal(to, viewToParent).normalize()
  const delta = Quaternion.FromUnitVectorsToRef(localFrom, localTo, new Quaternion())
  return delta.multiply(start).normalize()
}
