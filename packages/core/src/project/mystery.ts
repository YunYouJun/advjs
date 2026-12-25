import type { AdvCharacter, JsonObject, RuntimeActionCall, RuntimeExpression, RuntimeProgram } from '@advjs/types'

export type MysteryDiagnosticCode
  = | 'ADV_MYSTERY_CLUE_DUPLICATE_CONFLICT'
    | 'ADV_MYSTERY_EMPTY_SUSPECT_DOSSIER'
    | 'ADV_MYSTERY_GM_SECRET_EXPOSED'
    | 'ADV_MYSTERY_UNOBTAINABLE_CLUE'
    | 'ADV_MYSTERY_UNUSED_DECLARED_CLUE'
    | 'ADV_MYSTERY_UNREFERENCED_CLUE'
    | 'ADV_MYSTERY_RED_HERRING_REQUIRED'

export interface MysteryDiagnostic {
  code: MysteryDiagnosticCode
  severity: 'error' | 'warning'
  message: string
  suggestion: string
  file?: string
  line?: number
  clueId?: string
  characterId?: string
}

export interface MysteryAnalysisResult {
  detected: boolean
  declaredClues: string[]
  declaredRedHerrings: string[]
  grantedClues: string[]
  checkedClues: string[]
  diagnostics: MysteryDiagnostic[]
}

export interface AnalyzeMysteryInput {
  program?: RuntimeProgram
  characters?: readonly AdvCharacter[]
  characterFiles?: Record<string, string>
  variables?: JsonObject
  sourceMapNodes?: Record<string, { path: string, line?: number }>
}

interface ClueCheck {
  path: string
  clueId: string
  requiresPositive: boolean
}

const CLUE_VAR_RE = /^clue_\w+$/iu
const CLUES_PROP_RE = /^clues\.(\w+)$/iu

function normalizeClueKey(raw: string): string {
  return raw.trim().toLowerCase()
}

function clueIdFromVarPath(path: string): string | undefined {
  const trimmed = path.trim()
  if (CLUE_VAR_RE.test(trimmed))
    return trimmed
  const match = CLUES_PROP_RE.exec(trimmed)
  if (match)
    return match[1]
  return undefined
}

function canonicalFuzzyKey(raw: string): string {
  const lower = normalizeClueKey(raw)
  const stripped = lower.startsWith('clues.') ? lower.slice(6) : lower
  return stripped.startsWith('clue_') ? stripped.slice(5) : stripped
}

function matchKey(target: string, candidates: ReadonlySet<string>): boolean {
  const targetCanon = canonicalFuzzyKey(target)
  for (const candidate of candidates) {
    if (canonicalFuzzyKey(candidate) === targetCanon)
      return true
  }
  return false
}

function isTruthyLiteral(value: unknown): boolean {
  if (value === true)
    return true
  if (typeof value === 'number')
    return value > 0
  if (typeof value === 'string')
    return value.trim().length > 0
  return false
}

function evaluateComparisonAtZero(op: '==' | '!=' | '>' | '>=' | '<' | '<=', left: unknown, right: unknown): boolean | undefined {
  if (typeof left === 'number' && typeof right === 'number') {
    switch (op) {
      case '==': return left === right
      case '!=': return left !== right
      case '>': return left > right
      case '>=': return left >= right
      case '<': return left < right
      case '<=': return left <= right
    }
  }
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    if (op === '==')
      return left === right
    if (op === '!=')
      return left !== right
    return undefined
  }
  if (op === '==')
    return left === right
  if (op === '!=')
    return left !== right
  return undefined
}

function requiresPositiveGrantForComparison(
  op: '==' | '!=' | '>' | '>=' | '<' | '<=',
  clueOnLeft: boolean,
  literalValue: unknown,
  negated: boolean,
): boolean {
  const zeroBaseline = typeof literalValue === 'number' ? 0 : false
  const satisfied = evaluateComparisonAtZero(
    op,
    clueOnLeft ? zeroBaseline : literalValue,
    clueOnLeft ? literalValue : zeroBaseline,
  )
  if (satisfied === undefined)
    return !negated
  const zeroMatches = negated ? !satisfied : satisfied
  // Only require a positive grant when the un-granted baseline (0 / false) cannot satisfy the expression.
  return !zeroMatches
}

