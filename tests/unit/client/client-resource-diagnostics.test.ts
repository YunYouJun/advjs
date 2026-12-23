// @vitest-environment node

import type { AdvGameConfig, AdvTachie } from '@advjs/types'
import { describe, expect, it } from 'vitest'
import {
  validateSpritesheetDeclarations,
  validateSpritesheetImages,
} from '../../../packages/client/runtime/resource-diagnostics'
import { toPlayerCharacter } from '../../../packages/core/src/project/runtime-config'

function config(sprite: NonNullable<AdvTachie['sprite']>): AdvGameConfig {
  return {
    title: 'fixture',
    description: '',
    favicon: '',
    bgm: { autoplay: false },
    assets: { manifest: { bundles: [] } },
    chapters: [],
    scenes: [],
    characters: [{
      id: 'hamster',
      name: 'Hamster',
      tachies: { running: { src: 'running.webp', sprite } },
    }],
  }
}

describe('client presentation resource diagnostics', () => {
  it('preserves speaking triggers in player config and requires a closed and an open frame', () => {
    const sprite = { frameWidth: 32, frameHeight: 32, frames: 2, fps: 6, playOn: 'speaking' } as const
    const game = config(sprite)
    expect(validateSpritesheetDeclarations(game)).toEqual([])
    expect(toPlayerCharacter(game.characters![0]!).tachies?.running?.sprite?.playOn).toBe('speaking')
    expect(validateSpritesheetDeclarations(config({ ...sprite, frames: 1 }))).toHaveLength(1)
  })

  it('rejects invalid declarations', () => {
    const diagnostics = validateSpritesheetDeclarations(config({
      frameWidth: 0,
      frameHeight: 512,
      frames: 6,
      fps: 10,
    }))
    expect(diagnostics[0]?.code).toBe('ADV_RUNTIME_INVALID_SPRITESHEET')
  })

  it('checks actual sheet dimensions', async () => {
    const diagnostics = await validateSpritesheetImages(config({
      frameWidth: 512,
      frameHeight: 512,
      frames: 6,
      fps: 10,
    }), async () => ({ width: 2560, height: 512 }))
    expect(diagnostics[0]?.code).toBe('ADV_RUNTIME_SPRITESHEET_DIMENSION_MISMATCH')
  })
})
