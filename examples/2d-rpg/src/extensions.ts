export {
  createBuiltinExtensions,
  GUIDE_LIGHTS_ID,
  guideLights,
  HARBOR_COMPASS_ID,
  harborCompass,
  QUEST_TRACKER_ID,
  questTracker,
} from './extensions/builtins'
export type { BuiltinExtensionOptions } from './extensions/builtins'
export {
  instantiateCustomExtension,
  parseCustomExtensionJson,
  SAMPLE_CUSTOM_EXTENSION_JSON,
  validateCustomExtensionFile,
} from './extensions/custom-loader'
export { createExtensionHud } from './extensions/hud'
export {
  createExtensionManager,
  validateManifest,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './extensions/manager'
export type {
  ExtensionManagerOptions,
  HarborExtensionManager,
  RegisterOptions,
} from './extensions/manager'
export { createExtensionPanel } from './extensions/panel'
export {
  emptyExtensionPrefs,
  EXTENSION_STORAGE_KEY,
  readExtensionPrefs,
  writeExtensionPrefs,
} from './extensions/storage'
export type { ExtensionStorage, StoredExtensionPrefs } from './extensions/storage'
export {
  CAPABILITY_INFO,
  EXTENSION_CAPABILITIES,
  HarborPermissionError,
} from './extensions/types'
export type {
  CapabilityDescriptor,
  CustomEventCounterSpec,
  CustomExtensionSpec,
  CustomHudBadgeSpec,
  CustomMarkerSpec,
  CustomWaypointSpec,
  CustomWorldEffectSpec,
  ExtensionCapability,
  ExtensionContext,
  ExtensionErrorRecord,
  ExtensionLogger,
  ExtensionManifest,
  ExtensionMapOverlays,
  ExtensionMarker,
  ExtensionPhase,
  ExtensionRecord,
  ExtensionSource,
  ExtensionStatus,
  ExtensionWaypoint,
  HarborEvent,
  HarborEventOf,
  HarborExtension,
  HarborStateProvider,
  HarborTask,
  HudBadgeWidget,
  HudCompassWidget,
  HudListItem,
  HudListWidget,
  HudMinimapWidget,
  HudTone,
  HudWidget,
  MarkerShape,
  MinimapLandmark,
  OwnedHudWidget,
  ReadonlyHarborState,
  RenderContext,
  RenderLayer,
  ResolvedMapOverlays,
  WaypointStyle,
  WorldSize,
} from './extensions/types'
