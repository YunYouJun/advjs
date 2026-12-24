import type { AgentCapabilityId } from '../core/contracts'
import { AGENT_CAPABILITY_IDS } from '../core/contracts'
import { AGENT_CAPABILITY_META } from './catalog'

/**
 * Product-level interaction modes for the single primary authoring agent.
 * Modes select context slices, guidance, and allowed capabilities without
 * creating separate agent identities or server-side DAG schedules.
 */
export const AUTHORING_MODES = [
  'plan',
  'write',
  'character',
  'art-brief',
  'voice-brief',
  'revise',
] as const

export type AuthoringMode = typeof AUTHORING_MODES[number]

export type AuthoringModeAvailability = 'available' | 'unregistered' | 'disabled'

export type AuthoringModeOutputDomain = 'story' | 'character' | 'media-brief' | 'review'

export interface AuthoringModeMeta {
  id: AuthoringMode
  name: string
  description: string
  /** Existing Managed v2 capabilities authorized for this mode. Empty when unregistered. */
  capabilities: readonly AgentCapabilityId[]
  /** Default Managed v2 capability used when the caller does not pick one explicitly. */
  defaultCapability?: AgentCapabilityId
  /** True only when at least one backing capability is registered in the Managed v2 catalog. */
  serverRegistered: boolean
  /** Unregistered or disabled modes must never fall back to direct client model calls. */
  directModelFallbackAllowed: false
  expectedOutput: AuthoringModeOutputDomain
}

export const AUTHORING_MODE_META: Readonly<Record<AuthoringMode, AuthoringModeMeta>> = Object.freeze({
  'plan': {
    id: 'plan',
    name: 'Plan Story',
    description: 'Generate outlines or explore plot branches using registered Managed v2 planning capabilities.',
    capabilities: Object.freeze(['generate-outline', 'suggest-plot'] as const),
    defaultCapability: 'generate-outline',
    serverRegistered: true,
    directModelFallbackAllowed: false,
    expectedOutput: 'story',
  },
  'write': {
    id: 'write',
    name: 'Draft Chapter',
    description: 'Draft AdvScript chapter content through the registered Managed v2 drafting capability.',
    capabilities: Object.freeze(['generate-chapter-draft'] as const),
    defaultCapability: 'generate-chapter-draft',
    serverRegistered: true,
    directModelFallbackAllowed: false,
    expectedOutput: 'story',
  },
  'character': {
    id: 'character',
    name: 'Explore Character',
    description: 'Explore character voices via registered roleplay simulation. Dedicated character-sheet generation is not yet registered.',
    capabilities: Object.freeze(['simulate-roleplay'] as const),
    defaultCapability: 'simulate-roleplay',
    serverRegistered: true,
    directModelFallbackAllowed: false,
    expectedOutput: 'character',
  },
  'art-brief': {
    id: 'art-brief',
    name: 'Art Brief',
    description: 'Not yet registered in Managed v2. Use manual image import until a server capability is enabled.',
    capabilities: Object.freeze([] as const),
    serverRegistered: false,
    directModelFallbackAllowed: false,
    expectedOutput: 'media-brief',
  },
  'voice-brief': {
    id: 'voice-brief',
    name: 'Voice Brief',
    description: 'Not yet registered in Managed v2. Use manual audio import until a server capability is enabled.',
    capabilities: Object.freeze([] as const),
    serverRegistered: false,
    directModelFallbackAllowed: false,
    expectedOutput: 'media-brief',
  },
  'revise': {
    id: 'revise',
    name: 'Review & Revise',
    description: 'Audit chapter continuity via the registered Managed v2 consistency check. Targeted line-edit generation is not yet registered.',
    capabilities: Object.freeze(['check-consistency'] as const),
    defaultCapability: 'check-consistency',
    serverRegistered: true,
    directModelFallbackAllowed: false,
    expectedOutput: 'review',
  },
})

const CAPABILITY_TO_MODE: Readonly<Record<AgentCapabilityId, AuthoringMode>> = Object.freeze({
  'generate-outline': 'plan',
  'suggest-plot': 'plan',
  'generate-chapter-draft': 'write',
  'simulate-roleplay': 'character',
  'check-consistency': 'revise',
})

const AUTHORING_MODE_SET = new Set<string>(AUTHORING_MODES)
const LOCAL_CAPABILITY_SET = new Set<string>(AGENT_CAPABILITY_IDS)

export interface AuthoringModeStatus {
  mode: AuthoringMode
  meta: AuthoringModeMeta
  available: boolean
  availability: AuthoringModeAvailability
  availableCapabilities: readonly AgentCapabilityId[]
  defaultCapability?: AgentCapabilityId
  directModelFallbackAllowed: false
}

