import type { AdvAst } from '@advjs/types'
import type Mdast from 'mdast'
import { readDialogue, readInline } from '../inline'
import { parseNarration, parseScene, parseStableAnchor } from './parse'

export * from './code'
export * from './parse'

/**
 * 解析纯文本，实现扩展语法
 */
export function parseText(node: Mdast.Text) {
  return readDialogue(readInline([node])) ?? parsePlainText(node.value)
}

export function parsePlainText(value: string): AdvAst.SceneInfo | AdvAst.Narration | AdvAst.Text {
  if (value.startsWith('【')) {
    const anchor = parseStableAnchor(value)
    const scene = parseScene(anchor.value)
    if (scene) {
      if (anchor.id)
        scene.id = anchor.id
      return scene
    }
  }
  return parseNarration(value) ?? { type: 'text', value }
}