function collectClueChecks(expr: RuntimeExpression | undefined, negated = false, out: ClueCheck[] = []): ClueCheck[] {
  if (!expr)
    return out
  if (expr.type === 'variable') {
    const path = expr.path.join('.')
    const clueId = clueIdFromVarPath(path)
    if (clueId)
      out.push({ path, clueId, requiresPositive: !negated })
    return out
  }
  if (expr.type === 'unary') {
    if (expr.operator === '!')
      return collectClueChecks(expr.argument, !negated, out)
    return collectClueChecks(expr.argument, negated, out)
  }
  if (expr.type === 'binary') {
    const op = expr.operator
    if (op === '==' || op === '!=' || op === '>' || op === '>=' || op === '<' || op === '<=') {
      const leftVar = expr.left.type === 'variable' ? expr.left.path.join('.') : undefined
      const rightVar = expr.right.type === 'variable' ? expr.right.path.join('.') : undefined
      if (leftVar && expr.right.type === 'literal') {
        const clueId = clueIdFromVarPath(leftVar)
        if (clueId) {
          out.push({
            path: leftVar,
            clueId,
            requiresPositive: requiresPositiveGrantForComparison(op, true, expr.right.value, negated),
          })
          return out
        }
      }
      if (rightVar && expr.left.type === 'literal') {
        const clueId = clueIdFromVarPath(rightVar)
        if (clueId) {
          out.push({
            path: rightVar,
            clueId,
            requiresPositive: requiresPositiveGrantForComparison(op, false, expr.left.value, negated),
          })
          return out
        }
      }
    }
    collectClueChecks(expr.left, negated, out)
    collectClueChecks(expr.right, negated, out)
  }
  return out
}

function isTruthyGrant(value: unknown): boolean {
  return isTruthyLiteral(value)
}

function isPositiveIncrement(action: RuntimeActionCall): boolean {
  const by = action.args?.by
  if (by === undefined)
    return true
  return typeof by === 'number' && by > 0
}

function inspectActions(
  actions: readonly RuntimeActionCall[] | undefined,
  grantedFlagPaths: Map<string, string>,
  grantedInventoryClues: Map<string, string>,
  onClueSeen: () => void,
) {
  for (const action of actions ?? []) {
    if (!action.type.startsWith('variables/'))
      continue
    const key = typeof action.args?.key === 'string' ? action.args.key.trim() : ''
    if (!key)
      continue
    const fromPath = clueIdFromVarPath(key)
    if (fromPath) {
      onClueSeen()
      if (
        (action.type === 'variables/set' && isTruthyGrant(action.args?.value))
        || action.type === 'variables/toggle'
        || (action.type === 'variables/increment' && isPositiveIncrement(action))
      ) {
        grantedFlagPaths.set(key, key)
      }
      continue
    }
    if (key === 'clues' && (action.type === 'variables/push-unique' || action.type === 'variables/push')) {
      const value = action.args?.value
      if (typeof value === 'string' && value.trim()) {
        onClueSeen()
        grantedInventoryClues.set(normalizeClueKey(value), value.trim())
      }
    }
  }
}

/**
 * Static analyzer for mystery / detective visual novels.
 * Checks character dossier hygiene (secret visibility, duplicate clue/red-herring conflicts)
 * and closed-loop clue flow (every positive clue flag check must be obtainable via its exact
 * runtime variable path, and declared/granted clues should not drift out of sync).
 */
