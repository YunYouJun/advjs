import type { RuntimeChapter, RuntimeProgram } from '@advjs/runtime'

// Sort JSON object keys once. JSON.stringify handles numeric property order,
// array holes and omitted undefined values without an extra JSON round trip.
function sortJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object')
    return value
  if (Array.isArray(value))
    return value.map(sortJson)

  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = Object.hasOwn(record, '__proto__') ? Object.create(null) : {}
  for (const key of Object.keys(record).sort())
    sorted[key] = sortJson(record[key])
  return sorted
}

async function digest(canonical: string): Promise<string> {
  const bytes = new TextEncoder().encode(canonical)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(
    new Uint8Array(digest),
    byte => byte.toString(16).padStart(2, '0'),
  ).join('')
}

export function hashRuntimeProgram(program: Omit<RuntimeProgram, 'hash'>): Promise<string> {
  return digest(JSON.stringify(sortJson(program)))
}

// Keep JSON's ordering of array-index keys even when chapter IDs are numeric.
// The encoded values are produced locally by JSON.stringify, never by callers.
function encodeRecord<T extends object>(record: T, encode: (key: keyof T) => string | undefined) {
  const fields: Record<string, string> = Object.create(null)
  for (const key of Object.keys(record).sort()) {
    const json = encode(key as keyof T)
    if (json !== undefined)
      fields[key] = `${JSON.stringify(key)}:${json}`
  }
  return `{${Object.values(fields).join(',')}}`
}

interface ChapterEncoding {
  raw: string
  canonical: string
}

/**
 * Reuse the canonical bytes only after checking the entire linked chapter.
 * A target can change even when the chapter's own source has not changed.
 */
export function createProgramHasher(): typeof hashRuntimeProgram {
  let previous = new Map<string, ChapterEncoding>()
  return (program) => {
    const current = new Map<string, ChapterEncoding>()
    const encodeChapter = (chapter: RuntimeChapter) => {
      const raw = JSON.stringify(chapter)
      const cached = previous.get(chapter.id)
      const entry = cached?.raw === raw ? cached : { raw, canonical: JSON.stringify(sortJson(chapter)) }
      current.set(chapter.id, entry)
      return entry.canonical
    }
    const canonical = encodeRecord(program, key => key === 'chapters'
      ? encodeRecord(program.chapters, id => encodeChapter(program.chapters[id]))
      : JSON.stringify(sortJson(program[key])))
    previous = current
    return digest(canonical)
  }
}
