import type { AdvAst } from '@advjs/types'
import type * as Mdast from 'mdast'
import type { InlineContext } from './inline'

import { inlineLines, inlineText, readDialogue, readInline, takeLineId } from './inline'
import { AdvLineIdSyntaxError } from './line-id'
import { parsePlainText, parseStableAnchor, parseText } from './syntax'
import { advNodeMap, parseAdvCode, scriptSuffix } from './syntax/code'

export class AdvScriptSyntaxError extends Error {
  readonly line: number
  readonly column: number

  constructor(cause: unknown, node: Mdast.Code) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
    this.name = 'AdvScriptSyntaxError'
    const mark = (cause as { mark?: { line: number, column: number } } | null)?.mark
    this.line = (node.position?.start.line ?? 1) + (mark ? mark.line + 1 : 0)
    this.column = mark ? mark.column + 1 : node.position?.start.column ?? 1
  }
}

/**
 * 序列化类
 */
export class Serialize {
  private readonly context: InlineContext

  constructor(glossary?: ReadonlyMap<string, AdvAst.GlossaryDefinition>, source?: string) {
    this.context = { glossary, source }
  }

  /**
   * 解析
   */
  parse(child: Mdast.Content): AdvAst.Item | undefined {
    let node: AdvAst.Item | undefined
    try {
      switch (child.type) {
        case 'blockquote':
          node = this.blockquote(child)
          break
        case 'paragraph':
          node = this.paragraph(child)
          break
        case 'text':
          node = this.text(child)
          break
        case 'code':
          node = this.code(child)
          break
        case 'list':
          node = this.list(child)
          break
        case 'heading':
          node = this.heading(child)
          break
        default:
          break
      }
    }
    catch (error) {
      if (error instanceof AdvLineIdSyntaxError) {
        error.line = child.position?.start.line ?? 1
        error.column = child.position?.start.column ?? 1
      }
      throw error
    }
    if (node) {
      node.position = child.position
      return node
    }
  }

  /**
   * 处理标题
   */
  heading(node: Mdast.Heading): AdvAst.Heading {
    const anchor = parseStableAnchor(inlineText(readInline(node.children)))
    const info: AdvAst.Heading = {
      type: 'heading',
      depth: node.depth,
      value: anchor.value,
      id: anchor.id,
    }
    return info
  }

  /**
   * 处理引用块
   */
  blockquote(node: Mdast.Blockquote): AdvAst.Narration {
    const parts: AdvAst.PhrasingContent[] = []
    let lastLine: number | undefined
    for (const child of node.children) {
      if (child.type !== 'paragraph') {
        lastLine = undefined
        continue
      }
      if (parts.length) {
        // Empty quote lines separate paragraphs but have no mdast node.
        const count = lastLine && child.position ? Math.max(1, child.position.start.line - lastLine) : 1
        for (let i = 0; i < count; i++)
          parts.push({ type: 'break', value: '\n' })
      }
      readInline(child.children, this.context, parts)
      lastLine = child.position?.end.line
    }
    const lineId = takeLineId(parts)
    return {
      type: 'narration',
      children: inlineLines(parts),
      ...(lineId ? { lineId } : {}),
    }
  }

  /**
   * 处理代码块
   * @param node
   */
  code(node: Mdast.Code) {
    const info: AdvAst.Code = {
      type: 'code',
      lang: node.lang || '',
      meta: node.meta || '',
      value: null,
    }

    if (!node.lang)
      return

    const lang = node.lang.toLowerCase()

    // advnode suffix
    for (const item of advNodeMap) {
      if (scriptSuffix.includes(lang)) {
        info.value = node.value
        return info
      }
      if (item.suffix.includes(lang)) {
        info.lang = 'advnode'
        try {
          info.value = item.parse(node.value)
        }
        catch (error) {
          throw new AdvScriptSyntaxError(error, node)
        }
        return info
      }
    }

    const advSuffix = ['adv', 'advscript']
    if (advSuffix.includes(lang)) {
      // handle script
      parseAdvCode()
    }

    return info
  }

  /**
   * 处理段落
   */
  paragraph(node: Mdast.Paragraph): AdvAst.Item {
    const parts = readInline(node.children, this.context)
    const dialogue = readDialogue(parts)
    if (dialogue)
      return dialogue
    if (parts.some(part => part.type === 'glossaryReference'))
      return { type: 'paragraph', children: parts }
    return parsePlainText(inlineText(parts))
  }

  /**
   * 处理文本
   * 更多的扩展语法在此实现（从普通的段落文本中进行解析）
   */
  text(node: Mdast.Text) {
    return parseText(node)
  }

  /**
   * handle list for choice
   * - [x] xxx
   */
  list(node: Mdast.List): AdvAst.Choices | undefined {
    const advNode: AdvAst.Choices = {
      type: 'choices',
      choices: [],
    }

    for (const item of node.children) {
      if (item.type !== 'listItem')
        return
      if (item.children.length) {
        const choice: AdvAst.Choice = {
          type: 'choice',
          text: '',
          position: item.position,
        }
        if (item.children[0].type === 'paragraph') {
          const paragraph = item.children[0]
          const first = paragraph.children[0]
          choice.text = inlineText(readInline(paragraph.children))
          if (paragraph.children.length === 1 && first?.type === 'link')
            choice.target = first.url
        }
        if (item.children[1]?.type === 'code') {
          const action = this.code(item.children[1])
          if (action)
            choice.do = action
        }

        advNode.choices.push(choice)
      }
    }

    return advNode
  }
}
