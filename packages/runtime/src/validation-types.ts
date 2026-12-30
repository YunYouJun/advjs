export interface RuntimeValidationSourceLocation {
  file?: string
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
}

export interface RuntimeValidationDiagnostic {
  code: string
  severity: 'error' | 'warning'
  message: string
  source?: RuntimeValidationSourceLocation
  suggestion?: string
  certainty?: 'certain' | 'uncertain'
}
