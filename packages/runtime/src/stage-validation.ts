import type { ReadingAction, ReadingAlign, ReadingChoiceStyle, ReadingSurfacePreset, ReadingTransition, RuntimeChapterReadingConfig } from './types/stage-types'
import type { RuntimeValidationDiagnostic, RuntimeValidationSourceLocation } from './validation-types'
import {
  MAX_READING_TITLE_LENGTH,
  READING_ACTIONS,
  READING_ALIGNS,
  READING_CHOICE_STYLES,
  READING_SURFACE_PRESETS,
  READING_TRANSITIONS,
} from './types/stage-types'

export const STAGE_FX_PRESETS = [
  'none',
  'grayscale',
  'sepia',
  'noir',
  'sunset',
  'night',
  'dreamy',
  'cold',
  'warm',
  'retro',
  'blur',
] as const

export const CAMERA_ACTIONS = ['set', 'reset', 'clear', 'shake', 'flash'] as const
export const CAMERA_SHAKE_INTENSITIES = ['soft', 'medium', 'hard'] as const
export const CAMERA_FLASH_COLORS = ['white', 'black', 'red'] as const

const stageFxPresetSet = new Set<string>(STAGE_FX_PRESETS)
const cameraActionSet = new Set<string>(CAMERA_ACTIONS)
const cameraShakeIntensitySet = new Set<string>(CAMERA_SHAKE_INTENSITIES)
const cameraFlashColorSet = new Set<string>(CAMERA_FLASH_COLORS)
const readingActionSet = new Set<string>(READING_ACTIONS)
const readingSurfaceSet = new Set<string>(READING_SURFACE_PRESETS)
const readingAlignSet = new Set<string>(READING_ALIGNS)
const readingChoiceStyleSet = new Set<string>(READING_CHOICE_STYLES)
const readingTransitionSet = new Set<string>(READING_TRANSITIONS)

const readingKeysByAction: Record<ReadingAction, Set<string>> = {
  'enter': new Set(['type', 'id', 'when', 'action', 'mode', 'surface', 'title', 'align', 'choiceStyle', 'echoChoice', 'keep', 'transition']),
  'clear': new Set(['type', 'id', 'when', 'action', 'title', 'transition']),
  'page-break': new Set(['type', 'id', 'when', 'action', 'transition']),
  'divider': new Set(['type', 'id', 'when', 'action']),
  'exit': new Set(['type', 'id', 'when', 'action', 'mode', 'transition']),
}
const chapterReadingAllowedKeys = new Set(['mode', 'surface', 'title', 'align', 'choiceStyle', 'echoChoice'])

const namedEasings = new Set(['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'])
const cubicBezierPattern = /^cubic-bezier\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\)$/iu
const stepsPattern = /^steps\(\s*(\d+)(?:\s*,\s*(?:start|end|jump-start|jump-end|jump-none|jump-both))?\s*\)$/iu

const fxSetKeys = new Set(['type', 'id', 'when', 'action', 'preset', 'intensity', 'vignette', 'duration'])
const fxClearKeys = new Set(['type', 'id', 'when', 'action', 'duration'])
const cameraThreeDKeys = ['target', 'alpha', 'beta', 'radius'] as const
const cameraTwoDKeys = ['action', 'zoom', 'panX', 'panY', 'duration', 'easing', 'intensity', 'color'] as const
const cameraKeysByAction: Record<typeof CAMERA_ACTIONS[number], Set<string>> = {
  set: new Set(['type', 'id', 'when', 'action', 'zoom', 'panX', 'panY', 'duration', 'easing']),
  reset: new Set(['type', 'id', 'when', 'action', 'duration', 'easing']),
  clear: new Set(['type', 'id', 'when', 'action', 'duration', 'easing']),
  shake: new Set(['type', 'id', 'when', 'action', 'intensity', 'duration']),
  flash: new Set(['type', 'id', 'when', 'action', 'color', 'duration']),
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isFiniteInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function isValidCssEasing(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed)
    return false
  if (namedEasings.has(trimmed))
    return true
  const bezier = cubicBezierPattern.exec(trimmed)
  if (bezier) {
    const x1 = Number(bezier[1])
    const y1 = Number(bezier[2])
    const x2 = Number(bezier[3])
    const y2 = Number(bezier[4])
    return Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2)
      && x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1
  }
  const steps = stepsPattern.exec(trimmed)
  if (steps) {
    const count = Number(steps[1])
    return Number.isInteger(count) && count > 0
  }
  return false
}

