import type {
  JsonObject,
  JsonValue,
  RuntimeActionCall,
  RuntimeProgram,
} from '@advjs/runtime'
import type { AdvAst } from '@advjs/types'
import type { MarkdownCompiler } from './markdown-session'
import type {
  CompileDiagnostic,
  CompileResult,
  CompileSourceLocation,
  MarkdownProgramSource,
  MarkdownResourceCatalog,
  RuntimeChapterInput,
  RuntimeNodeInput,
} from './types'
import { AdvLineIdSyntaxError, AdvScriptSyntaxError, normalizeMarkdownSource, parseAst } from '@advjs/parser'
import { createProgramHasher } from './hash'
import { linkChapters } from './link'

export type { MarkdownChapterSource, MarkdownProgramSource, MarkdownResourceCatalog } from './types'

function compileInline(
  children: Array<AdvAst.PhrasingContent | AdvAst.Dialog>,
  diagnostics: CompileDiagnostic[],
  source?: CompileSourceLocation,
): { text: string, glossary?: JsonObject[] } {
  let text = ''
  let glossary: JsonObject[] | undefined
  function append(child: AdvAst.PhrasingContent | AdvAst.Dialog) {
    if (child.type === 'dialog') {
      child.children.forEach(append)
      return
    }
    if (child.type === 'glossaryReference') {
      if (!child.definition?.trim()) {
        diagnostics.push({
          code: 'ADV_RUNTIME_MISSING_GLOSSARY_DEFINITION',
          severity: 'error',
          message: `Missing glossary definition: ${child.identifier}`,
          source: child.position ? { file: source?.file, line: child.position.start.line, column: child.position.start.column } : source,
        })
      }
      else {
        glossary ??= []
        glossary.push({
          identifier: child.identifier,
          label: child.value,
          definition: child.definition,
          ...(child.definitionContent ? { definitionContent: json(child.definitionContent) } : {}),
          start: text.length,
          end: text.length + child.value.length,
        })
      }
    }
    text += child.value
  }
  children.forEach(append)
  return glossary ? { text, glossary } : { text }
}

function json(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

const capabilityPattern = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/u
const transitionPresets = new Set([
  'cut',
  'crossfade',
  'fade',
  'dissolve',
  'wipe-left',
  'wipe-right',
  'rise',
  'flash-white',
])

function validateDuration(
  value: unknown,
  diagnostics: CompileDiagnostic[],
  source: CompileSourceLocation | undefined,
): void {
  if (value === undefined)
    return
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 60_000) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_TRANSITION_DURATION',
      severity: 'error',
      message: 'Transition duration must be a finite number between 0 and 60000 milliseconds',
      source,
    })
  }
}

function validateTransition(
  value: unknown,
  diagnostics: CompileDiagnostic[],
  source: CompileSourceLocation | undefined,
): void {
  const name = typeof value === 'string'
    ? value
    : isRecord(value) && typeof value.name === 'string'
      ? value.name
      : undefined
  if (!name || !transitionPresets.has(name)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_UNKNOWN_TRANSITION',
      severity: 'error',
      message: `Unknown scene transition: ${name ?? String(value)}`,
      source,
    })
  }
  if (isRecord(value))
    validateDuration(value.duration, diagnostics, source)
}

