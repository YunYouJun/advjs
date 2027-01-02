import type {
  JsonObject,
  RuntimeActionCall,
  RuntimeAddress,
  RuntimeChapterReadingConfig,
  RuntimeExpression,
} from '@advjs/runtime'

export interface CompileSourceLocation {
  /** The compiler appended this fallback. Never part of a RuntimeProgram or hash. */
  synthetic?: boolean
  file?: string
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
}

export interface CompileDiagnostic {
  code: string
  severity: 'error' | 'warning'
  message: string
  source?: CompileSourceLocation
  suggestion?: string
  certainty?: 'certain' | 'uncertain'
}

export interface CompileResult<T> {
  program?: T
  diagnostics: CompileDiagnostic[]
  /** Authoring metadata stays outside the executable program and its content hash. */
  sourceMap?: Record<string, CompileSourceLocation>
}

// The Vite plugin exposes these inputs without importing the editor's
// MarkdownCompiler, parser or AST declarations.
export interface MarkdownChapterSource {
  id: string
  title?: string
  content: string
  sourcePath?: string
  /** Original files concatenated with two newlines, for precise diagnostics. */
  sourceFiles?: Array<{ path: string, content: string }>
}

export interface MarkdownProgramSource {
  id: string
  chapters: MarkdownChapterSource[]
  /** Optional default AdvScript syntax version (1 or 2). Chapter frontmatter takes precedence. */
  syntaxVersion?: 1 | 2
  /** Only explicit footnote definitions are projected into referenced dialogue. */
  glossary?: string
  glossarySourcePath?: string
  requiredPlugins?: Record<string, string>
  resources?: MarkdownResourceCatalog
  staticAnalysis?: { variables?: JsonObject }
}

export interface MarkdownResourceCatalog {
  backgrounds?: string[]
  bgms?: string[]
  /** Native audio asset ID to purpose. No library aliases or provider URLs. */
  audio?: Record<string, string>
  cgs?: string[]
  /** Character id/name/alias to available tachie statuses. */
  tachies?: Record<string, string[]>
  /** Character names and explicit aliases to stable character IDs. */
  speakers?: Record<string, string>
}

export type RuntimeTargetInput = RuntimeAddress | string

export interface RuntimeChoiceInput {
  id: string
  label: string
  target?: RuntimeTargetInput
  when?: string | RuntimeExpression
  actions?: RuntimeActionCall[]
  source?: CompileSourceLocation
}

export interface RuntimeNodeInput {
  id: string
  kind: string
  data?: JsonObject
  next?: RuntimeTargetInput
  choices?: RuntimeChoiceInput[]
  when?: string | RuntimeExpression
  whenSource?: CompileSourceLocation
  actions?: RuntimeActionCall[]
  source?: CompileSourceLocation
}

export interface RuntimeChapterInput {
  id: string
  source?: CompileSourceLocation
  title?: string
  entry: string
  nodes: RuntimeNodeInput[]
  reading?: RuntimeChapterReadingConfig
}

export interface RuntimeProgramInput {
  id: string
  /** Authored location of the selected program entry. */
  source?: CompileSourceLocation
  entry: RuntimeAddress
  chapters: RuntimeChapterInput[]
  requiredPlugins?: Record<string, string>
  /** Opt-in authoring diagnostics; never execute user code during analysis. */
  staticAnalysis?: { variables?: JsonObject }
}
