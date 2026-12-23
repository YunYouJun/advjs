import { defineAdvSetup } from '@advjs/client'
import { advDataRef } from '@advjs/client/compiler'

// Keep the compiled chapters, progression and audio metadata. Resolve artwork
// and local preview URLs from the same catalog as the title screen.
export default defineAdvSetup(({ $adv }) => {
  const media = $adv.config.value.gameConfig
  if (!media)
    return

  const game = { ...$adv.gameConfig.value }
  if (media.characters)
    game.characters = media.characters
  if (media.scenes)
    game.scenes = media.scenes
  if (media.gallery)
    game.gallery = media.gallery
  if (media.cover)
    game.cover = media.cover

  if (game.audio && media.audio) {
    const assets = { ...game.audio.assets }
    for (const [id, track] of Object.entries(media.audio.assets)) {
      const asset = assets[id]
      if (asset?.sha256 && asset.sha256 === track.sha256)
        assets[id] = { ...asset, src: track.src }
    }
    game.audio = { ...game.audio, assets }
  }

  advDataRef.value = { ...advDataRef.value, gameConfig: game }
})