export function validateEffectOperation(
  value: JsonValue,
  diagnostics: CompileDiagnostic[],
  source: CompileSourceLocation | undefined,
  resources?: MarkdownResourceCatalog,
): void {
  if (!isRecord(value) || typeof value.type !== 'string')
    return

  if (value.type === 'transition') {
    validateTransition(value, diagnostics, source)
    return
  }
  if (value.type === 'background') {
    if (value.transition !== undefined)
      validateTransition(value.transition, diagnostics, source)
    if (typeof value.name === 'string' && resources?.backgrounds && !resources.backgrounds.includes(value.name)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_UNKNOWN_BACKGROUND',
        severity: 'error',
        message: `Unknown background: ${value.name}`,
        source,
      })
    }
  }
  if (value.type === 'cg') {
    const action = value.action ?? 'show'
    if (action !== 'show' && action !== 'hide') {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_CG_ACTION',
        severity: 'error',
        message: 'CG action must be show or hide',
        source,
      })
    }
    if (action !== 'hide' && (typeof value.id !== 'string' || !value.id.trim())) {
      diagnostics.push({
        code: 'ADV_RUNTIME_MISSING_CG_ID',
        severity: 'error',
        message: 'A CG show operation requires a stable id',
        source,
      })
    }
    if (value.transition !== undefined)
      validateTransition(value.transition, diagnostics, source)
    if (action !== 'hide' && typeof value.id === 'string' && resources?.cgs && !resources.cgs.includes(value.id)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_UNKNOWN_CG',
        severity: 'error',
        message: `Unknown CG: ${value.id}`,
        source,
      })
    }
  }
  if (['bgm', 'ambience', 'sfx'].includes(value.type)
    && (value.action === 'set' || value.action === 'play')
    && typeof value.asset === 'string' && resources?.audio) {
    const kind = Object.hasOwn(resources.audio, value.asset) ? resources.audio[value.asset] : undefined
    if (kind !== value.type) {
      diagnostics.push({
        code: kind ? 'ADV_AUDIO_ASSET_KIND_MISMATCH' : 'ADV_AUDIO_UNKNOWN_ASSET',
        severity: 'error',
        message: kind ? `Audio asset ${value.asset} has kind ${kind}; ${value.type} playback requires kind ${value.type}` : `Unknown audio asset: ${value.asset}`,
        source,
      })
    }
  }
  if (value.type === 'tachie' && resources?.tachies) {
    const entries = Array.isArray(value.enter) ? value.enter : [value.enter]
    for (const item of entries) {
      const name = typeof item === 'string'
        ? item
        : isRecord(item) && typeof item.name === 'string'
          ? item.name
          : ''
      if (!name)
        continue
      const statuses = resources.tachies[name]
      if (!statuses) {
        diagnostics.push({
          code: 'ADV_RUNTIME_UNKNOWN_CHARACTER',
          severity: 'error',
          message: `Unknown tachie character: ${name}`,
          source,
        })
        continue
      }
      const status = isRecord(item) && typeof item.status === 'string' ? item.status : 'default'
      if (!statuses.includes(status)) {
        diagnostics.push({
          code: 'ADV_RUNTIME_MISSING_TACHIE_STATUS',
          severity: 'error',
          message: `Missing tachie status: ${name}/${status}`,
          source,
        })
      }
    }
  }
}

function normalizeAction(value: unknown): RuntimeActionCall | undefined {
  if (!isRecord(value) || typeof value.type !== 'string' || !capabilityPattern.test(value.type))
    return undefined
  const explicitArgs = isRecord(value.args) ? value.args : undefined
  const args = explicitArgs ?? Object.fromEntries(
    Object.entries(value).filter(([key, child]) => (
      !['type', 'when', 'condition', 'actions'].includes(key) && child !== undefined
    )),
  )
  const call: RuntimeActionCall = { type: value.type }
  if (Object.keys(args).length)
    call.args = json(args) as JsonObject
  return call
}

function blockLogic(value: unknown): {
  id?: string
  actions: RuntimeActionCall[]
  operations: JsonValue[]
  when?: string
  conditionMarker?: string
  activity?: { type: string, input: JsonObject }
  invalidActionCount: number
  invalidActivity: boolean
} {
  const values = Array.isArray(value) ? value : []
  const first = isRecord(values[0]) ? values[0] : undefined
  const when = typeof first?.when === 'string' ? first.when : undefined
  const conditionMarker = first?.type === 'when' && typeof first.condition === 'string'
    ? first.condition
    : undefined
  const activity = first?.type === 'activity'
    && typeof first.use === 'string'
    && capabilityPattern.test(first.use)
    ? {
        type: first.use,
        input: isRecord(first.input) ? json(first.input) as JsonObject : {},
      }
    : undefined
  const nestedActionValues = Array.isArray(first?.actions) ? first.actions : []
  const nestedActions = nestedActionValues
    .map(normalizeAction)
    .filter((action): action is RuntimeActionCall => Boolean(action))
  const directActionValues = values.filter(value => (
    isRecord(value) && typeof value.type === 'string' && value.type.includes('/')
  ))
  const directActions = values.map(normalizeAction).filter((action): action is RuntimeActionCall => Boolean(action))
  const operations = values.filter((operation) => {
    if (!isRecord(operation))
      return false
    return operation.type !== 'actions'
      && operation.type !== 'when'
      && operation.type !== 'activity'
      && !normalizeAction(operation)
  }).map(json)
  return {
    id: typeof first?.id === 'string' ? first.id : undefined,
    actions: [...nestedActions, ...directActions],
    operations,
    when,
    conditionMarker,
    activity,
    invalidActionCount: nestedActionValues.filter(value => !normalizeAction(value)).length
      + directActionValues.filter(value => !normalizeAction(value)).length,
    invalidActivity: first?.type === 'activity' && !activity,
  }
}

