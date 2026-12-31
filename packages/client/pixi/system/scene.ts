import type { ChapterMedia } from '../../runtime/chapter-media'
import type { PixiGame } from '../game'
import { Assets, Container, Sprite, Texture } from 'pixi.js'
import { resolveSceneBackground } from '../../utils/scene'

export class SceneSystem {
  static instance: SceneSystem | null = null

  container = new Container({ label: 'BackgroundContainer' })
  bgSprite = new Sprite()
  private readonly layer?: ReturnType<ChapterMedia['textureLayer']>
  private source?: string
  private generation = 0
  private disposed = false

  constructor(public game: PixiGame) {
    game.app.stage.addChild(this.container)
    this.bgSprite.label = 'bg'
    this.container.addChild(this.bgSprite)
    this.layer = game.$adv.chapterMedia?.textureLayer(image => Texture.from(image, true))
    SceneSystem.instance = this
  }

  async load(alias: string) {
    if (this.disposed)
      return
    const generation = ++this.generation
    let texture: Texture
    if (this.layer) {
      // Pixi's global resolver can still hold an alias from a previous project.
      const scene = resolveSceneBackground(alias, this.game.$adv.gameConfig.value.scenes)
      const src = scene === alias ? Assets.resolver.resolve(alias).src : scene
      const decoded = await this.layer.show(src, this.source)
      if (!decoded || generation !== this.generation)
        return
      texture = decoded
      this.source = src
    }
    else {
      if (!Assets.cache.has(alias))
        await Assets.load(alias)
      if (generation !== this.generation)
        return
      texture = Texture.from(alias)
    }
    const { screen } = this.game.app
    this.bgSprite.texture = texture
    this.bgSprite.width = screen.width
    this.bgSprite.height = screen.height
    if (this.source)
      this.layer?.settled(this.source)
  }

  dispose() {
    if (this.disposed)
      return
    this.disposed = true
    this.generation++
    if (SceneSystem.instance === this)
      SceneSystem.instance = null
    this.bgSprite.texture = Texture.EMPTY
    this.layer?.clear()
  }
}
