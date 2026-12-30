import type {
  AdvRuntimeActivityRendererReference,
  AdvRuntimePluginClientReference,
  AdvRuntimePluginReference,
} from '@advjs/runtime'
import type { ResolvedAdvOptions } from './options'

export type {
  AdvRuntimeActivityRendererReference,
  AdvRuntimePluginClientReference,
  AdvRuntimePluginReference,
}

/**
 * official: @advjs/plugin-
 * third: advjs-plugin-
 */
export interface AdvPlugin {
  name: string
  optionsResolved?: (options: ResolvedAdvOptions) => Promise<void> | void
}

/**
 * resolved with package.json
 */
export interface ResolvedAdvPlugin extends AdvPlugin {
  /**
   * root path of the plugin
   */
  root: string
  pkg: Record<string, any>
}
