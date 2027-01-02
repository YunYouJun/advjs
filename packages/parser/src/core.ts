import type { AdvAst } from '@advjs/types'
import type * as MdAst from 'mdast'
import type { MarkdownParser } from './markdown'

import { loadFrontmatterObject } from './content/frontmatter'
import { prepareGlossary } from './glossary'
import { Serialize } from './Serialize'
import { isScript } from './syntax'

// import { AdvItem } from '@advjs/types'

const serialize = new Serialize()

export interface ParseAstOptions {
  /** Enable syntax: 2 inline formatting, ruby, tones and cues. Chapter frontmatter overrides this. */
  syntaxVersion?: 1 | 2
}

function normalizeChapterReading(
  raw: unknown,
): { ok: true, value: AdvAst.RuntimeChapterReadingConfig } | { ok: false, message: string } {
  if (raw === 'adv')
    return { ok: true, value: { mode: 'adv' } }
  if (raw === 'nvl')
    return { ok: true, value: { mode: 'nvl' } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, message: 'Chapter reading config must be "adv", "nvl", or an object.' }
  const data = raw as Record<string, unknown>
  if (data.mode !== 'adv' && data.mode !== 'nvl')
    return { ok: false, message: `Invalid chapter reading mode: ${String(data.mode)}.` }
  if (data.mode === 'adv') {
    const extra = Object.keys(data).filter(key => key !== 'mode')
    if (extra.length)
      return { ok: false, message: `Chapter reading mode "adv" does not accept fields: ${extra.join(', ')}.` }
    return { ok: true, value: { mode: 'adv' } }
  }
  return { ok: true, value: data as AdvAst.RuntimeChapterReadingConfig }
}

function resolveFrontmatterMeta(
  mdAst: MdAst.Root,
  defaultVersion: 1 | 2 = 1,
): {
  version: 1 | 2
  reading?: AdvAst.RuntimeChapterReadingConfig
  diagnostics: NonNullable<AdvAst.Root['inlineDiagnostics']>
} {
  const diagnostics: NonNullable<AdvAst.Root['inlineDiagnostics']> = []
  let version: 1 | 2 = defaultVersion
  let reading: AdvAst.RuntimeChapterReadingConfig | undefined
  const first = mdAst.children[0]
  if (first?.type === 'yaml' && typeof first.value === 'string') {
    let data: Record<string, unknown> = {}
    try {
      data = loadFrontmatterObject(first.value)
    }
    catch {
      if (/^[ \t]*(?:syntax|reading)[ \t]*:/mu.test(first.value)) {
        diagnostics.push({
          code: 'ADV_RUNTIME_INVALID_READING',
          message: 'Invalid chapter frontmatter YAML.',
          position: first.position,
        })
      }
      return { version, diagnostics }
    }
    if (Object.hasOwn(data, 'syntax') && data.syntax !== undefined) {
      if (data.syntax === 1 || data.syntax === 2) {
        version = data.syntax
      }
      else {
        diagnostics.push({
          code: 'ADV_RUNTIME_INVALID_INLINE_DIRECTIVE',
          message: `Unsupported syntax version: ${String(data.syntax)}. Expected 1 or 2.`,
          position: first.position,
        })
      }
    }
    if (Object.hasOwn(data, 'reading') && data.reading !== undefined) {
      const normalized = normalizeChapterReading(data.reading)
      if (normalized.ok) {
        reading = normalized.value
      }
      else {
        diagnostics.push({
          code: 'ADV_RUNTIME_INVALID_READING',
          message: normalized.message,
          position: first.position,
        })
      }
    }
  }
  return { version, reading, diagnostics }
}

/**
 * 将 Markdown 语法树转译为 AdvScript
 */
export function convertMdToAdv(
  mdAst: MdAst.Root,
  glossary?: ReadonlyMap<string, AdvAst.GlossaryDefinition>,
  source?: string,
  options?: ParseAstOptions,
): AdvAst.Root {
  const meta = resolveFrontmatterMeta(mdAst, options?.syntaxVersion ?? 1)
  const inlineDiagnostics: NonNullable<AdvAst.Root['inlineDiagnostics']> = [...meta.diagnostics]
  const serializer = new Serialize(glossary, source, meta.version, inlineDiagnostics)
  const ast: AdvAst.Root = {
    type: 'adv-root',
    functions: {},
    scene: {},
    children: [],
  }
  if (meta.version === 2)
    ast.syntaxVersion = 2
  if (meta.reading)
    ast.reading = meta.reading

  // 深度优先
  let i = 0
  mdAst.children.forEach((child) => {
    const advItem = serializer.parse(child)
    if (advItem) {
      ast.children.push(advItem)
      if (advItem.type === 'scene')
        ast.scene[advItem.place] = ast.children.length - 1
      // mount code function
      if (isScript(advItem)) {
        const name = `advFunc${i}`
        ast.functions[`advFunc${i}`] = advItem.value
        advItem.value = name
        i += 1
      }
      if (advItem.type === 'choices') {
        advItem.choices.forEach((choice) => {
          if (isScript(choice.do)) {
            const name = `advFunc${i}`
            ast.functions[`advFunc${i}`] = choice.do.value
            choice.do.value = name
            i += 1
          }
        })
      }
    }
  })

  if (inlineDiagnostics.length)
    ast.inlineDiagnostics = inlineDiagnostics

  return ast
}

export function parseChild(child: MdAst.Content) {
  const node = serialize.parse(child)
  return node
}

/**
 * parse markdown to ast
 * recommended: .adv.md
 * 将纯文本内容解析为语法树
 * @param content 文本内容
 */
export async function parseAst(content: string, glossaryContent = '', parser?: MarkdownParser, options?: ParseAstOptions) {
  const prepared = prepareGlossary(content, glossaryContent, parser)
  const advAst = convertMdToAdv(prepared.ast, prepared.definitions, content, options)
  if (prepared.diagnostics.length)
    advAst.glossaryDiagnostics = prepared.diagnostics
  return advAst
}