function sourceLocation(
  node: AdvAst.Node,
  sourcePath?: string,
): CompileSourceLocation | undefined {
  if (!sourcePath && !node.position)
    return undefined
  return {
    file: sourcePath,
    line: node.position?.start.line,
    column: node.position?.start.column,
    endLine: node.position?.end.line,
    endColumn: node.position?.end.column,
  }
}

function compileNode(
  node: AdvAst.Child,
  id: string,
  diagnostics: CompileDiagnostic[],
  sourcePath?: string,
  resources?: MarkdownResourceCatalog,
  staticAnalysis = false,
): RuntimeNodeInput | null {
  const source = sourceLocation(node, sourcePath)
  const withSource = (compiled: RuntimeNodeInput): RuntimeNodeInput => ({
    ...compiled,
    source,
  })

  switch (node.type) {
    case 'dialog':
      return withSource({
        id,
        kind: 'dialog',
        data: {
          character: node.character.name,
          speakerId: resources?.speakers?.[node.character.name] ?? node.character.name,
          ...(node.lineId ? { lineId: node.lineId } : {}),
          status: node.character.status ?? '',
          ...compileInline(node.children, diagnostics, source),
        },
      })
    case 'narration':
      return withSource({ id, kind: 'narration', data: { text: node.children.join('\n'), speakerId: 'narrator', ...(node.lineId ? { lineId: node.lineId } : {}) } })
    case 'text':
      return withSource({ id, kind: 'text', data: { text: node.value } })
    case 'paragraph': {
      const data = compileInline(node.children, diagnostics, source)
      return data.text.trim() ? withSource({ id, kind: 'text', data }) : null
    }
    case 'scene':
      return withSource({
        id,
        kind: 'scene',
        data: {
          place: node.place,
          time: node.time,
          inOrOut: node.inOrOut,
        },
      })
    case 'heading':
      return withSource({
        id,
        kind: 'anchor',
        data: { depth: node.depth, text: node.value },
      })
    case 'choices': {
      const hasExecutableChoice = node.choices.some(choice => typeof choice.do?.value === 'string')
      if (hasExecutableChoice) {
        const executable = node.choices.find(choice => typeof choice.do?.value === 'string')
        diagnostics.push({
          code: 'ADV_RUNTIME_EXECUTABLE_CHOICE_ACTION',
          severity: staticAnalysis ? 'warning' : 'error',
          certainty: staticAnalysis ? 'uncertain' : 'certain',
          message: 'Executable choice actions cannot be analyzed statically and are not supported by RuntimeProgram',
          suggestion: 'Replace executable choice code with declarative actions and literal targets, or verify its legacy host behavior.',
          source: executable ? sourceLocation(executable, sourcePath) : source,
        })
      }
      return withSource({
        id,
        kind: staticAnalysis && hasExecutableChoice ? '$dynamic' : 'choices',
        choices: node.choices.map((choice, index) => {
          const logic = blockLogic(choice.do?.value)
          if (logic.invalidActionCount > 0) {
            diagnostics.push({
              code: 'ADV_RUNTIME_INVALID_ACTION',
              severity: 'error',
              message: 'Choice actions require a namespaced type such as variables/set or plugin/action',
              source: sourceLocation(choice, sourcePath),
            })
          }
          return {
            id: logic.id ?? `choice-${index + 1}`,
            label: choice.text,
            target: choice.target,
            when: logic.when,
            actions: logic.actions.length ? logic.actions : undefined,
            source: sourceLocation(choice, sourcePath),
          }
        }),
      })
    }
    case 'code': {
      if (typeof node.value === 'string') {
        diagnostics.push({
          code: 'ADV_RUNTIME_EXECUTABLE_SCRIPT',
          severity: staticAnalysis ? 'warning' : 'error',
          certainty: staticAnalysis ? 'uncertain' : 'certain',
          message: 'Executable script blocks cannot be analyzed statically and are not supported by RuntimeProgram',
          suggestion: 'Replace executable code with declarative actions and literal targets, or verify its legacy host behavior.',
          source,
        })
        return staticAnalysis ? withSource({ id, kind: '$dynamic' }) : null
      }
      if (!node.value?.length)
        return null
      const logic = blockLogic(node.value)
      if (logic.invalidActionCount > 0) {
        diagnostics.push({
          code: 'ADV_RUNTIME_INVALID_ACTION',
          severity: 'error',
          message: 'Actions require a namespaced type such as variables/set or plugin/action',
          source,
        })
      }
      if (logic.invalidActivity) {
        diagnostics.push({
          code: 'ADV_RUNTIME_INVALID_ACTIVITY',
          severity: 'error',
          message: 'Activities require a namespaced use value such as plugin/activity',
          source,
        })
      }
      logic.operations.forEach(operation => validateEffectOperation(operation, diagnostics, source, resources))
      if (logic.conditionMarker) {
        return withSource({
          id,
          kind: '$condition',
          data: { condition: logic.conditionMarker },
        })
      }
      const operation = logic.operations.length === 1 ? logic.operations[0] : undefined
      if (isRecord(operation) && operation.type === 'end') {
        return withSource({
          id,
          kind: 'end',
          ...(typeof operation.text === 'string' ? { data: { text: operation.text } } : {}),
          when: logic.when,
          actions: logic.actions.length ? logic.actions : undefined,
        })
      }
      if (logic.activity) {
        return withSource({
          id,
          kind: logic.activity.type,
          data: logic.activity.input,
          when: logic.when,
          actions: logic.actions.length ? logic.actions : undefined,
        })
      }
      return withSource({
        id,
        kind: logic.operations.length ? 'effects' : 'actions',
        data: logic.operations.length ? { operations: logic.operations } : undefined,
        when: logic.when,
        actions: logic.actions.length ? logic.actions : undefined,
      })
    }
    default:
      return null
  }
}

