import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'
import { describe, expect, it } from 'vitest'
import { rotateOnTrackball, trackballPoint } from '../../../editor/vrm/src/setup/trackball'

describe('local VRM bone trackball', () => {
  const center = trackballPoint(0, 0)
  const start = Quaternion.FromEulerAngles(0.3, -0.42, 0.12)

  it('projects onto the near hemisphere and clamps drags beyond the rim', () => {
    expect(center.asArray()).toEqual([0, 0, -1])
    expect(trackballPoint(3, 4).x).toBeCloseTo(0.6)
    expect(trackballPoint(3, 4).y).toBeCloseTo(0.8)
    expect(trackballPoint(3, 4).z).toBeCloseTo(0)
    expect(trackballPoint(-0.3, 0.6).length()).toBeCloseTo(1)
  })

  it('allows returning to the original pose without accumulating drift', () => {
    const before = start.clone()
    rotateOnTrackball(start, center, trackballPoint(0.4, 0.2), Matrix.Identity())
    const unchanged = rotateOnTrackball(start, center, center, Matrix.Identity())
    expect(Quaternion.Dot(unchanged, before)).toBeCloseTo(1)
    expect(start.equals(before)).toBe(true)
  })

  it('stays finite for a 180° drag', () => {
    const from = trackballPoint(-1, 0)
    const to = trackballPoint(1, 0)
    const rotation = rotateOnTrackball(Quaternion.Identity(), from, to, Matrix.Identity())
    expect(rotation.length()).toBeCloseTo(1)
    expect(from.rotateByQuaternionToRef(rotation, new Vector3()).equalsWithEpsilon(to)).toBe(true)
  })

  it.each([1, -1])('maps a view-space drag through a rotated parent with X scale %i', (sign) => {
    const parent = Matrix.Scaling(sign, 1, 1).multiply(Matrix.RotationYawPitchRoll(-1.3, 0.52, -0.45))
    const view = Matrix.LookAtLH(new Vector3(2, 0.5, -1), Vector3.Zero(), Vector3.Up())
    const parentToView = parent.multiply(view)
    const toParent = Matrix.Invert(parentToView)
    const from = trackballPoint(0.1, 0.35)
    const to = trackballPoint(-0.67, 0.2)
    const result = rotateOnTrackball(start, from, to, toParent)
    // A bone-local direction under the pointer at drag start must follow it to the end.
    const local = Vector3.TransformNormal(from, toParent).rotateByQuaternionToRef(start.conjugate(), new Vector3())
    const moved = local.rotateByQuaternionToRef(result, new Vector3())
    expect(Vector3.TransformNormal(moved, parentToView).equalsWithEpsilon(to, 1e-5)).toBe(true)
    expect(result.length()).toBeCloseTo(1)
  })
})