export type AuthoringModeResolution
  = | {
    ok: true
    mode: AuthoringMode
    capability: AgentCapabilityId
    streaming: boolean
    directModelFallbackAllowed: false
  }
  | {
    ok: false
    mode: AuthoringMode | string
    reason: 'mode_unregistered' | 'capability_not_allowed' | 'capability_unregistered'
    capability?: string
    message: string
    directModelFallbackAllowed: false
  }

export function isAuthoringMode(value: string): value is AuthoringMode {
  return AUTHORING_MODE_SET.has(value)
}

export function listAuthoringModes(): AuthoringModeMeta[] {
  return AUTHORING_MODES.map(mode => AUTHORING_MODE_META[mode])
}

export function getAuthoringMode(mode: string): AuthoringModeMeta | undefined {
  return isAuthoringMode(mode) ? AUTHORING_MODE_META[mode] : undefined
}

export function getAuthoringModeForCapability(capability: AgentCapabilityId): AuthoringMode {
  return CAPABILITY_TO_MODE[capability]
}

function resolveDefaultAvailableCapability(
  meta: AuthoringModeMeta,
  availableCapabilities: readonly AgentCapabilityId[],
): AgentCapabilityId | undefined {
  if (meta.defaultCapability && availableCapabilities.includes(meta.defaultCapability))
    return meta.defaultCapability
  return availableCapabilities[0]
}

export function listAvailableAuthoringModes(
  serverCapabilities?: readonly string[],
): AuthoringModeStatus[] {
  const registered = serverCapabilities ? new Set(serverCapabilities) : LOCAL_CAPABILITY_SET
  return AUTHORING_MODES.map((mode) => {
    const meta = AUTHORING_MODE_META[mode]
    if (!meta.serverRegistered || meta.capabilities.length === 0) {
      return {
        mode,
        meta,
        available: false,
        availability: 'unregistered' as const,
        availableCapabilities: [],
        directModelFallbackAllowed: false as const,
      }
    }
    const availableCapabilities = meta.capabilities.filter(capability =>
      LOCAL_CAPABILITY_SET.has(capability) && registered.has(capability),
    )
    const available = availableCapabilities.length > 0
    const defaultCapability = resolveDefaultAvailableCapability(meta, availableCapabilities)
    return {
      mode,
      meta,
      available,
      availability: available ? 'available' as const : 'disabled' as const,
      availableCapabilities,
      ...(defaultCapability ? { defaultCapability } : {}),
      directModelFallbackAllowed: false as const,
    }
  })
}

/**
 * Resolves a product-level AuthoringMode to a single registered Managed v2 capability.
 * Fails closed for unregistered modes, disallowed cross-mode capabilities, and capabilities
 * not advertised by the server; never enables direct client-side model fallback.
 */
export function resolveAuthoringModeCapability(
  mode: AuthoringMode,
  options: {
    capability?: string
    serverCapabilities?: readonly string[]
  } = {},
): AuthoringModeResolution {
  const meta = getAuthoringMode(mode)
  if (!meta) {
    return {
      ok: false,
      mode,
      reason: 'mode_unregistered',
      message: `Authoring mode "${String(mode)}" is not registered.`,
      directModelFallbackAllowed: false,
    }
  }
  if (!meta.serverRegistered || meta.capabilities.length === 0 || !meta.defaultCapability) {
    return {
      ok: false,
      mode,
      reason: 'mode_unregistered',
      message: `Authoring mode "${mode}" is not registered on Managed v2 and cannot fall back to a direct model call.`,
      directModelFallbackAllowed: false,
    }
  }

  const registered = options.serverCapabilities ? new Set(options.serverCapabilities) : LOCAL_CAPABILITY_SET
  const availableCapabilities = meta.capabilities.filter(capability =>
    LOCAL_CAPABILITY_SET.has(capability) && registered.has(capability),
  )
  const target = options.capability ?? resolveDefaultAvailableCapability(meta, availableCapabilities)
  if (!target) {
    return {
      ok: false,
      mode,
      reason: 'capability_unregistered',
      capability: meta.defaultCapability,
      message: `No capability for authoring mode "${mode}" is enabled on Managed v2 and cannot fall back to a direct model call.`,
      directModelFallbackAllowed: false,
    }
  }
  if (!meta.capabilities.includes(target as AgentCapabilityId)) {
    return {
      ok: false,
      mode,
      reason: 'capability_not_allowed',
      capability: target,
      message: `Capability "${target}" is not permitted under authoring mode "${mode}".`,
      directModelFallbackAllowed: false,
    }
  }

  if (!LOCAL_CAPABILITY_SET.has(target) || !registered.has(target)) {
    return {
      ok: false,
      mode,
      reason: 'capability_unregistered',
      capability: target,
      message: `Capability "${target}" is not enabled on Managed v2 and cannot fall back to a direct model call.`,
      directModelFallbackAllowed: false,
    }
  }

  const capability = target as AgentCapabilityId
  return {
    ok: true,
    mode,
    capability,
    streaming: AGENT_CAPABILITY_META[capability].streaming,
    directModelFallbackAllowed: false,
  }
}
