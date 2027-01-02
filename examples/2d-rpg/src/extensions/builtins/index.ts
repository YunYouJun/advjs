import type { HarborExtension } from '../types'
import { guideLights } from './guide-lights'
import { harborCompass } from './harbor-compass'
import { questTracker } from './quest-tracker'

export { GUIDE_LIGHTS_ID, guideLights } from './guide-lights'
export { HARBOR_COMPASS_ID, harborCompass } from './harbor-compass'
export { QUEST_TRACKER_ID, questTracker } from './quest-tracker'

export interface BuiltinExtensionOptions {
  guideLightsEnabled?: boolean
}

export function createBuiltinExtensions(options: BuiltinExtensionOptions = {}): HarborExtension[] {
  return [
    guideLights(options.guideLightsEnabled ?? false),
    harborCompass(false),
    questTracker(false),
  ]
}
