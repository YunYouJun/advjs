import type { StudioVoiceServiceOptions } from './server'
import { Buffer } from 'node:buffer'

const MAX_PROFILE_BYTES = 64 * 1024
const MAX_TOKEN_BYTES = 8192
const MAX_TIMEOUT_MS = 10_000
const UID = /^[\w.:-]{1,128}$/u

export interface OidcVoiceSessionAuthenticatorOptions {
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}
function validUid(value: unknown): value is string {
  return typeof value === 'string' && UID.test(value) && value !== '.' && value !== '..'
}
function account(value: unknown): { accountId: string } | undefined {
  if (!record(value) || !validUid(value.sub) || ['anonymous', 'anon', 'service_account'].includes(value.sub.toLowerCase())
    || value.error !== undefined || (value.user_id !== undefined && value.user_id !== value.sub)
    || (value.status !== undefined && value.status !== 'ACTIVE') || value.is_anonymous || value.isAnonymous
    || (typeof value.scope === 'string' && value.scope.split(/\s+/u).includes('anonymous'))) {
    return undefined
  }
  return { accountId: value.sub }
}

export function createOidcVoiceSessionAuthenticator(options: OidcVoiceSessionAuthenticatorOptions): StudioVoiceServiceOptions['authenticate'] {
  if (!options || Object.keys(options).some(key => !['fetch', 'timeoutMs'].includes(key))
    || (options.timeoutMs !== undefined && (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > MAX_TIMEOUT_MS))) {
    throw new Error('ADV_AUDIO_OIDC_AUTH_CONFIG_INVALID')
  }
  const url = new URL('https://auth.yunle.fun/api/auth/oauth2/userinfo')
  const fetcher = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? MAX_TIMEOUT_MS
  return async (accessToken: string) => {
    if (typeof accessToken !== 'string' || !accessToken.length || accessToken.length > MAX_TOKEN_BYTES || !/^[\w.~+/-]+=*$/u.test(accessToken))
      return undefined
    let response: Response | undefined
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      response = await fetcher(url, { method: 'GET', headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' }, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
      if (response.status !== 200 || response.redirected || (response.url && response.url !== url.href)
        || response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        return undefined
      }
      const declared = response.headers.get('content-length')
      if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > MAX_PROFILE_BYTES))
        return undefined
      reader = response.body?.getReader()
      if (!reader)
        return undefined
      const chunks: Uint8Array[] = []
      let total = 0
      while (true) {
        const chunk = await reader.read()
        if (chunk.done)
          break
        total += chunk.value.byteLength
        if (total > MAX_PROFILE_BYTES)
          return undefined
        chunks.push(chunk.value)
      }
      const bytes = Buffer.concat(chunks, total)
      return account(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
    }
    catch {
      // Never log a supplier exception: it may contain an access token or PII.
      return undefined
    }
    finally {
      if (reader)
        await reader.cancel().catch(() => {})
      else
        await response?.body?.cancel().catch(() => {})
    }
  }
}
