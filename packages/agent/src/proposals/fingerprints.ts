import type { AdvProjectFileMap } from '@advjs/types'
import { computeCanonicalProjectRevision } from '@advjs/core/project'

export type AgentRevisionScheme = 'canonical-v1' | 'legacy-all-files-v1'

/**
 * Identity scope bound to a task, candidate, review, and commit.
 * Prevents cross-project reuse when two projects share identical file bytes.
 */
export interface AgentWorkspaceIdentity {
  accountId?: string
  applicationId?: string
  projectId: string
  workspaceId?: string
  taskId?: string
  generation?: number
}

export { computeCanonicalProjectRevision }

const textEncoder = new TextEncoder()

function normalizeForCanonicalJson(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string')
    return value
  if (value === undefined)
    return undefined
  if (typeof value !== 'object')
    throw new TypeError(`Cannot canonicalize value of type ${typeof value}`)
  if (seen.has(value))
    throw new TypeError('Cannot canonicalize circular structure')
  seen.add(value)
  try {
    if (Array.isArray(value))
      return value.map(item => normalizeForCanonicalJson(item, seen) ?? null)
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) {
      if (typeof (value as { toJSON?: unknown }).toJSON === 'function')
        return normalizeForCanonicalJson((value as { toJSON: () => unknown }).toJSON(), seen)
      throw new TypeError('Cannot canonicalize non-plain object')
    }
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)) {
      const normalized = normalizeForCanonicalJson((value as Record<string, unknown>)[key], seen)
      if (normalized !== undefined)
        sorted[key] = normalized
    }
    return sorted
  }
  finally {
    seen.delete(value)
  }
}

/** Deterministic JSON serialization with recursively sorted object keys. */
export function canonicalJsonStringify(value: unknown): string {
  const normalized = normalizeForCanonicalJson(value, new WeakSet())
  return JSON.stringify(normalized ?? null)
}

async function sha256Hex(material: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(material))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** SHA-256 fingerprint for idempotency keys and operation intents. */
export async function computeRequestFingerprint(payload: unknown): Promise<string> {
  return `sha256:${await sha256Hex(canonicalJsonStringify(payload))}`
}

/** SHA-256 fingerprint for the exact context file slice sent to a model. */
export async function computeContextFingerprint(files: Readonly<AdvProjectFileMap>): Promise<string> {
  const sortedEntries = Object.keys(files)
    .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
    .map(path => [path, files[path]] as const)
  return `sha256:${await sha256Hex(JSON.stringify(sortedEntries))}`
}

/** SHA-256 fingerprint for an immutable candidate payload. */
export async function computeCandidateFingerprint(candidate: unknown): Promise<string> {
  return `sha256:${await sha256Hex(canonicalJsonStringify(candidate))}`
}
