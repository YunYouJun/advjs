import type { AdvContext } from '../../../packages/client/types'
import { createBrowserAudioBackend } from '../../../packages/client/audio/browser'
import { PixiGame } from '../../../packages/client/pixi/game'
import { createChapterMedia } from '../../../packages/client/runtime/chapter-media'

/** Only bundled into a memory-backed test document. No WebGL or audio code enters the demo. */
export function probe(voiceUrl: string) {
  const backend = createBrowserAudioBackend()
  const asset = { assetId: 'line', url: voiceUrl, duration: 2 }
  const media = createChapterMedia(16 * 1024 ** 2)
  const actor = media.imageLayer()
  let unlocked: Promise<boolean>
  document.querySelector('button')!.addEventListener('click', () => {
    unlocked = backend.unlock()
  })
  return {
    async blocked() {
      if (!await unlocked)
        throw new Error('Web Audio did not unlock')
      const small = createChapterMedia(1)
      try {
        small.predict({ asset, backend })
        await small.background('/media/bay.webp')
        return small.stats()
      }
      finally {
        small.dispose()
      }
    },
    async show() {
      media.predict({ asset, backend })
      await Promise.all([actor.show('/media/actor.webp'), media.background('/media/bay.webp')])
    },
    async useVoice() {
      const playback = await backend.createPlayback(asset, { bus: 'voice', gain: 0, loop: false, signal: new AbortController().signal })
      playback.stop()
    },
    stats: media.stats,
    dispose() {
      backend.dispose()
      media.dispose()
      return media.stats()
    },
  }
}

export async function replaceImages() {
  const media = createChapterMedia(1)
  try {
    for (let i = 0; i < 8; i++)
      await media.background(`/media/room-${i}.webp`)
  }
  finally {
    media.dispose()
  }
  return media.stats()
}

export async function render() {
  const canvas = document.querySelector('canvas')!
  const media = createChapterMedia(1)
  const game = new PixiGame({
    chapterMedia: media,
    config: { value: { preload: { type: 'chapter' } } },
    gameConfig: {
      value: {
        scenes: ['bay', 'library', 'future'].map(id => ({ id, type: 'image', src: `/media/${id}.webp` })),
        characters: [{ id: 'lin', name: 'Lin', tachies: { default: { src: '/media/actor.webp' } } }],
      },
    },
  } as unknown as AdvContext)
  try {
    game.setAssetsManifest()
    await game.init(canvas)
    const initial = media.stats()
    await game.SceneSystem.load('bay')
    const previous = game.SceneSystem.bgSprite.texture
    await game.TachieSystem.showCharacter('lin')
    await game.TachieSystem.showCharacter('lin')
    game.app.render()
    const { pixels } = game.app.renderer.extract.pixels(game.app.stage)
    const rendered = pixels.some((value, index) => index % 4 === 3 && value > 0)
    const actors = game.TachieSystem.container.children.length
    const first = media.stats()
    const portrait = game.TachieSystem.container.children[0] as import('pixi.js').Sprite
    const portraitTexture = portrait.texture
    game.TachieSystem.hideCharacter('lin')
    await game.SceneSystem.load('library')
    game.app.render()
    const last = game.SceneSystem.bgSprite.texture
    const ready = media.stats()
    const released = previous.destroyed && portraitTexture.destroyed
    const screen = [game.SceneSystem.bgSprite.width, game.SceneSystem.bgSprite.height]
    game.destroy()
    return { initial, actors, rendered, screen, first, ready, released, disposed: last.destroyed, final: media.stats() }
  }
  finally {
    game.destroy()
    media.dispose()
  }
}
