import type { JsonObject, JsonValue } from './json'
import type { RuntimeChapterReadingConfig } from './stage-types'

export const RUNTIME_SCHEMA_VERSION = 2 as const
export const RUNTIME_SCHEMA_VERSION_READING = 3 as const
export type RuntimeProgramSchemaVersion = typeof RUNTIME_SCHEMA_VERSION | typeof RUNTIME_SCHEMA_VERSION_READING

export interface RuntimeAddress {
  chapterId: string
  nodeId: string
}

export interface RuntimeChoice {
  id: string
  label: string
  target?: RuntimeAddress
  when?: RuntimeExpression
  actions?: RuntimeActionCall[]
}

export type RuntimeUnaryOperator = '!' | '-'
export type RuntimeBinaryOperator
  = | '&&' | '||'
    | '==' | '!='
    | '<' | '<=' | '>' | '>='
    | '+' | '-' | '*' | '/' | '%'

export type RuntimeExpression
  = | { type: 'literal', value: JsonValue }
    | { type: 'variable', path: string[] }
    | { type: 'unary', operator: RuntimeUnaryOperator, argument: RuntimeExpression }
    | {
      type: 'binary'
      operator: RuntimeBinaryOperator
      left: RuntimeExpression
      right: RuntimeExpression
    }

export interface RuntimeActionCall {
  type: string
  args?: JsonObject
}

export interface RuntimeNode {
  id: string
  kind: string
  data?: JsonObject
  next?: RuntimeAddress
  when?: RuntimeExpression
  actions?: RuntimeActionCall[]
}

export interface RuntimeChapter {
  id: string
  title?: string
  entry: string
  order: string[]
  nodes: Record<string, RuntimeNode>
  reading?: RuntimeChapterReadingConfig
}

export interface RuntimeProgram {
  schemaVersion: RuntimeProgramSchemaVersion
  id: string
  hash: string
  entry: RuntimeAddress
  chapters: Record<string, RuntimeChapter>
  requiredPlugins: Record<string, string>
}

export interface RuntimeEffect {
  type: string
  payload?: JsonValue
}
