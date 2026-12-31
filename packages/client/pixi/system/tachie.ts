import type { AdvCharacter } from '@advjs/types'
import type { ChapterMedia } from '../../runtime/chapter-media'
import type { PixiGame } from '../game'
import { Container, Sprite, Texture } from 'pixi.js'

interface Actor {
  layer?: ReturnType<ChapterMedia['textureLayer']>
  sprite?: Sprite
  source?: string
}

export class TachieSystem {
  container = new Container({ label: 'TachiesContainer' })
  characterMap = new Map<string, AdvCharacter>()
  private readonly actors = new Map<string, Actor>()

  constructor(public pixiGame: PixiGame) {
    pixiGame.app.stage.addChild(this.container)
  }

  init() {
    for (const character of this.pixiGame.$adv.gameConfig.value.characters)
      this.characterMap.set(character.id, character)
  }

  async showCharacter(id: string) {
    const character = this.characterMap.get(id)
    const src = character?.tachies?.default?.src
    if (!src) {
      console.error(`Character ${id} tachie not found!`)
      return
    }
    let actor = this.actors.get(id)
    if (!actor) {
      const layer = this.pixiGame.$adv.chapterMedia?.textureLayer(image => Texture.from(image, true))
      actor = { layer }
      this.actors.set(id, actor)
    }
    // Re-declare demand on A → B → A so a late B cannot replace the visible actor.
    if (!actor.layer && actor.source === src)
      return
    const texture = actor.layer ? await actor.layer.show(src, actor.source) : Texture.from(src)
    if (!texture || this.actors.get(id) !== actor)
      return

    const sprite = actor.sprite ?? new Sprite()
    sprite.label = id
    sprite.texture = texture
    const { screen } = this.pixiGame.app
    sprite.scale.set((screen.width * 2 / 5) / texture.width)
    sprite.x = (screen.width - sprite.width) / 2
    sprite.y = screen.height - sprite.height * 4 / 5
    if (!actor.sprite)
      this.container.addChild(sprite)
    actor.sprite = sprite
    actor.source = src
    actor.layer?.settled(src)
  }

  hideCharacter(id: string) {
    const actor = this.actors.get(id)
    this.actors.delete(id)
    actor?.sprite?.destroy()
    actor?.layer?.clear()
  }

  dispose() {
    for (const id of this.actors.keys())
      this.hideCharacter(id)
    this.characterMap.clear()
  }
}