/** Without a session a one-shot compilation retains no chapters. */
export function compileMarkdownProgram(source: MarkdownProgramSource, compiler?: MarkdownCompiler): Promise<CompileResult<RuntimeProgram>> {
  return compiler
    ? compiler.compile(source)
    : compileMarkdownChapters(source, (_id, content) => parseAst(content, source.glossary))
}

/** Private, pre-link data. A new AST or a different source layout invalidates it. */
type PreparedChapters = WeakMap<AdvAst.Root, {
  bindings: string | undefined
  layout: string
  nodes: RuntimeNodeInput[]
}>

export function createMarkdownCache() {
  const prepared: PreparedChapters = new WeakMap()
  return { prepared, hash: createProgramHasher() }
}

/** Global targets, line IDs, plugin requirements and diagnostics are linked every revision. */
export async function compileMarkdownChapters(
  source: MarkdownProgramSource,
  parseChapter: (id: string, content: string) => Promise<AdvAst.Root>,
  session?: ReturnType<typeof createMarkdownCache>,
): Promise<CompileResult<RuntimeProgram>> {
  const diagnostics: CompileDiagnostic[] = []
  const chapters: RuntimeChapterInput[] = []
  // A host may mutate a resource catalog in place between editor revisions.
  const prepared = session?.prepared
  const bindings = prepared && JSON.stringify(source.resources)

  for (const chapterSource of source.chapters) {
    // Each file may have its own BOM and line endings. Normalize before joining
    // so a final bare CR cannot consume one of the separator's newlines.
    // Ignore stale file metadata when a caller supplies a newer editor buffer.
    const originals = chapterSource.sourceFiles
    const matchingFiles = originals?.length && originals.map(file => file.content).join('\n\n') === chapterSource.content
      ? originals
      : undefined
    const files = matchingFiles?.map((file) => {
      const text = normalizeMarkdownSource(file.content)
      return { path: file.path, text, lineCount: text.split('\n').length }
    })
    const content = files?.length
      ? files.map(file => file.text).join('\n\n')
      : normalizeMarkdownSource(chapterSource.content)
    const remap = (location: CompileSourceLocation | undefined) => {
      if (!location || !files?.length)
        return location
      let line = location.line ?? 1
      for (const [index, file] of files.entries()) {
        const { lineCount } = file
        if (line <= lineCount || index === files.length - 1) {
          const endLine = location.endLine === undefined ? undefined : location.endLine - ((location.line ?? 1) - line)
          const contained = endLine !== undefined && endLine <= lineCount
          return { ...location, file: file.path, line, ...(location.endLine === undefined ? {} : { endLine: contained ? endLine : undefined, endColumn: contained ? location.endColumn : undefined }) }
        }
        line -= lineCount + 1
      }
      return location
    }
    let ast: AdvAst.Root
    try {
      ast = await parseChapter(chapterSource.id, content)
    }
    catch (error) {
      diagnostics.push({
        code: error instanceof AdvLineIdSyntaxError ? error.code : 'ADV_RUNTIME_PARSE_ERROR',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
        source: remap({ file: chapterSource.sourcePath, line: error instanceof AdvScriptSyntaxError || error instanceof AdvLineIdSyntaxError ? error.line : 1, column: error instanceof AdvScriptSyntaxError || error instanceof AdvLineIdSyntaxError ? error.column : 1 }),
        suggestion: error instanceof AdvLineIdSyntaxError ? 'Use one final {#line_<uuidv7>} token for this dialogue or narration.' : 'Correct the JSON/YAML syntax in this chapter and run the check again.',
      })
      continue
    }
    for (const diagnostic of ast.glossaryDiagnostics ?? []) {
      const location = { file: chapterSource.sourcePath, line: diagnostic.position?.start.line, column: diagnostic.position?.start.column }
      diagnostics.push({
        code: diagnostic.code,
        message: diagnostic.message,
        severity: 'error',
        source: diagnostic.source === 'glossary'
          ? { ...location, file: source.glossarySourcePath ?? 'glossary.md' }
          : remap(location),
      })
    }
    const cache = source.staticAnalysis ? undefined : prepared
    const layout = cache && JSON.stringify([chapterSource.id, chapterSource.sourcePath, files?.map(file => [file.path, file.lineCount])])
    const cached = cache?.get(ast)
    if (cached && cached.bindings === bindings && cached.layout === layout) {
      chapters.push({ id: chapterSource.id, title: chapterSource.title, entry: cached.nodes[0].id, nodes: cached.nodes })
      continue
    }
    const diagnosticStart = diagnostics.length
    const nodes: RuntimeNodeInput[] = []
    let pendingCondition: { value: string, source?: CompileSourceLocation } | undefined
    ast.children.forEach((node, index) => {
      const compiled = compileNode(
        node,
        node.id ?? `node-${index}`,
        diagnostics,
        chapterSource.sourcePath,
        source.resources,
        Boolean(source.staticAnalysis),
      )
      if (!compiled)
        return
      if (compiled.kind === '$condition') {
        const value = compiled.data?.condition
        if (typeof value === 'string')
          pendingCondition = { value, source: compiled.source }
        return
      }
      if (pendingCondition) {
        compiled.when = pendingCondition.value
        compiled.whenSource = pendingCondition.source
        pendingCondition = undefined
      }
      nodes.push(compiled)
    })

    if (pendingCondition) {
      diagnostics.push({
        code: 'ADV_RUNTIME_DANGLING_CONDITION',
        severity: 'error',
        message: 'A when block must be followed by a runtime node',
        source: pendingCondition.source,
      })
    }

    let lineCount = 1
    for (let i = 0; i < content.length; i++) {
      if (content.charCodeAt(i) === 10)
        lineCount++
    }
    nodes.push({ id: 'end', kind: 'end', source: { synthetic: true, file: chapterSource.sourcePath, line: lineCount, column: 1 } })
    nodes.forEach((node, index) => {
      node.source = remap(node.source)
      node.whenSource = remap(node.whenSource)
      for (const choice of node.choices ?? [])
        choice.source = remap(choice.source)
      const next = nodes[index + 1]
      if (next)
        node.next = { chapterId: chapterSource.id, nodeId: next.id }
    })
    for (const diagnostic of diagnostics.slice(diagnosticStart))
      diagnostic.source = remap(diagnostic.source)

    if (cache && layout && diagnostics.length === diagnosticStart)
      cache.set(ast, { bindings, layout, nodes })
    chapters.push({
      id: chapterSource.id,
      title: chapterSource.title,
      entry: nodes[0].id,
      nodes,
    })
  }

  if (!source.staticAnalysis && diagnostics.some(item => item.severity === 'error'))
    return { diagnostics }

  const firstChapter = chapters[0]
  if (!firstChapter) {
    if (diagnostics.some(item => item.severity === 'error'))
      return { diagnostics }
    return {
      diagnostics: [{
        code: 'ADV_RUNTIME_NO_CHAPTERS',
        severity: 'error',
        message: 'RuntimeProgram requires at least one chapter',
      }],
    }
  }

  const linked = await linkChapters({
    id: source.id,
    entry: { chapterId: firstChapter.id, nodeId: firstChapter.entry },
    chapters,
    requiredPlugins: source.requiredPlugins,
    staticAnalysis: source.staticAnalysis,
  }, session?.hash)
  // A linker diagnostic may point directly into a reusable input node.
  if (prepared) {
    for (const diagnostic of linked.diagnostics) {
      if (diagnostic.source)
        diagnostic.source = { ...diagnostic.source }
    }
  }
  return {
    program: diagnostics.some(item => item.severity === 'error' || item.certainty === 'uncertain') ? undefined : linked.program,
    diagnostics: [...diagnostics, ...linked.diagnostics],
    sourceMap: linked.sourceMap,
  }
}
