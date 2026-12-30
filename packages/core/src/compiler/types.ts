import type {
  JsonObject,
  RuntimeActionCall,
  RuntimeAddress,
  RuntimeExpression,
} from '@advjs/runtime'

export interface CompileSourceLocation {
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
