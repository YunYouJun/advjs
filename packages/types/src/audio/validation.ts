import type { CharacterVoiceProfile, VoiceRights } from './voice'

const SENSITIVE = /^(?:api[-_]?key|access[-_]?token|token|password|secret|credentials?|authorization|signed[-_]?url)$/iu

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be an object`)
  return value as Record<string, unknown>
}

function keys(value: Record<string, unknown>, allowed: string[], label: string) {
  if (Object.keys(value).some(key => !allowed.includes(key)))
    throw new Error(`${label} has an unknown property`)
}

function text(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${label} must be a nonempty string`)
}

/** Project files use canonical BCP 47. Runtime resolution never guesses a locale. */
export function normalizeAudioLocale(value: string): string {
  if (typeof value !== 'string' || !value || value.trim() !== value || value.includes('_'))
    throw new Error('Audio locale must be a BCP 47 language tag')
  try {
    const [canonical] = Intl.getCanonicalLocales(value)
    if (!canonical)
      throw new Error('empty locale')
    return canonical
  }
  catch {
    throw new Error(`Invalid audio locale: ${value}`)
  }
}

export const normalizeLocale = normalizeAudioLocale

/** Stable JSON encoding rejects non-JSON values and sensitive authoring fields. */
export function canonicalAudioJson(value: unknown): string {
  const ancestors = new WeakSet<object>()
  function encode(input: unknown): string {
    if (input === null || typeof input === 'boolean' || typeof input === 'string') {
      if (typeof input === 'string' && /[?&](?:X-Amz-Signature|X-Amz-Credential|x-cos-signature|q-signature|signature|sig)=/iu.test(input))
        throw new Error('Signed URLs cannot be stored in audio project files')
      return JSON.stringify(input)
    }
    if (typeof input === 'number' && Number.isFinite(input))
      return JSON.stringify(input)
    if (input && typeof input === 'object') {
      if (ancestors.has(input))
        throw new Error('Audio project files cannot contain circular values')
      ancestors.add(input)
    }
    if (Array.isArray(input)) {
      const result = `[${Array.from(input, encode).join(',')}]`
      ancestors.delete(input)
      return result
    }
    if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype) {
      const result = `{${Object.keys(input).sort().map((key) => {
        if (SENSITIVE.test(key))
          throw new Error('Credentials cannot be stored in audio project files')
        return `${JSON.stringify(key)}:${encode((input as Record<string, unknown>)[key])}`
      }).join(',')}}`
      ancestors.delete(input)
      return result
    }
    throw new Error('Audio project files must contain only JSON values')
  }
  return encode(value)
}

export function validateVoiceRights(value: unknown): asserts value is VoiceRights {
  const rights = object(value, 'Voice rights')
  keys(rights, ['license', 'subject', 'consentRecord'], 'Voice rights')
  text(rights.license, 'Voice license')
  text(rights.subject, 'Voice rights subject')
  text(rights.consentRecord, 'Voice consent record')
  if (/^(?:[a-z]+:|\/|\\)/iu.test(rights.consentRecord) || rights.consentRecord.split(/[\\/]/u).includes('..'))
    throw new Error('Voice consent record must be a project-relative audit record')
}

export function validateCharacterVoiceProfile(value: unknown): asserts value is CharacterVoiceProfile {
  canonicalAudioJson(value)
  const profile = object(value, 'Character Voice Profile')
  keys(profile, ['intent', 'locales'], 'Character Voice Profile')
  const intent = object(profile.intent, 'Voice intent')
  keys(intent, ['ageImpression', 'genderExpression', 'temperament', 'speakingStyle', 'pitch', 'pace'], 'Voice intent')
  for (const field of ['ageImpression', 'genderExpression', 'speakingStyle']) {
    if (intent[field] !== undefined)
      text(intent[field], `Voice intent ${field}`)
  }
  if (intent.temperament !== undefined && (!Array.isArray(intent.temperament) || !intent.temperament.every(item => typeof item === 'string' && item.trim())))
    throw new Error('Voice temperament must be a string array')
  if (intent.pitch !== undefined && !['low', 'medium', 'high'].includes(String(intent.pitch)))
    throw new Error('Invalid Voice intent pitch')
  if (intent.pace !== undefined && !['slow', 'medium', 'fast'].includes(String(intent.pace)))
    throw new Error('Invalid Voice intent pace')
  if (profile.locales === undefined)
    return
  for (const [locale, localeInput] of Object.entries(object(profile.locales, 'Voice Profile locales'))) {
    if (normalizeAudioLocale(locale) !== locale)
      throw new Error('Voice Profile locale keys must be canonical BCP 47')
    const binding = object(localeInput, 'Voice Profile locale')
    keys(binding, ['providers'], 'Voice Profile locale')
    for (const [providerId, providerInput] of Object.entries(object(binding.providers, 'Voice Profile providers'))) {
      text(providerId, 'Voice provider ID')
      const provider = object(providerInput, 'Voice provider binding')
      keys(provider, ['voiceId', 'source', 'model', 'rights', 'projectVoiceId', 'projectVoiceVersion'], 'Voice provider binding')
      for (const field of ['projectVoiceId', 'projectVoiceVersion']) {
        if (provider[field] !== undefined)
          text(provider[field], `Voice provider ${field}`)
      }
      if ((provider.projectVoiceId === undefined) !== (provider.projectVoiceVersion === undefined))
        throw new Error('Project voice identity and version must be supplied together')
      text(provider.voiceId, 'Voice provider voiceId')
      if (provider.model !== undefined)
        text(provider.model, 'Voice provider model')
      if (!['system', 'designed', 'recorded', 'cloned'].includes(String(provider.source)))
        throw new Error('Invalid Voice provider source')
      if (provider.rights !== undefined)
        validateVoiceRights(provider.rights)
      if (provider.source === 'cloned' && provider.rights === undefined)
        throw new Error('Cloned voices require a consent record and rights metadata')
    }
  }
}
