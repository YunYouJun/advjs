import type { JsonObject } from './json'

export interface AdvRuntimeActivityRendererReference {
  module: string
  export?: string
}

export interface AdvRuntimePluginClientReference {
  module: string
  export?: string
  options?: JsonObject
  activities?: Record<string, AdvRuntimeActivityRendererReference>
}

export interface AdvRuntimePluginReference {
  name: string
  version: string
  client?: AdvRuntimePluginClientReference
}
