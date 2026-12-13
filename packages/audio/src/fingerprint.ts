import type { JsonObject, JsonValue } from '@advjs/types'
import { canonicalAudioJson } from '@advjs/types'
import { normalizeAudioLocale } from './locale'

export { canonicalAudioJson }

export async function audioFingerprint(value: JsonValue | unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalAudioJson(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export interface VoiceFingerprintInput {
  spokenText: string
  locale: string
  speakerId: string
  providerId: string
  voiceId: string
  model: string
  voiceProfileRevision: string
  pronunciationRevision?: string
  parameters?: JsonObject
}

export async function voiceInputFingerprint(input: VoiceFingerprintInput): Promise<string> {
  return await audioFingerprint({ ...input, spokenText: input.spokenText.normalize('NFC'), locale: normalizeAudioLocale(input.locale), parameters: input.parameters ?? {} })
}
