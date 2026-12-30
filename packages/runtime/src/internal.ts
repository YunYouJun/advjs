/** Internal runtime helpers shared with @advjs/core; not a stable external API. */
export { isRuntimeIdentifier, parseRuntimeTarget } from './address'
export type { RuntimeTargetParseResult, RuntimeTargetReference } from './address'
export { validateAudioOperation } from './audio-validation'
export { isHistoryValue, isRouteList, TIMELINE_INTERVAL } from './history'
export { cloneJsonData } from './json'
export { STAGE_FX_PRESETS, validateStageOperation } from './stage-validation'
export type { RuntimeValidationDiagnostic, RuntimeValidationSourceLocation } from './validation-types'