/** Resolve an explicit `action` or shorthand `mode` on a `reading` operation. */
export function resolveReadingAction(operation: Readonly<Record<string, unknown>>): { ok: true, action: ReadingAction } | { ok: false, message: string } {
  const hasAction = operation.action !== undefined
  const hasMode = operation.mode !== undefined
  if (hasAction && (typeof operation.action !== 'string' || !readingActionSet.has(operation.action)))
    return { ok: false, message: `Invalid reading action: ${String(operation.action)}` }
  if (hasMode && operation.mode !== 'nvl' && operation.mode !== 'adv')
    return { ok: false, message: `Invalid reading mode: ${String(operation.mode)}` }
  if (hasAction && hasMode) {
    const action = operation.action as ReadingAction
    if ((operation.mode === 'nvl' && action !== 'enter') || (operation.mode === 'adv' && action !== 'exit'))
      return { ok: false, message: `Conflicting reading mode "${String(operation.mode)}" and action "${action}"` }
    return { ok: true, action }
  }
  if (hasAction)
    return { ok: true, action: operation.action as ReadingAction }
  if (hasMode)
    return { ok: true, action: operation.mode === 'nvl' ? 'enter' : 'exit' }
  return { ok: false, message: 'Reading operation requires action or mode' }
}

function validateReadingStyleFields(
  value: Readonly<Record<string, unknown>>,
  diagnostics: RuntimeValidationDiagnostic[],
  source?: RuntimeValidationSourceLocation,
): void {
  if (value.surface !== undefined && (typeof value.surface !== 'string' || !readingSurfaceSet.has(value.surface as ReadingSurfacePreset))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Invalid reading surface preset: ${String(value.surface)}`,
      source,
    })
  }
  if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > MAX_READING_TITLE_LENGTH)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Reading title must be a string up to ${MAX_READING_TITLE_LENGTH} UTF-16 code units`,
      source,
    })
  }
  if (value.align !== undefined && (typeof value.align !== 'string' || !readingAlignSet.has(value.align as ReadingAlign))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Invalid reading alignment: ${String(value.align)}`,
      source,
    })
  }
  if (value.choiceStyle !== undefined && (typeof value.choiceStyle !== 'string' || !readingChoiceStyleSet.has(value.choiceStyle as ReadingChoiceStyle))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Invalid reading choiceStyle: ${String(value.choiceStyle)}`,
      source,
    })
  }
  if (value.echoChoice !== undefined && typeof value.echoChoice !== 'boolean') {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: 'Reading echoChoice must be a boolean',
      source,
    })
  }
}

export function validateChapterReadingConfig(
  config: unknown,
  diagnostics: RuntimeValidationDiagnostic[],
  source?: RuntimeValidationSourceLocation,
): config is RuntimeChapterReadingConfig {
  const before = diagnostics.length
  if (config === 'adv' || config === 'nvl')
    return true
  if (!isRecord(config)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: 'Chapter reading config must be "adv", "nvl", or an object',
      source,
    })
    return false
  }
  const unknownKeys = Object.keys(config).filter(key => !chapterReadingAllowedKeys.has(key))
  if (unknownKeys.length) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Chapter reading config contains unsupported fields: ${unknownKeys.join(', ')}`,
      source,
    })
  }
  if (config.mode !== 'adv' && config.mode !== 'nvl') {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Invalid chapter reading mode: ${String(config.mode)}`,
      source,
    })
    return false
  }
  if (config.mode === 'adv') {
    const extra = Object.keys(config).filter(key => key !== 'mode')
    if (extra.length) {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_READING',
        severity: 'error',
        message: `Chapter reading mode "adv" does not accept fields: ${extra.join(', ')}`,
        source,
      })
    }
  }
  else {
    validateReadingStyleFields(config, diagnostics, source)
  }
  return diagnostics.length === before
}

