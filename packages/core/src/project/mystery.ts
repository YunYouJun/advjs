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

function matchKey(target: string, candidates: ReadonlySet<string>): boolean {
  const lower = normalizeClueKey(target)
  if (candidates.has(lower))
    return true
  if (lower.startsWith('clue_') && candidates.has(lower.slice(5)))
    return true
  if (!lower.startsWith('clue_') && candidates.has(`clue_${lower}`))
    return true
  return false
}

function collectExpressionVariables(expr: RuntimeExpression | undefined, out: string[] = []): string[] {
  if (!expr)
    return out
  if (expr.type === 'variable') {
    out.push(expr.path.join('.'))
  }
  else if (expr.type === 'unary') {
    collectExpressionVariables(expr.argument, out)
  }
  else if (expr.type === 'binary') {
    collectExpressionVariables(expr.left, out)
    collectExpressionVariables(expr.right, out)
  }
  return out
}

function isTruthyGrant(value: unknown): boolean {
  if (value === true)
    return true
  if (typeof value === 'number')
    return value > 0
  if (typeof value === 'string')
    return value.trim().length > 0
  return false
}

function inspectActions(
  actions: readonly RuntimeActionCall[] | undefined,
  grantedMap: Map<string, string>,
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
      if (action.type === 'variables/set' && isTruthyGrant(action.args?.value))
        grantedMap.set(normalizeClueKey(fromPath), fromPath)
      continue
    }
    if (key === 'clues' && (action.type === 'variables/push-unique' || action.type === 'variables/push')) {
      const value = action.args?.value
      if (typeof value === 'string' && value.trim()) {
        onClueSeen()
        grantedMap.set(normalizeClueKey(value), value.trim())
      }
    }
  }
}

/**
 * Static analyzer for mystery / detective visual novels.
 * Checks character dossier hygiene (secret visibility, duplicate clue/red-herring conflicts)
 * and closed-loop clue flow (every clue checked in a deduction condition must be obtainable,
 * and declared/granted clues should not drift out of sync).
 */
export function analyzeMysteryClueLoop(input: AnalyzeMysteryInput): MysteryAnalysisResult {
  const diagnostics: MysteryDiagnostic[] = []
  const declaredClues = new Map<string, { label: string, characterId: string, file?: string }>()
  const declaredRedHerrings = new Map<string, { label: string, characterId: string, file?: string }>()
  const grantedClues = new Map<string, string>()
  const checkedClues = new Map<string, { label: string, file?: string, line?: number }>()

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
    for (const raw of mystery?.clues ?? []) {
      const label = raw.trim()
      if (!label)
        continue
      const key = normalizeClueKey(label)
      charClues.add(key)
      if (!declaredClues.has(key))
        declaredClues.set(key, { label, characterId: character.id, file })
    }

    const charHerrings = new Set<string>()
    for (const raw of mystery?.redHerrings ?? []) {
      const label = raw.trim()
      if (!label)
        continue
      const key = normalizeClueKey(label)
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

    const hasSecretOrMotive = Boolean(mystery?.secret?.trim() || mystery?.motive?.trim())
    if (hasSecretOrMotive && !mystery?.alibi?.trim() && charClues.size === 0) {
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
        grantedClues.set(normalizeClueKey(key), key)
    }
    else if (key === 'clues') {
      if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && item.trim()) {
            markDetected()
            grantedClues.set(normalizeClueKey(item), item.trim())
          }
        }
      }
      else if (value && typeof value === 'object') {
        for (const [clueKey, flag] of Object.entries(value as Record<string, unknown>)) {
          markDetected()
          if (isTruthyGrant(flag))
            grantedClues.set(normalizeClueKey(clueKey), clueKey)
        }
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

        inspectActions(node.actions, grantedClues, markDetected)
        for (const varPath of collectExpressionVariables(node.when)) {
          const clueId = clueIdFromVarPath(varPath)
          if (clueId) {
            markDetected()
            const key = normalizeClueKey(clueId)
            if (!checkedClues.has(key))
              checkedClues.set(key, { label: clueId, file: loc?.path, line: loc?.line })
          }
        }

        const choices = Array.isArray(node.data?.options)
          ? node.data.options as Array<{ actions?: RuntimeActionCall[], when?: RuntimeExpression }>
          : []
        for (const choice of choices) {
          inspectActions(choice.actions, grantedClues, markDetected)
          for (const varPath of collectExpressionVariables(choice.when)) {
            const clueId = clueIdFromVarPath(varPath)
            if (clueId) {
              markDetected()
              const key = normalizeClueKey(clueId)
              if (!checkedClues.has(key))
                checkedClues.set(key, { label: clueId, file: loc?.path, line: loc?.line })
            }
          }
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

  const grantedKeySet = new Set(grantedClues.keys())
  const checkedKeySet = new Set(checkedClues.keys())
  const redHerringKeySet = new Set(declaredRedHerrings.keys())

  // 4. Closed-loop checks
  for (const [key, info] of checkedClues) {
    if (!matchKey(key, grantedKeySet)) {
      diagnostics.push({
        code: 'ADV_MYSTERY_UNOBTAINABLE_CLUE',
        severity: 'error',
        message: `Deduction condition checks clue "${info.label}", which is never granted by any action or initial variable.`,
        suggestion: `Grant "${info.label}" with variables/set (true) or variables/push-unique on "clues" before the deduction check.`,
        file: info.file,
        line: info.line,
        clueId: info.label,
      })
    }
    if (matchKey(key, redHerringKeySet)) {
      diagnostics.push({
        code: 'ADV_MYSTERY_RED_HERRING_REQUIRED',
        severity: 'warning',
        message: `Condition checks "${info.label}", which is marked as a red herring in character metadata.`,
        suggestion: 'Ensure red herrings do not gate the true deduction ending, or move this item to mystery.clues.',
        file: info.file,
        line: info.line,
        clueId: info.label,
      })
    }
  }

  for (const [key, info] of declaredClues) {
    if (!matchKey(key, grantedKeySet)) {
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

  for (const [key, label] of grantedClues) {
    if (!matchKey(key, checkedKeySet) && !matchKey(key, redHerringKeySet)) {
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
    grantedClues: [...grantedClues.values()].sort(),
    checkedClues: [...checkedClues.values()].map(item => item.label).sort(),
    diagnostics,
  }
}