export function analyzeMysteryClueLoop(input: AnalyzeMysteryInput): MysteryAnalysisResult {
  const diagnostics: MysteryDiagnostic[] = []
  const declaredClues = new Map<string, { label: string, characterId: string, file?: string }>()
  const declaredRedHerrings = new Map<string, { label: string, characterId: string, file?: string }>()
  const grantedFlagPaths = new Map<string, string>()
  const grantedInventoryClues = new Map<string, string>()
  const checkedFlags = new Map<string, { path: string, label: string, requiresPositive: boolean, file?: string, line?: number }>()

  let detected = false
  const markDetected = () => {
    detected = true
  }

  // 1. Inspect mystery character dossiers
  for (const character of input.characters ?? []) {
    const attrs = character.attributes
    const mystery = attrs?.mystery
    if (attrs?.template !== 'mystery' && !mystery)
      continue
    markDetected()

    const file = input.characterFiles?.[character.id] ?? `adv/characters/${character.id}.character.md`
    const charClues = new Set<string>()
    const rawClues = Array.isArray(mystery?.clues) ? mystery.clues : []
    for (const raw of rawClues) {
      if (typeof raw !== 'string')
        continue
      const label = raw.trim()
      if (!label)
        continue
      const key = canonicalFuzzyKey(label)
      charClues.add(key)
      if (!declaredClues.has(key))
        declaredClues.set(key, { label, characterId: character.id, file })
    }

    const charHerrings = new Set<string>()
    const rawHerrings = Array.isArray(mystery?.redHerrings) ? mystery.redHerrings : []
    for (const raw of rawHerrings) {
      if (typeof raw !== 'string')
        continue
      const label = raw.trim()
      if (!label)
        continue
      const key = canonicalFuzzyKey(label)
      charHerrings.add(key)
      if (!declaredRedHerrings.has(key))
        declaredRedHerrings.set(key, { label, characterId: character.id, file })
      if (charClues.has(key)) {
        diagnostics.push({
          code: 'ADV_MYSTERY_CLUE_DUPLICATE_CONFLICT',
          severity: 'error',
          message: `Clue "${label}" on character "${character.id}" is listed in both mystery.clues and mystery.redHerrings.`,
          suggestion: 'Keep each item strictly in either mystery.clues (real clue) or mystery.redHerrings (misleading clue).',
          file,
          clueId: label,
          characterId: character.id,
        })
      }
    }

    const secretText = typeof mystery?.secret === 'string' ? mystery.secret.trim() : ''
    const motiveText = typeof mystery?.motive === 'string' ? mystery.motive.trim() : ''
    const alibiText = typeof mystery?.alibi === 'string' ? mystery.alibi.trim() : ''
    const hasSecretOrMotive = Boolean(secretText || motiveText)
    if (hasSecretOrMotive && !alibiText && charClues.size === 0) {
      diagnostics.push({
        code: 'ADV_MYSTERY_EMPTY_SUSPECT_DOSSIER',
        severity: 'warning',
        message: `Suspect "${character.id}" has a secret/motive but no alibi or clues declared.`,
        suggestion: 'Add mystery.alibi or mystery.clues so writers and agents can verify deduction paths.',
        file,
        characterId: character.id,
      })
    }

    if (hasSecretOrMotive && attrs?.ai?.visibility === 'public') {
      diagnostics.push({
        code: 'ADV_MYSTERY_GM_SECRET_EXPOSED',
        severity: 'warning',
        message: `Character "${character.id}" has secret/motive fields while attributes.ai.visibility is "public".`,
        suggestion: 'Set attributes.ai.visibility to "gm-only" or exclude secret/motive fields from public prompts.',
        file,
        characterId: character.id,
      })
    }
  }

  // 2. Inspect initial variables for mystery clues
  const initialVars = input.variables ?? {}
  for (const [key, value] of Object.entries(initialVars)) {
    if (CLUE_VAR_RE.test(key)) {
      markDetected()
      if (isTruthyGrant(value))
        grantedFlagPaths.set(key, key)
    }
    else if (key === 'clues') {
      if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && item.trim()) {
            markDetected()
            grantedInventoryClues.set(normalizeClueKey(item), item.trim())
          }
        }
      }
      else if (value && typeof value === 'object') {
        for (const [clueKey, flag] of Object.entries(value as Record<string, unknown>)) {
          markDetected()
          const flagPath = `clues.${clueKey}`
          if (isTruthyGrant(flag))
            grantedFlagPaths.set(flagPath, flagPath)
        }
      }
    }
  }

  const recordChecks = (expr: RuntimeExpression | undefined, file?: string, line?: number) => {
    for (const check of collectClueChecks(expr)) {
      markDetected()
      const key = check.path
      const existing = checkedFlags.get(key)
      if (!existing) {
        checkedFlags.set(key, {
          path: check.path,
          label: check.clueId,
          requiresPositive: check.requiresPositive,
          file,
          line,
        })
      }
      else if (check.requiresPositive && !existing.requiresPositive) {
        existing.requiresPositive = true
        existing.file = file ?? existing.file
        existing.line = line ?? existing.line
      }
    }
  }

  // 3. Walk compiled RuntimeProgram for grants and deduction checks
  const program = input.program
  if (program) {
    for (const [chapterId, chapter] of Object.entries(program.chapters)) {
      for (const nodeId of chapter.order) {
        const node = chapter.nodes[nodeId]
        if (!node)
          continue
        const nodeKey = `${chapterId}#${nodeId}`
        const loc = input.sourceMapNodes?.[nodeKey]

        inspectActions(node.actions, grantedFlagPaths, grantedInventoryClues, markDetected)
        recordChecks(node.when, loc?.path, loc?.line)

        const choices = Array.isArray(node.data?.options)
          ? node.data.options as Array<{ actions?: RuntimeActionCall[], when?: RuntimeExpression }>
          : []
        for (const choice of choices) {
          inspectActions(choice.actions, grantedFlagPaths, grantedInventoryClues, markDetected)
          recordChecks(choice.when, loc?.path, loc?.line)
        }
      }
    }
  }

  if (!detected) {
    return {
      detected: false,
      declaredClues: [],
      declaredRedHerrings: [],
      grantedClues: [],
      checkedClues: [],
      diagnostics: [],
    }
  }

  const allGrantedFuzzy = new Set<string>([
    ...[...grantedFlagPaths.keys()].map(canonicalFuzzyKey),
    ...[...grantedInventoryClues.keys()].map(canonicalFuzzyKey),
  ])
  const checkedKeySet = new Set([...checkedFlags.keys()].map(canonicalFuzzyKey))
  const redHerringKeySet = new Set([...declaredRedHerrings.keys()].map(canonicalFuzzyKey))

  // 4. Closed-loop checks
  for (const [pathKey, info] of checkedFlags) {
    if (info.requiresPositive && !grantedFlagPaths.has(pathKey)) {
      diagnostics.push({
        code: 'ADV_MYSTERY_UNOBTAINABLE_CLUE',
        severity: 'error',
        message: `Deduction condition checks clue flag "${info.path}", which is never granted by any action or initial variable.`,
        suggestion: `Grant "${info.path}" with variables/set (true), variables/toggle, or variables/increment before the deduction check.`,
        file: info.file,
        line: info.line,
        clueId: info.label,
      })
    }
    if (info.requiresPositive && matchKey(info.label, redHerringKeySet)) {
      diagnostics.push({
        code: 'ADV_MYSTERY_RED_HERRING_REQUIRED',
        severity: 'warning',
        message: `Condition checks "${info.path}", which is marked as a red herring in character metadata.`,
        suggestion: 'Ensure red herrings do not gate the true deduction ending, or move this item to mystery.clues.',
        file: info.file,
        line: info.line,
        clueId: info.label,
      })
    }
  }

  for (const [key, info] of declaredClues) {
    if (!matchKey(key, allGrantedFuzzy)) {
      diagnostics.push({
        code: 'ADV_MYSTERY_UNUSED_DECLARED_CLUE',
        severity: 'warning',
        message: `Character "${info.characterId}" declares mystery clue "${info.label}", but no script action grants it.`,
        suggestion: `Add an investigation beat granting "${info.label}" or remove it from ${info.characterId}.character.md.`,
        file: info.file,
        clueId: info.label,
        characterId: info.characterId,
      })
    }
  }

  const allGrantedEntries: Array<[string, string]> = [
    ...grantedFlagPaths.entries(),
    ...grantedInventoryClues.entries(),
  ]
  const seenUnreferenced = new Set<string>()
  for (const [key, label] of allGrantedEntries) {
    if (!matchKey(key, checkedKeySet) && !matchKey(key, redHerringKeySet) && !seenUnreferenced.has(label)) {
      seenUnreferenced.add(label)
      diagnostics.push({
        code: 'ADV_MYSTERY_UNREFERENCED_CLUE',
        severity: 'warning',
        message: `Clue "${label}" is granted during play but never checked in any deduction condition.`,
        suggestion: `Reference "${label}" in a deduction choice/ending condition, or mark it in mystery.redHerrings if intentionally misleading.`,
        clueId: label,
      })
    }
  }

  return {
    detected: true,
    declaredClues: [...declaredClues.values()].map(item => item.label).sort(),
    declaredRedHerrings: [...declaredRedHerrings.values()].map(item => item.label).sort(),
    grantedClues: [...new Set([...grantedFlagPaths.values(), ...grantedInventoryClues.values()])].sort(),
    checkedClues: [...checkedFlags.values()].map(item => item.label).sort(),
    diagnostics,
  }
}