export function validateReadingOperation(
  operation: unknown,
  diagnostics: RuntimeValidationDiagnostic[],
  source?: RuntimeValidationSourceLocation,
): void {
  if (!isRecord(operation) || operation.type !== 'reading')
    return
  const resolved = resolveReadingAction(operation)
  if (!resolved.ok) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: resolved.message,
      source,
    })
    return
  }
  const allowed = readingKeysByAction[resolved.action]
  const unknownKeys = Object.keys(operation).filter(key => !allowed.has(key))
  if (unknownKeys.length) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Reading ${resolved.action} contains unsupported fields: ${unknownKeys.join(', ')}`,
      source,
    })
  }
  if (operation.keep !== undefined && typeof operation.keep !== 'boolean') {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: 'Reading keep must be a boolean',
      source,
    })
  }
  if (operation.transition !== undefined && (typeof operation.transition !== 'string' || !readingTransitionSet.has(operation.transition as ReadingTransition))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_READING',
      severity: 'error',
      message: `Invalid reading transition: ${String(operation.transition)}`,
      source,
    })
  }
  validateReadingStyleFields(operation, diagnostics, source)
}

/** Validate declarative `fx`, 2D `camera` and `reading` operations at the shared linker seam. */
export function validateStageOperation(
  operation: unknown,
  diagnostics: RuntimeValidationDiagnostic[],
  source?: RuntimeValidationSourceLocation,
): void {
  if (!isRecord(operation))
    return
  if (operation.type === 'reading') {
    validateReadingOperation(operation, diagnostics, source)
    return
  }
  if (operation.type !== 'fx' && operation.type !== 'camera')
    return

  if (operation.type === 'fx') {
    const action = operation.action ?? 'set'
    if (action !== 'set' && action !== 'clear') {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_STAGE_FX',
        severity: 'error',
        message: 'Stage fx action must be set or clear',
        source,
      })
      return
    }
    const allowed = action === 'clear' ? fxClearKeys : fxSetKeys
    const unknownKeys = Object.keys(operation).filter(key => !allowed.has(key))
    if (unknownKeys.length) {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_STAGE_FX',
        severity: 'error',
        message: `Stage fx ${action} contains unsupported fields: ${unknownKeys.join(', ')}`,
        source,
      })
    }
    if (action === 'set' && (typeof operation.preset !== 'string' || !stageFxPresetSet.has(operation.preset))) {
      diagnostics.push({
        code: 'ADV_RUNTIME_UNKNOWN_STAGE_FX',
        severity: 'error',
        message: `Unknown stage fx preset: ${String(operation.preset)}`,
        source,
      })
    }
    if (operation.intensity !== undefined && !isFiniteInRange(operation.intensity, 0, 1)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_STAGE_FX',
        severity: 'error',
        message: 'Stage fx intensity must be a finite number between 0 and 1',
        source,
      })
    }
    if (operation.vignette !== undefined && !isFiniteInRange(operation.vignette, 0, 1)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_STAGE_FX',
        severity: 'error',
        message: 'Stage fx vignette must be a finite number between 0 and 1',
        source,
      })
    }
    if (operation.duration !== undefined && !isFiniteInRange(operation.duration, 0, 60_000)) {
      diagnostics.push({
        code: 'ADV_RUNTIME_INVALID_STAGE_FX',
        severity: 'error',
        message: 'Stage fx duration must be a finite number between 0 and 60000 milliseconds',
        source,
      })
    }
    return
  }

  const has3d = cameraThreeDKeys.some(key => operation[key] !== undefined)
  const has2d = cameraTwoDKeys.some(key => operation[key] !== undefined)
  if (has3d && !has2d)
    return
  if (has3d && has2d) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: 'Camera operation cannot mix 3D and 2D stage fields',
      source,
    })
    return
  }

  const action = operation.action ?? 'set'
  if (typeof action !== 'string' || !cameraActionSet.has(action)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: `Invalid camera action: ${String(action)}`,
      source,
    })
    return
  }

  const allowed = cameraKeysByAction[action as typeof CAMERA_ACTIONS[number]]
  const unknownKeys = Object.keys(operation).filter(key => !allowed.has(key))
  if (unknownKeys.length) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: `Camera ${action} contains unsupported fields: ${unknownKeys.join(', ')}`,
      source,
    })
  }
  if (operation.zoom !== undefined && !isFiniteInRange(operation.zoom, 0.5, 3)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: 'Camera zoom must be a finite number between 0.5 and 3',
      source,
    })
  }
  if (operation.panX !== undefined && !isFiniteInRange(operation.panX, -50, 50)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: 'Camera panX must be a finite number between -50 and 50',
      source,
    })
  }
  if (operation.panY !== undefined && !isFiniteInRange(operation.panY, -50, 50)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: 'Camera panY must be a finite number between -50 and 50',
      source,
    })
  }
  if (operation.duration !== undefined && !isFiniteInRange(operation.duration, 0, 60_000)) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: 'Camera duration must be a finite number between 0 and 60000 milliseconds',
      source,
    })
  }
  if (operation.intensity !== undefined && (typeof operation.intensity !== 'string' || !cameraShakeIntensitySet.has(operation.intensity))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: `Invalid camera shake intensity: ${String(operation.intensity)}`,
      source,
    })
  }
  if (operation.color !== undefined && (typeof operation.color !== 'string' || !cameraFlashColorSet.has(operation.color))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: `Invalid camera flash color: ${String(operation.color)}`,
      source,
    })
  }
  if (operation.easing !== undefined && (typeof operation.easing !== 'string' || !isValidCssEasing(operation.easing))) {
    diagnostics.push({
      code: 'ADV_RUNTIME_INVALID_CAMERA',
      severity: 'error',
      message: `Invalid camera easing: ${String(operation.easing)}`,
      source,
    })
  }
}
