import { describe, expect, it } from 'vitest'
import {
  AGENT_CAPABILITY_IDS,
  AGENT_TEXT_DELTA_OFFSET_UNIT,
  AUTHORING_MODES,
  getAuthoringMode,
  getAuthoringModeForCapability,
  isAuthoringMode,
  listAuthoringModes,
  listAvailableAuthoringModes,
  resolveAuthoringModeCapability,
} from '../src'

describe('authoring mode controlled mapping', () => {
  it('defines the six product-level modes and keeps direct model fallback disabled on every mode', () => {
    expect(AUTHORING_MODES).toEqual([
      'plan',
      'write',
      'character',
      'art-brief',
      'voice-brief',
      'revise',
    ])
    expect(AGENT_TEXT_DELTA_OFFSET_UNIT).toBe('utf16-code-unit')
    for (const meta of listAuthoringModes()) {
      expect(meta.directModelFallbackAllowed).toBe(false)
      expect(isAuthoringMode(meta.id)).toBe(true)
      expect(getAuthoringMode(meta.id)).toEqual(meta)
    }
    expect(isAuthoringMode('director')).toBe(false)
    expect(getAuthoringMode('director')).toBeUndefined()
  })

  it('maps every existing Managed v2 capability to a registered mode without breaking compatibility', () => {
    expect(AGENT_CAPABILITY_IDS).toEqual([
      'generate-outline',
      'generate-chapter-draft',
      'suggest-plot',
      'simulate-roleplay',
      'check-consistency',
    ])
    for (const capability of AGENT_CAPABILITY_IDS) {
      const mode = getAuthoringModeForCapability(capability)
      const resolution = resolveAuthoringModeCapability(mode, { capability })
      expect(resolution).toMatchObject({
        ok: true,
        mode,
        capability,
        directModelFallbackAllowed: false,
      })
    }
  })

  it('keeps unregistered modes closed and refuses automatic fallback', () => {
    for (const unregisteredMode of ['art-brief', 'voice-brief'] as const) {
      const meta = getAuthoringMode(unregisteredMode)
      expect(meta?.serverRegistered).toBe(false)
      expect(meta?.capabilities).toEqual([])
      expect(resolveAuthoringModeCapability(unregisteredMode)).toMatchObject({
        ok: false,
        mode: unregisteredMode,
        reason: 'mode_unregistered',
        directModelFallbackAllowed: false,
      })
    }
    const status = listAvailableAuthoringModes()
    expect(status.find(item => item.mode === 'art-brief')).toMatchObject({
      available: false,
      availability: 'unregistered',
      availableCapabilities: [],
      directModelFallbackAllowed: false,
    })
    expect(status.find(item => item.mode === 'voice-brief')).toMatchObject({
      available: false,
      availability: 'unregistered',
      availableCapabilities: [],
      directModelFallbackAllowed: false,
    })
  })

  it('rejects cross-mode capabilities and capabilities disabled on the server', () => {
    expect(resolveAuthoringModeCapability('write', { capability: 'generate-outline' })).toMatchObject({
      ok: false,
      mode: 'write',
      reason: 'capability_not_allowed',
      capability: 'generate-outline',
      directModelFallbackAllowed: false,
    })
    expect(resolveAuthoringModeCapability('plan', {
      capability: 'suggest-plot',
      serverCapabilities: ['generate-outline'],
    })).toMatchObject({
      ok: false,
      mode: 'plan',
      reason: 'capability_unregistered',
      capability: 'suggest-plot',
      directModelFallbackAllowed: false,
    })
    expect(listAvailableAuthoringModes(['generate-outline']).find(item => item.mode === 'write')).toMatchObject({
      available: false,
      availability: 'disabled',
      availableCapabilities: [],
      directModelFallbackAllowed: false,
    })
    expect(listAvailableAuthoringModes(['generate-outline']).find(item => item.mode === 'plan')).toMatchObject({
      available: true,
      availability: 'available',
      availableCapabilities: ['generate-outline'],
      defaultCapability: 'generate-outline',
      directModelFallbackAllowed: false,
    })
    expect(listAvailableAuthoringModes(['suggest-plot']).find(item => item.mode === 'plan')).toMatchObject({
      available: true,
      availability: 'available',
      availableCapabilities: ['suggest-plot'],
      defaultCapability: 'suggest-plot',
      directModelFallbackAllowed: false,
    })
    expect(resolveAuthoringModeCapability('plan', {
      serverCapabilities: ['suggest-plot'],
    })).toMatchObject({
      ok: true,
      mode: 'plan',
      capability: 'suggest-plot',
      directModelFallbackAllowed: false,
    })
    expect(resolveAuthoringModeCapability('plan', {
      serverCapabilities: [],
    })).toMatchObject({
      ok: false,
      mode: 'plan',
      reason: 'capability_unregistered',
      directModelFallbackAllowed: false,
    })
  })
})
