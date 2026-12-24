import { describe, expect, it } from 'vitest'
import { compileMarkdownProgram } from '../../../packages/core/src/compiler'
import {
  applyRuntimeStageOperation,
  createAdvRuntime,
  createRuntimeSnapshot,
  validateRuntimeSnapshot,
} from '../../../packages/core/src/runtime'

describe('declarative stage fx and camera directives', () => {
  it('validates fx presets, ranges, and camera fields in markdown compilation', async () => {
    const valid = await compileMarkdownProgram({
      id: 'stage-fx-valid',
      chapters: [{
        id: 'ch1',
        content: [
          '【教室，午后，内景】',
          '',
          '```yaml',
          'type: fx',
          'preset: sepia',
          'intensity: 0.8',
          'vignette: 0.35',
          'duration: 600',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: set',
          'zoom: 1.25',
          'panX: -10',
          'panY: 5',
          'duration: 800',
          'easing: ease-out',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: shake',
          'intensity: hard',
          'duration: 300',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: flash',
          'color: red',
          'duration: 240',
          '```',
          '',
          '（演出完成。）',
        ].join('\n'),
      }],
    })
    expect(valid.diagnostics).toEqual([])

    const invalid = await compileMarkdownProgram({
      id: 'stage-fx-invalid',
      chapters: [{
        id: 'ch1',
        content: [
          '```yaml',
          'type: fx',
          'preset: neon-party',
          '```',
          '',
          '```yaml',
          'type: fx',
          'preset: blur',
          'intensity: 1.5',
          'vignette: -0.2',
          'duration: 99999',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: orbit',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: set',
          'zoom: 5',
          'panX: 80',
          'panY: -60',
          'duration: -10',
          'intensity: extreme',
          'color: green',
          '```',
          '',
          '（错误测试。）',
        ].join('\n'),
      }],
    })
    const codes = invalid.diagnostics.map(item => item.code)
    expect(codes).toContain('ADV_RUNTIME_UNKNOWN_STAGE_FX')
    expect(codes).toContain('ADV_RUNTIME_INVALID_STAGE_FX')
    expect(codes).toContain('ADV_RUNTIME_INVALID_CAMERA')
    expect(codes.filter(code => code === 'ADV_RUNTIME_INVALID_STAGE_FX').length).toBeGreaterThanOrEqual(3)
    expect(codes.filter(code => code === 'ADV_RUNTIME_INVALID_CAMERA').length).toBeGreaterThanOrEqual(6)
  })

  it('preserves legacy 3D camera operations without diagnostics or 2D stage mutation', async () => {
    const compiled = await compileMarkdownProgram({
      id: 'legacy-3d-camera',
      chapters: [{
        id: 'ch1',
        content: [
          '```yaml',
          'type: camera',
          'target:',
          '  x: 0',
          '  y: 1',
          '  z: 2',
          'alpha: 1.5',
          'beta: 1.2',
          'radius: 5',
          '```',
          '',
          '（3D 镜头。）',
        ].join('\n'),
      }],
    })
    expect(compiled.diagnostics).toEqual([])
    const stage = { background: '', audio: { bgm: null, ambience: {} }, cg: '', tachies: {} }
    applyRuntimeStageOperation(stage, {
      type: 'camera',
      target: { x: 0, y: 1, z: 2 },
      alpha: 1.5,
      beta: 1.2,
      radius: 5,
    })
    expect((stage as Record<string, unknown>).camera).toBeUndefined()
  })

  it('persists durable fx/camera state, omits one-shot shake/flash, and validates v4 snapshots', async () => {
    const compiled = await compileMarkdownProgram({
      id: 'stage-fx-session',
      chapters: [{
        id: 'ch1',
        content: [
          '```yaml',
          'type: fx',
          'preset: noir',
          'intensity: 0.9',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: set',
          'zoom: 1.2',
          'panX: 8',
          '```',
          '',
          '（第一句。）',
          '',
          '```yaml',
          'type: camera',
          'action: shake',
          'intensity: medium',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: flash',
          'color: white',
          '```',
          '',
          '（第二句。）',
          '',
          '```yaml',
          'type: fx',
          'action: clear',
          '```',
          '',
          '```yaml',
          'type: camera',
          'action: reset',
          '```',
          '',
          '（第三句。）',
        ].join('\n'),
      }],
    })
    expect(compiled.diagnostics).toEqual([])
    expect(compiled.program).toBeDefined()

    const runtime = createAdvRuntime({ program: compiled.program! })
    const start = await runtime.start()
    expect(start.state.stage.fx).toEqual({ preset: 'noir', intensity: 0.9 })
    expect(start.state.stage.camera).toEqual({ zoom: 1.2, panX: 8 })
    expect(start.effects.map(e => e.type)).toContain('stage.fx')
    expect(start.effects.map(e => e.type)).toContain('stage.camera')

    const snapshot = createRuntimeSnapshot(compiled.program!, start.state, [], 1_000)
    expect(() => validateRuntimeSnapshot(snapshot, compiled.program!)).not.toThrow()

    const second = await runtime.next()
    expect(second.state.stage.camera).toEqual({ zoom: 1.2, panX: 8 })
    expect(second.effects.filter(e => e.type === 'stage.camera')).toHaveLength(2)

    const third = await runtime.next()
    expect(third.state.stage.fx).toBeUndefined()
    expect(third.state.stage.camera).toBeUndefined()

    const back = runtime.back()
    expect(back.state.stage.fx).toEqual({ preset: 'noir', intensity: 0.9 })
    expect(back.state.stage.camera).toEqual({ zoom: 1.2, panX: 8 })

    const invalidSnapshot = structuredClone(snapshot)
    invalidSnapshot.state.stage.camera = { zoom: 9 }
    expect(() => validateRuntimeSnapshot(invalidSnapshot, compiled.program!)).toThrow('ADV_RUNTIME_INVALID_SNAPSHOT')

    const invalidFxSnapshot = structuredClone(snapshot)
    invalidFxSnapshot.state.stage.fx = { preset: 'bad' as never }
    expect(() => validateRuntimeSnapshot(invalidFxSnapshot, compiled.program!)).toThrow('ADV_RUNTIME_INVALID_SNAPSHOT')
  })

  it('keeps legacy v4 snapshots without fx/camera valid', async () => {
    const compiled = await compileMarkdownProgram({
      id: 'legacy-snapshot',
      chapters: [{
        id: 'ch1',
        content: '（旧存档测试。）',
      }],
    })
    const runtime = createAdvRuntime({ program: compiled.program! })
    const start = await runtime.start()
    const snapshot = createRuntimeSnapshot(compiled.program!, start.state, [], 1_000)
    delete snapshot.state.stage.fx
    delete snapshot.state.stage.camera
    expect(() => validateRuntimeSnapshot(snapshot, compiled.program!)).not.toThrow()
  })
})
