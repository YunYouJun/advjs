import type { AdvContext } from '../types'
import { consola } from 'consola'

const initialized = new WeakSet<HTMLCanvasElement>()

export async function initPixi($adv: AdvContext, isCurrent = () => true) {
  if ($adv.config.value.features?.pixi === false)
    return
  const canvas = $adv.acquirePixiCanvas
    ? await $adv.acquirePixiCanvas()
    : document.querySelector('canvas#advjs-pixi-canvas:not([data-adv-managed])')
  if (!(canvas instanceof HTMLCanvasElement) || !canvas.isConnected || !isCurrent())
    return

  const { PixiGame } = await import('./game')
  if (!canvas.isConnected || !isCurrent())
    return
  if (initialized.has(canvas))
    throw new Error('A new canvas is required when reinitializing a Pixi renderer.')
  initialized.add(canvas)
  const game = new PixiGame($adv)
  game.setAssetsManifest($adv.gameConfig.value.assets?.manifest)
  try {
    await game.init(canvas)
    if (!canvas.isConnected || !isCurrent()) {
      game.destroy()
      return
    }
    consola.success('Init pixi')
    return game
  }
  catch (error) {
    game.destroy()
    throw error
  }
}
