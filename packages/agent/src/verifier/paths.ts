export const DEFAULT_VERIFIER_ROOT = 'adv'
export const MAX_VERIFIER_PATH_LENGTH = 512

const CONTROL_CHAR_RE = /\p{Cc}/u
const WINDOWS_DRIVE_RE = /^[a-z]:/iu
const UNSAFE_SEGMENT_RE = /[\p{Cc}\\/]/u
const ROOT_READ_FILES = new Set([
  'adv.config.json',
  'game.config.json',
  'assets.json',
  'README.md',
  'ASSETS.md',
  'LICENSE.md',
])
const ROOT_WRITE_FILES = new Set([
  'adv.config.json',
  'game.config.json',
  'assets.json',
])
const WRITABLE_ROOT_FILES = new Set([
  'world.md',
  'outline.md',
  'assets.json',
  'game.config.json',
  'glossary.md',
  'settings/game.json',
])
const WRITABLE_ROOT_DIRS = new Set([
  'characters',
  'chapters',
  'scenes',
  'locations',
  'audio',
  'flows',
  'assets',
])
const ALLOWED_EXTENSION_RE = /\.(?:md|json)$/

function isSafeRelativeSegments(path: string): string[] | undefined {
  if (typeof path !== 'string'
    || !path
    || path.length > MAX_VERIFIER_PATH_LENGTH
    || path.startsWith('/')
    || path.endsWith('/')
    || path.includes('\\')
    || WINDOWS_DRIVE_RE.test(path)
    || CONTROL_CHAR_RE.test(path)) {
    return undefined
  }
  const segments = path.split('/')
  if (segments.some(segment => !segment || !segment.trim() || segment === '.' || segment === '..' || UNSAFE_SEGMENT_RE.test(segment)))
    return undefined
  return segments
}

function normalizeConfiguredRoot(rawRoot: string): string | undefined {
  if (!rawRoot || rawRoot.length > MAX_VERIFIER_PATH_LENGTH || rawRoot.includes('\\') || CONTROL_CHAR_RE.test(rawRoot))
    return undefined
  if (rawRoot.startsWith('/') || WINDOWS_DRIVE_RE.test(rawRoot))
    return undefined
  const segments: string[] = []
  for (const segment of rawRoot.split('/')) {
    if (!segment || segment === '.')
      continue
    if (!segment.trim() || segment === '..' || UNSAFE_SEGMENT_RE.test(segment))
      return undefined
    segments.push(segment)
  }
  if (segments.length === 0)
    return undefined
  const normalized = segments.join('/')
  return normalized.length <= MAX_VERIFIER_PATH_LENGTH ? normalized : undefined
}

/**
 * Derive the normalized project root from validated `adv.config.json`, falling
 * back to `'adv'` just like `resolveCompiledProjectRoot` in `@advjs/core` so
 * malformed configs surface as compiler diagnostics instead of crashing early.
 */
export function resolveVerifierProjectRoot(files: Readonly<Record<string, string>>): string {
  const rawConfig = Object.hasOwn(files, 'adv.config.json') ? files['adv.config.json'] : undefined
  if (typeof rawConfig !== 'string')
    return DEFAULT_VERIFIER_ROOT
  try {
    const parsed: unknown = JSON.parse(rawConfig)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return DEFAULT_VERIFIER_ROOT
    const root = (parsed as Record<string, unknown>).root
    if (typeof root !== 'string')
      return DEFAULT_VERIFIER_ROOT
    return normalizeConfiguredRoot(root) ?? DEFAULT_VERIFIER_ROOT
  }
  catch {
    return DEFAULT_VERIFIER_ROOT
  }
}

/** Check whether a path is a safe, readable project path for the active root. */
export function isSafeVerifierReadPath(path: string, root = DEFAULT_VERIFIER_ROOT): boolean {
  const segments = isSafeRelativeSegments(path)
  if (!segments)
    return false
  if (segments.length === 1)
    return ROOT_READ_FILES.has(segments[0]!)
  const normalizedRoot = normalizeConfiguredRoot(root) ?? DEFAULT_VERIFIER_ROOT
  if (!path.startsWith(`${normalizedRoot}/`))
    return false
  const relative = path.slice(normalizedRoot.length + 1)
  return Boolean(relative) && ALLOWED_EXTENSION_RE.test(relative)
}

/**
 * Check whether a persisted report path is structurally safe without requiring
 * `adv.config.json` in scope. Allows root-level configs/docs and custom project
 * roots while rejecting traversal, unsafe segments, and disallowed extensions.
 */
export function isSafeVerifierReportPath(path: string): boolean {
  const segments = isSafeRelativeSegments(path)
  if (!segments)
    return false
  if (segments.length === 1)
    return ROOT_READ_FILES.has(segments[0]!)
  return ALLOWED_EXTENSION_RE.test(segments.at(-1)!)
}

/** Check whether a path is writable by candidate overlays under the baseline root. */
export function isSafeVerifierWritePath(path: string, root = DEFAULT_VERIFIER_ROOT): boolean {
  const segments = isSafeRelativeSegments(path)
  if (!segments)
    return false
  if (segments.length === 1)
    return ROOT_WRITE_FILES.has(segments[0]!)
  const normalizedRoot = normalizeConfiguredRoot(root) ?? DEFAULT_VERIFIER_ROOT
  if (!path.startsWith(`${normalizedRoot}/`))
    return false
  const relative = path.slice(normalizedRoot.length + 1)
  if (WRITABLE_ROOT_FILES.has(relative))
    return true
  const slashIndex = relative.indexOf('/')
  if (slashIndex === -1)
    return false
  const topDir = relative.slice(0, slashIndex)
  return WRITABLE_ROOT_DIRS.has(topDir) && ALLOWED_EXTENSION_RE.test(relative)
}

/** Validate portable read-only project paths for the configured root. */
export function assertVerifierReadPath(path: string, root = DEFAULT_VERIFIER_ROOT): void {
  if (!isSafeVerifierReadPath(path, root))
    throw new TypeError(`Unsupported verifier source path: ${path}`)
}

/** Validate a persisted report source path across standard and custom project roots. */
export function assertSafeVerifierReportPath(path: string): void {
  if (!isSafeVerifierReportPath(path))
    throw new TypeError(`Unsupported verifier source path: ${path}`)
}

/** Validate editable candidate overlay paths; documentation remains read-only. */
export function assertVerifierWritePath(path: string, root = DEFAULT_VERIFIER_ROOT): void {
  if (!isSafeVerifierWritePath(path, root))
    throw new TypeError(`Unsupported verifier write path: ${path}`)
}

/** Sanitize an untrusted compiler diagnostic path strictly for display text. */
export function sanitizeVerifierDisplayPath(path: string): string | undefined {
  const cleaned = path.replace(/\p{Cc}/gu, '').trim().slice(0, MAX_VERIFIER_PATH_LENGTH)
  return cleaned || undefined
}
