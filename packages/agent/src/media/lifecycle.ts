import type { AdvProjectDiagnostic } from '@advjs/types'
import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { JointHostCapability } from './authority'
import type {
  AuthoringMediaCandidate,
  MediaAdoptionReceipt,
  MediaDimensions,
  MediaFileChange,
  MediaLifecycleErrorCode,
  MediaOriginKind,
  MediaRights,
  MediaTarget,
  MediaVerificationSource,
} from './contracts'
import { compileProject } from '@advjs/core/project'
import {
  canonicalAudioJson,
  normalizeAudioLocale,
  validateCharacterVoiceProfile,
  validateVoiceRights,
} from '@advjs/types'
import { computeCandidateFingerprint, computeCanonicalProjectRevision } from '../proposals/fingerprints'
import { computeAgentProjectRevision } from '../proposals/review'
import { isSafeVerifierReadPath, isSafeVerifierWritePath } from '../verifier/paths'
import { assertJointAuthority, JOINT_HOST_CAPABILITIES } from './authority'
import {
  AUDIO_ASSET_ID_RE,
  AUDIO_LINE_ID_RE,
  AUDIO_TAKE_ID_RE,
  boundedCanonicalJson,
  deepFreezeMedia,
  MEDIA_HARD_LIMITS,
  MEDIA_IMAGE_MIME_TYPES,
  MEDIA_MUSIC_MIME_TYPES,
  MEDIA_ORIGIN_KINDS,
  MEDIA_SCHEMA_VERSION,
  MEDIA_VERIFICATION_SOURCES,
  MEDIA_VOICE_MIME_TYPES,
  MediaLifecycleError,
  MUSIC_USAGE_KINDS,
  normalizeStrictMediaRoot,
  parseMediaCandidateEvidence,
  parseMediaRights,
  readMember,
  readNonEmptyString,
  readOwnDataProperty,
  readPlainArray,
  readPlainRecord,
  readPositiveInt,
  readSafeMediaPath,
  SHA256_HEX_RE,
  VOICE_SPEAKER_SLUG_RE,
} from './contracts'

export interface PrepareAuthoringMediaCandidateInput {
  readonly id?: string
  readonly workspaceId?: string
  readonly project: {
    readonly id: string
    readonly revision?: string
    readonly revisionScheme?: AgentRevisionScheme
    readonly files: Readonly<Record<string, string>>
  }
  readonly origin: {
    readonly kind: MediaOriginKind
    readonly jobId?: string
    readonly verification?: MediaVerificationSource
  }
  readonly target: MediaTarget
  readonly writes: Readonly<Record<string, string>>
  readonly reason: string
  readonly dimensions?: MediaDimensions
  readonly durationSec?: number
  readonly capability?: string
  readonly allowedCapabilities?: readonly string[]
  readonly hostCapabilities: readonly JointHostCapability[]
}

export interface MediaReuseOptions {
  readonly expectedProjectId: string
  readonly workspaceId?: string
  readonly receipt?: MediaAdoptionReceipt
}

export interface MediaUndoOptions {
  readonly expectedProjectId: string
  readonly workspaceId?: string
  readonly receipt: MediaAdoptionReceipt
  readonly hostCapabilities: readonly JointHostCapability[]
}

export type MediaCandidateReuseResult
  = | { readonly status: 'reusable' }
    | { readonly status: 'already_adopted' }
    | { readonly status: 'stale', readonly changedDependencies: readonly string[] }

export interface MediaCandidateUndoPlan {
  readonly changes: readonly MediaFileChange[]
  /** Binary media files are preserved unconditionally on undo. */
  readonly preservedMediaPaths: readonly string[]
}

const ASSET_KEYS = Object.freeze([
  'id',
  'type',
  'kind',
  'path',
  'sha256',
  'bytes',
  'mimeType',
  'width',
  'height',
  'duration',
  'characterId',
  'expression',
  'sceneId',
  'state',
  'source',
  'labels',
  'license',
  'title',
  'alt',
  'music',
] as const)
const VOICE_TAKE_KEYS = Object.freeze([
  'id',
  'assetId',
  'sha256',
  'providerId',
  'voiceId',
  'model',
  'modelRevision',
  'voiceProfileRevision',
  'inputFingerprint',
  'pronunciationRevision',
  'spokenText',
  'createdAt',
  'source',
  'rights',
  'parameters',
  'projectVoiceId',
  'projectVoiceVersion',
  'alignment',
] as const)
const VOICE_TAKE_SOURCES = Object.freeze(['system', 'designed', 'recorded', 'cloned'] as const)
const MANUAL_VOICE_SOURCES = new Set<string>(['system', 'recorded'])
const UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const textEncoder = new TextEncoder()

async function sha256Hex(material: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(material))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function parseJsonObject(content: string, label: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_catalog', `Malformed JSON in ${label}`, { cause })
  }
  const record = readPlainRecord(parsed, label)
  boundedCanonicalJson(record)
  return record
}

function parseRawJson(content: string, label: string): unknown {
  try {
    return JSON.parse(content)
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_catalog', `Malformed JSON in ${label}`, { cause })
  }
}

function sameCanonical(left: unknown, right: unknown): boolean {
  return boundedCanonicalJson(left) === boundedCanonicalJson(right)
}

function boundedClone<T>(value: T): T {
  const serialized = boundedCanonicalJson(value)
  return JSON.parse(serialized) as T
}

function omitKeys(source: Record<string, unknown>, omitted: readonly string[]): Record<string, unknown> {
  const result: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(source)) {
    if (!omitted.includes(key))
      result[key] = source[key]
  }
  return result
}

function toPlainObjectTree(value: unknown): unknown {
  if (value === null || typeof value !== 'object')
    return value
  if (Array.isArray(value))
    return value.map(toPlainObjectTree)
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>))
    out[key] = toPlainObjectTree((value as Record<string, unknown>)[key])
  return out
}

function snapshotFileMap(value: unknown, label: string, maxFiles: number, maxTotalBytes: number): Record<string, string> {
  const raw = readPlainRecord(value, label)
  const keys = Object.keys(raw).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  if (keys.length > maxFiles)
    throw new MediaLifecycleError('invalid_input', `${label} exceeds max file count (${maxFiles})`)
  const files: Record<string, string> = Object.create(null)
  let totalBytes = 0
  for (const path of keys) {
    if (PROTOTYPE_KEYS.has(path) || path.split('/').some(seg => PROTOTYPE_KEYS.has(seg)))
      throw new MediaLifecycleError('invalid_input', `Unsafe file map key in ${label}: ${path}`)
    const content = raw[path]
    if (typeof content !== 'string')
      throw new MediaLifecycleError('invalid_input', `${label}[${path}] must be a string`)
    totalBytes += textEncoder.encode(content).byteLength
    if (totalBytes > maxTotalBytes)
      throw new MediaLifecycleError('invalid_input', `${label} exceeds max byte budget (${maxTotalBytes})`)
    files[path] = content
  }
  return files
}

function catalogPathForRoot(root: string): string {
  return `${root}/assets.json`
}

function voiceLedgerPathForRoot(root: string): string {
  return `${root}/audio/voice-ledger.json`
}

function voiceProfilesPathForRoot(root: string): string {
  return `${root}/audio/voice-profiles.json`
}

function pronunciationPathForRoot(root: string): string {
  return `${root}/audio/pronunciation.json`
}

function validateUtcIso(value: unknown, label: string): string {
  const createdAt = readNonEmptyString(value, label, 64)
  if (!UTC_ISO_RE.test(createdAt)
    || !Number.isFinite(Date.parse(createdAt))
    || new Date(createdAt).toISOString().slice(0, 10) !== createdAt.slice(0, 10)) {
    throw new MediaLifecycleError('invalid_voice', `${label} must be a valid UTC ISO timestamp`)
  }
  return createdAt
}

function validateSpeakerSlug(value: unknown, label: string): string {
  const speakerId = readNonEmptyString(value, label, 64)
  if (!VOICE_SPEAKER_SLUG_RE.test(speakerId) || speakerId === '.' || speakerId === '..')
    throw new MediaLifecycleError('invalid_voice', `${label} must be a stable lowercase ASCII character ID or narrator`)
  return speakerId
}

function isCanonicalLocale(locale: string): boolean {
  if (!locale || locale.length > MEDIA_HARD_LIMITS.maxLocaleLength)
    return false
  try {
    return normalizeAudioLocale(locale) === locale
  }
  catch {
    return false
  }
}

function mapDiagnosticCode(diagnostic: AdvProjectDiagnostic): MediaLifecycleErrorCode {
  if (diagnostic.code.startsWith('ADV_AUDIO_'))
    return 'invalid_voice'
  if (diagnostic.code === 'ADV_RUNTIME_DUPLICATE_LINE_ID')
    return 'source_conflict'
  if (diagnostic.code === 'ADV_PROJECT_INVALID_ASSET_MANIFEST' || diagnostic.code === 'ADV_PROJECT_ASSET_FRAGMENT_NOT_FOUND')
    return 'invalid_catalog'
  if (diagnostic.code.includes('CHARACTER') || diagnostic.code.includes('SCENE'))
    return 'invalid_binding'
  return 'invalid_input'
}

function readCatalog(files: Readonly<Record<string, string>>, root: string) {
  const mainPath = catalogPathForRoot(root)
  const rootDoc = Object.hasOwn(files, mainPath) ? parseJsonObject(files[mainPath]!, mainPath) : undefined
  const documents: Record<string, Record<string, unknown>> = Object.create(null)
  const fragmentAssets: Record<string, Record<string, unknown>[]> = Object.create(null)
  const assets: Record<string, unknown>[] = []
  if (!rootDoc)
    return { mainPath, rootDoc, documents, fragmentAssets, assets }

  const hasAssets = Object.hasOwn(rootDoc, 'assets')
  const hasIncludes = Object.hasOwn(rootDoc, 'includes')
  if (rootDoc.schemaVersion !== 2 || hasAssets === hasIncludes)
    throw new MediaLifecycleError('invalid_catalog', 'Asset catalog must use schemaVersion 2 with exactly one of assets or includes')
  documents[mainPath] = rootDoc

  if (hasAssets) {
    const rawAssets = readPlainArray(rootDoc.assets, `${mainPath}.assets`, MEDIA_HARD_LIMITS.maxCatalogAssets)
    const checked = rawAssets.map((item, i) => readPlainRecord(item, `${mainPath}.assets[${i}]`))
    fragmentAssets[mainPath] = checked
    assets.push(...checked)
  }
  else {
    const includes = readPlainArray(rootDoc.includes, `${mainPath}.includes`, MEDIA_HARD_LIMITS.maxCatalogIncludes)
    const seenIncludes = new Set<string>()
    for (let i = 0; i < includes.length; i++) {
      const include = readSafeMediaPath(includes[i], `${mainPath}.includes[${i}]`)
      if (!/^assets\/[a-z0-9][\w./-]*\.json$/.test(include) || seenIncludes.has(include))
        throw new MediaLifecycleError('invalid_catalog', `Invalid or duplicate catalog include: ${include}`)
      seenIncludes.add(include)
      const fullPath = `${root}/${include}`
      const content = Object.hasOwn(files, fullPath) ? files[fullPath] : undefined
      if (content === undefined)
        throw new MediaLifecycleError('invalid_catalog', `Missing catalog include: ${fullPath}`)
      const fragment = parseJsonObject(content, fullPath)
      if (fragment.schemaVersion !== 2 || !Object.hasOwn(fragment, 'assets') || Object.hasOwn(fragment, 'includes'))
        throw new MediaLifecycleError('invalid_catalog', `Invalid catalog fragment: ${fullPath}`)
      documents[fullPath] = fragment
      const rawFragmentAssets = readPlainArray(fragment.assets, `${fullPath}.assets`, MEDIA_HARD_LIMITS.maxCatalogAssets)
      const checked = rawFragmentAssets.map((item, j) => readPlainRecord(item, `${fullPath}.assets[${j}]`))
      fragmentAssets[fullPath] = checked
      assets.push(...checked)
    }
  }

  if (assets.length > MEDIA_HARD_LIMITS.maxCatalogAssets)
    throw new MediaLifecycleError('invalid_catalog', 'Asset catalog exceeds max asset count')
  const ids = new Set<string>()
  for (const asset of assets) {
    const id = readNonEmptyString(asset.id, 'asset.id')
    if (ids.has(id))
      throw new MediaLifecycleError('invalid_catalog', `Duplicate asset id: ${id}`)
    ids.add(id)
  }
  return { mainPath, rootDoc, documents, fragmentAssets, assets }
}

/** Resolve binary destination using `profiles[defaultProfile]` (matching `audioProjectMediaPath`). */
function resolveDefaultProfileMediaPath(rootDoc: Record<string, unknown>, assetPath: string): string {
  const defaultProfile = readNonEmptyString(rootDoc.defaultProfile, 'catalog.defaultProfile')
  const profiles = readPlainRecord(rootDoc.profiles, 'catalog.profiles')
  if (!Object.hasOwn(profiles, defaultProfile))
    throw new MediaLifecycleError('invalid_catalog', `Catalog defaultProfile "${defaultProfile}" is missing from profiles`)
  const profile = readPlainRecord(profiles[defaultProfile], `catalog.profiles.${defaultProfile}`)
  if (profile.provider !== 'project')
    throw new MediaLifecycleError('invalid_catalog', `Catalog defaultProfile "${defaultProfile}" must use provider "project"`)
  const rawProfileRoot = profile.root === undefined
    ? ''
    : (typeof profile.root === 'string'
        ? profile.root
        : (() => {
            throw new MediaLifecycleError('invalid_catalog', 'Catalog profile root must be a string')
          })())
  const normalizedRoot = rawProfileRoot === '.' ? '' : rawProfileRoot.replace(/\/$/u, '')
  const combined = [normalizedRoot, assetPath].filter(Boolean).join('/')
  return readSafeMediaPath(combined, 'mediaPath')
}

function validateCatalogTransition(
  before: ReturnType<typeof readCatalog>,
  after: ReturnType<typeof readCatalog>,
  target: MediaTarget,
  projectId: string,
  root: string,
  beforeFiles: Readonly<Record<string, string>>,
): void {
  if (!after.rootDoc)
    throw new MediaLifecycleError('invalid_catalog', `Missing resulting catalog ${after.mainPath}`)
  if (!before.rootDoc && after.mainPath !== 'assets.json' && Object.hasOwn(beforeFiles, 'assets.json'))
    throw new MediaLifecycleError('invalid_catalog', 'Cannot create root-scoped assets.json that shadows existing top-level assets.json')
  if (!before.rootDoc && Object.hasOwn(beforeFiles, `${root}/assets/index.json`))
    throw new MediaLifecycleError('invalid_catalog', `Cannot create ${after.mainPath} that shadows legacy ${root}/assets/index.json`)

  const expectedBase: Record<string, unknown> = before.rootDoc
    ? omitKeys(before.rootDoc, ['assets', 'includes'])
    : { schemaVersion: 2, id: projectId, defaultProfile: 'local', profiles: Object.create(null) }
  const profiles: Record<string, unknown> = before.rootDoc?.profiles
    ? { ...readPlainRecord(before.rootDoc.profiles, 'catalog.profiles') }
    : Object.create(null)
  if (!profiles.local) {
    profiles.local = {
      provider: 'project',
      root: `${root}/assets`,
      ...(expectedBase.defaultProfile && expectedBase.defaultProfile !== 'local'
        ? { fallback: expectedBase.defaultProfile }
        : {}),
    }
  }
  expectedBase.profiles = profiles
  if (!sameCanonical(expectedBase, omitKeys(after.rootDoc, ['assets', 'includes'])))
    throw new MediaLifecycleError('invalid_catalog', 'Catalog profile or top-level metadata cannot change during media adoption')

  const originalIncludes = before.rootDoc && Object.hasOwn(before.rootDoc, 'includes') ? before.rootDoc.includes : undefined
  if (Array.isArray(originalIncludes)) {
    if (!Object.hasOwn(after.rootDoc, 'includes')
      || !Array.isArray(after.rootDoc.includes)
      || after.rootDoc.includes.length > originalIncludes.length + 1
      || !sameCanonical(after.rootDoc.includes.slice(0, originalIncludes.length), originalIncludes)) {
      throw new MediaLifecycleError('invalid_catalog', 'Existing catalog includes cannot be reordered or removed')
    }
  }
  if (before.rootDoc && Object.hasOwn(before.rootDoc, 'assets') !== Object.hasOwn(after.rootDoc, 'assets'))
    throw new MediaLifecycleError('invalid_catalog', 'Catalog storage layout (assets vs includes) cannot change')

  // Validate each fragment individually; newly introduced fragments may only carry the target asset.
  for (const [path, doc] of Object.entries(after.documents)) {
    if (path === after.mainPath)
      continue
    const prevDoc = Object.hasOwn(before.documents, path) ? before.documents[path] : undefined
    if (!prevDoc && Object.hasOwn(beforeFiles, path))
      throw new MediaLifecycleError('invalid_catalog', `Cannot overwrite existing unreferenced JSON file as catalog fragment: ${path}`)
    if (!sameCanonical(omitKeys(doc, ['assets']), prevDoc ? omitKeys(prevDoc, ['assets']) : { schemaVersion: 2 }))
      throw new MediaLifecycleError('invalid_catalog', `Unrelated metadata changed in catalog fragment: ${path}`)
    if (!prevDoc) {
      const nextEntries = after.fragmentAssets[path] ?? []
      if (nextEntries.length !== 1 || nextEntries[0]!.id !== target.assetId)
        throw new MediaLifecycleError('invalid_catalog', `New catalog fragment ${path} must contain only target asset ${target.assetId}`)
    }
    else {
      const prevEntries = (before.fragmentAssets[path] ?? []).filter(item => item.id !== target.assetId)
      const nextEntries = (after.fragmentAssets[path] ?? []).filter(item => item.id !== target.assetId)
      if (!sameCanonical(prevEntries, nextEntries))
        throw new MediaLifecycleError('invalid_catalog', `Unrelated assets changed in catalog fragment: ${path}`)
    }
  }

  if (Object.hasOwn(after.rootDoc, 'assets')) {
    const prevEntries = (before.fragmentAssets[after.mainPath] ?? []).filter(item => item.id !== target.assetId)
    const nextEntries = (after.fragmentAssets[after.mainPath] ?? []).filter(item => item.id !== target.assetId)
    if (!sameCanonical(prevEntries, nextEntries))
      throw new MediaLifecycleError('invalid_catalog', 'Unrelated catalog asset entries cannot change')
  }

  const existingAsset = before.assets.find(item => item.id === target.assetId)
  const nextAsset = after.assets.find(item => item.id === target.assetId)
  if (existingAsset && nextAsset) {
    if (existingAsset.type !== nextAsset.type || existingAsset.kind !== nextAsset.kind)
      throw new MediaLifecycleError('invalid_catalog', `Cannot replace asset ${target.assetId} with a different type/kind`)
    if ((target.kind === 'image' || target.kind === 'music') && target.allowReplace !== true && !sameCanonical(existingAsset, nextAsset))
      throw new MediaLifecycleError('invalid_catalog', `Replacing existing asset ${target.assetId} requires explicit allowReplace: true`)
  }
}

function readVoiceLedgerBinding(
  files: Readonly<Record<string, string>>,
  ledgerPath: string,
  target: Extract<MediaTarget, { kind: 'voice' }>,
) {
  const exists = Object.hasOwn(files, ledgerPath)
  const ledger = exists
    ? parseJsonObject(files[ledgerPath]!, ledgerPath)
    : { schemaVersion: 1, lines: Object.create(null) }
  if (exists) {
    try {
      canonicalAudioJson(parseRawJson(files[ledgerPath]!, ledgerPath))
    }
    catch (cause) {
      throw new MediaLifecycleError('invalid_voice', `Voice ledger violates shared audio JSON rules: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
    }
  }
  const lines = readPlainRecord(ledger.lines ?? Object.create(null), 'voiceLedger.lines')
  const line = Object.hasOwn(lines, target.lineId)
    ? readPlainRecord(lines[target.lineId], `voiceLedger.lines.${target.lineId}`)
    : Object.create(null)
  const locales = Object.hasOwn(line, 'locales')
    ? readPlainRecord(line.locales, `voiceLedger.lines.${target.lineId}.locales`)
    : Object.create(null)
  const locale = Object.hasOwn(locales, target.locale)
    ? readPlainRecord(locales[target.locale], `voiceLedger.locales.${target.locale}`)
    : { selectedTake: null, takes: [] }
  const takes = readPlainArray(locale.takes ?? [], 'voiceLedger.takes', MEDIA_HARD_LIMITS.maxVoiceTakesPerLineLocale)
    .map((item, i) => readPlainRecord(item, `voiceLedger.takes[${i}]`, VOICE_TAKE_KEYS))
  return { exists, ledger, lines, line, locales, locale, takes }
}

/**
 * Derive prepared spoken text and active pronunciation revision mirroring `packages/audio/src/spoken-text.ts`.
 */
async function deriveAuthoritativeSpokenText(
  displayText: string,
  override: string | undefined,
  locale: string,
  files: Readonly<Record<string, string>>,
  root: string,
): Promise<{ text: string, pronunciationRevision?: string }> {
  const pronunciationPath = pronunciationPathForRoot(root)
  let rawDictionary: Record<string, unknown> = { schemaVersion: 1, revision: 0, replacements: {}, locales: {} }
  if (Object.hasOwn(files, pronunciationPath)) {
    const parsed = parseRawJson(files[pronunciationPath]!, pronunciationPath)
    try {
      canonicalAudioJson(parsed)
    }
    catch (cause) {
      throw new MediaLifecycleError('invalid_voice', `Pronunciation dictionary is invalid: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
    }
    rawDictionary = readPlainRecord(parsed, pronunciationPath, ['schemaVersion', 'revision', 'replacements', 'locales'])
  }
  const revision = typeof rawDictionary.revision === 'number' ? rawDictionary.revision : 0
  const globalReplacements = readPlainRecord(rawDictionary.replacements ?? {}, `${pronunciationPath}.replacements`)
  const localesObj = readPlainRecord(rawDictionary.locales ?? {}, `${pronunciationPath}.locales`)
  const active = revision > 0 || Object.keys(globalReplacements).length > 0 || Object.keys(localesObj).length > 0
  const localeEntry = Object.hasOwn(localesObj, locale)
    ? readPlainRecord(localesObj[locale], `${pronunciationPath}.locales.${locale}`, ['replacements'])
    : undefined
  const localeReplacements = localeEntry ? readPlainRecord(localeEntry.replacements ?? {}, `${pronunciationPath}.locales.${locale}.replacements`) : {}
  const mergedReplacements: Record<string, string> = Object.create(null)
  for (const key of Object.keys(globalReplacements))
    mergedReplacements[key] = String(globalReplacements[key])
  for (const key of Object.keys(localeReplacements))
    mergedReplacements[key] = String(localeReplacements[key])

  let text = override ?? displayText
  if (override === undefined && /\{\{[^}]+\}\}|\$\{[^}]+\}/u.test(text))
    throw new MediaLifecycleError('invalid_voice', 'Dialogue with runtime variables requires an explicit spokenText override')
  text = text
    .replace(/\s*\{#line_[^}]+\}\s*$/u, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/<[^>]+>/gu, '')
    .replace(/[*_~`]/gu, '')
    .replace(/^\s*>\s?/gmu, '')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\s*\n\s*/gu, '\n')
    .trim()
    .normalize('NFC')
  if (override === undefined) {
    const keys = Object.keys(mergedReplacements).sort((left, right) => right.length - left.length || (left < right ? -1 : left > right ? 1 : 0))
    if (keys.length > 0) {
      const pattern = keys.map(key => key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')
      text = text.replace(new RegExp(pattern, 'gu'), key => mergedReplacements[key]!)
    }
  }
  if (!text)
    throw new MediaLifecycleError('invalid_voice', 'Derived spoken text must not be empty')
  if (override === undefined && active) {
    const normalizedDict = {
      schemaVersion: 1,
      revision,
      replacements: toPlainObjectTree(globalReplacements),
      locales: toPlainObjectTree(localesObj),
    }
    const pronunciationRevision = await sha256Hex(canonicalAudioJson(normalizedDict))
    return { text, pronunciationRevision }
  }
  return { text }
}

function snapshotTarget(rawTarget: unknown): MediaTarget {
  const source = readPlainRecord(rawTarget, 'target')
  const kind = readMember(source.kind, ['image', 'voice', 'music'] as const, 'target.kind')
  if (kind === 'music') {
    const checked = readPlainRecord(source, 'target', ['kind', 'assetId', 'usage', 'allowReplace'])
    if (checked.allowReplace !== undefined && typeof checked.allowReplace !== 'boolean')
      throw new MediaLifecycleError('invalid_input', 'target.allowReplace must be a boolean')
    const assetId = readNonEmptyString(checked.assetId, 'target.assetId')
    if (!AUDIO_ASSET_ID_RE.test(assetId))
      throw new MediaLifecycleError('invalid_media', 'Music assetId must use a prefixed UUIDv7 identifier')
    const usage = readMember(checked.usage, MUSIC_USAGE_KINDS, 'target.usage')
    return {
      kind: 'music',
      assetId,
      usage,
      ...(checked.allowReplace === true ? { allowReplace: true } : {}),
    }
  }
  if (kind === 'image') {
    const role = readMember(source.role, ['background', 'character', 'expression'] as const, 'target.role')
    if (role === 'background') {
      const checked = readPlainRecord(source, 'target', ['kind', 'role', 'assetId', 'sceneId', 'locationId', 'allowReplace'])
      if (checked.allowReplace !== undefined && typeof checked.allowReplace !== 'boolean')
        throw new MediaLifecycleError('invalid_input', 'target.allowReplace must be a boolean')
      return {
        kind: 'image',
        role: 'background',
        assetId: readNonEmptyString(checked.assetId, 'target.assetId'),
        sceneId: readNonEmptyString(checked.sceneId, 'target.sceneId'),
        ...(checked.locationId !== undefined ? { locationId: readNonEmptyString(checked.locationId, 'target.locationId') } : {}),
        ...(checked.allowReplace === true ? { allowReplace: true } : {}),
      }
    }
    const checked = readPlainRecord(source, 'target', ['kind', 'role', 'assetId', 'characterId', 'expression', 'allowReplace'])
    if (checked.allowReplace !== undefined && typeof checked.allowReplace !== 'boolean')
      throw new MediaLifecycleError('invalid_input', 'target.allowReplace must be a boolean')
    const rawExpression = checked.expression === undefined ? undefined : readNonEmptyString(checked.expression, 'target.expression')
    if (role === 'character' && rawExpression !== undefined && rawExpression !== 'default')
      throw new MediaLifecycleError('invalid_binding', 'Image target role "character" requires expression "default" or omitted')
    if (role === 'expression' && rawExpression === undefined)
      throw new MediaLifecycleError('invalid_binding', 'Image target role "expression" requires an explicit expression')
    return {
      kind: 'image',
      role,
      assetId: readNonEmptyString(checked.assetId, 'target.assetId'),
      characterId: readNonEmptyString(checked.characterId, 'target.characterId'),
      expression: role === 'character' ? 'default' : rawExpression!,
      ...(checked.allowReplace === true ? { allowReplace: true } : {}),
    }
  }

  const checked = readPlainRecord(source, 'target', [
    'kind',
    'assetId',
    'lineId',
    'locale',
    'takeId',
    'speakerId',
    'lineText',
    'sourcePath',
    'sourceSpan',
    'phase',
    'replaceSelected',
  ])
  if (checked.replaceSelected !== undefined && typeof checked.replaceSelected !== 'boolean')
    throw new MediaLifecycleError('invalid_input', 'target.replaceSelected must be a boolean')
  const assetId = readNonEmptyString(checked.assetId, 'target.assetId')
  const lineId = readNonEmptyString(checked.lineId, 'target.lineId')
  const takeId = readNonEmptyString(checked.takeId, 'target.takeId')
  if (!AUDIO_ASSET_ID_RE.test(assetId) || !AUDIO_LINE_ID_RE.test(lineId) || !AUDIO_TAKE_ID_RE.test(takeId))
    throw new MediaLifecycleError('invalid_voice', 'Voice assetId, lineId, and takeId must use prefixed UUIDv7 identifiers')
  const locale = readNonEmptyString(checked.locale, 'target.locale', MEDIA_HARD_LIMITS.maxLocaleLength)
  if (!isCanonicalLocale(locale))
    throw new MediaLifecycleError('invalid_voice', `target.locale must be canonical BCP 47: ${locale}`)
  let sourceSpan: { line: number, endLine: number, text: string } | undefined
  if (checked.sourceSpan !== undefined) {
    const span = readPlainRecord(checked.sourceSpan, 'target.sourceSpan', ['line', 'endLine', 'text'])
    const line = readPositiveInt(span.line, 'target.sourceSpan.line', 1_000_000)
    const endLine = readPositiveInt(span.endLine, 'target.sourceSpan.endLine', 1_000_000)
    if (endLine < line)
      throw new MediaLifecycleError('invalid_voice', 'sourceSpan.endLine must be >= line')
    sourceSpan = { line, endLine, text: readNonEmptyString(span.text, 'target.sourceSpan.text', MEDIA_HARD_LIMITS.maxTextLength) }
  }
  return {
    kind: 'voice',
    assetId,
    lineId,
    locale,
    takeId,
    speakerId: validateSpeakerSlug(checked.speakerId, 'target.speakerId'),
    lineText: readNonEmptyString(checked.lineText, 'target.lineText', MEDIA_HARD_LIMITS.maxTextLength),
    sourcePath: readSafeMediaPath(checked.sourcePath, 'target.sourcePath'),
    ...(sourceSpan ? { sourceSpan } : {}),
    phase: readMember(checked.phase, ['registered', 'selected'] as const, 'target.phase'),
    ...(checked.replaceSelected === true ? { replaceSelected: true } : {}),
  }
}

async function resolveRevision(
  files: Readonly<Record<string, string>>,
  expectedRevision: string | undefined,
  scheme: AgentRevisionScheme | undefined,
): Promise<{ scheme: AgentRevisionScheme, revision: string }> {
  if (scheme) {
    const computed = scheme === 'canonical-v1'
      ? await computeCanonicalProjectRevision({ ...files })
      : await computeAgentProjectRevision(files)
    if (expectedRevision !== undefined && expectedRevision !== computed)
      throw new MediaLifecycleError('source_conflict', `Project revision mismatch for scheme ${scheme}`)
    return { scheme, revision: computed }
  }
  const canonical = await computeCanonicalProjectRevision({ ...files })
  if (expectedRevision === undefined || expectedRevision === canonical)
    return { scheme: 'canonical-v1', revision: canonical }
  const legacy = await computeAgentProjectRevision(files)
  if (expectedRevision === legacy)
    return { scheme: 'legacy-all-files-v1', revision: legacy }
  throw new MediaLifecycleError('source_conflict', 'Project revision mismatch')
}

function capturePrepareInput(rawInput: PrepareAuthoringMediaCandidateInput) {
  const rootObj = readPlainRecord(rawInput, 'PrepareAuthoringMediaCandidateInput', [
    'id',
    'workspaceId',
    'project',
    'origin',
    'target',
    'writes',
    'reason',
    'dimensions',
    'durationSec',
    'capability',
    'allowedCapabilities',
    'hostCapabilities',
  ])
  const projectObj = readPlainRecord(rootObj.project, 'project', ['id', 'revision', 'revisionScheme', 'files'])
  const projectId = readNonEmptyString(projectObj.id, 'project.id')
  const expectedRevision = projectObj.revision === undefined ? undefined : readNonEmptyString(projectObj.revision, 'project.revision', 200)
  const revisionScheme = projectObj.revisionScheme === undefined
    ? undefined
    : readMember(projectObj.revisionScheme, ['canonical-v1', 'legacy-all-files-v1'] as const, 'project.revisionScheme')
  const files = snapshotFileMap(projectObj.files, 'project.files', MEDIA_HARD_LIMITS.maxFiles, MEDIA_HARD_LIMITS.maxTotalBytes)
  let rawRootFromConfig: unknown
  if (Object.hasOwn(files, 'adv.config.json')) {
    const configDoc = parseJsonObject(files['adv.config.json']!, 'adv.config.json')
    rawRootFromConfig = configDoc.root
  }
  const root = normalizeStrictMediaRoot(rawRootFromConfig)
  for (const path of Object.keys(files)) {
    if (!isSafeVerifierReadPath(path, root))
      throw new MediaLifecycleError('invalid_input', `Unsupported source path in media project snapshot: ${path}`)
  }

  const originObj = readPlainRecord(rootObj.origin, 'origin', ['kind', 'jobId', 'verification'])
  const originKind = readMember(originObj.kind, MEDIA_ORIGIN_KINDS, 'origin.kind')
  const verification: MediaVerificationSource = originObj.verification === undefined
    ? (originKind === 'manual-import' ? 'author-host' : 'managed-receipt')
    : readMember(originObj.verification, MEDIA_VERIFICATION_SOURCES, 'origin.verification')
  const jobId = originObj.jobId === undefined ? undefined : readNonEmptyString(originObj.jobId, 'origin.jobId')

  const target = snapshotTarget(rootObj.target)
  const writes = snapshotFileMap(rootObj.writes, 'writes', MEDIA_HARD_LIMITS.maxWritesPerCandidate, MEDIA_HARD_LIMITS.maxWriteBytes * MEDIA_HARD_LIMITS.maxWritesPerCandidate)
  if (Object.keys(writes).length === 0)
    throw new MediaLifecycleError('empty_change', 'Media candidate requires at least one write')
  for (const [path, content] of Object.entries(writes)) {
    if (textEncoder.encode(content).byteLength > MEDIA_HARD_LIMITS.maxWriteBytes)
      throw new MediaLifecycleError('invalid_input', `Write exceeds single-file byte limit: ${path}`)
  }

  const reason = readNonEmptyString(rootObj.reason, 'reason', MEDIA_HARD_LIMITS.maxTextLength)
  const id = rootObj.id === undefined ? undefined : readNonEmptyString(rootObj.id, 'id')
  const workspaceId = rootObj.workspaceId === undefined ? undefined : readNonEmptyString(rootObj.workspaceId, 'workspaceId')
  const capability = rootObj.capability === undefined
    ? (originKind === 'manual-import' ? 'manual-import' : 'dispatch-media-job')
    : readNonEmptyString(rootObj.capability, 'capability')
  if (originKind === 'managed-job' && capability === 'manual-import')
    throw new MediaLifecycleError('invalid_authority', 'managed-job origin cannot claim manual-import capability')
  const allowedCapabilities = rootObj.allowedCapabilities === undefined
    ? undefined
    : readPlainArray(rootObj.allowedCapabilities, 'allowedCapabilities', 64).map((item, i) => readNonEmptyString(item, `allowedCapabilities[${i}]`))
  const hostCapabilities = readPlainArray(rootObj.hostCapabilities, 'hostCapabilities', 32).map(
    (item, i) => readMember(item, JOINT_HOST_CAPABILITIES, `hostCapabilities[${i}]`),
  )

  let dimensions: MediaDimensions | undefined
  if (rootObj.dimensions !== undefined) {
    const dimObj = readPlainRecord(rootObj.dimensions, 'dimensions', ['width', 'height'])
    dimensions = {
      width: readPositiveInt(dimObj.width, 'dimensions.width', MEDIA_HARD_LIMITS.maxImageDimension),
      height: readPositiveInt(dimObj.height, 'dimensions.height', MEDIA_HARD_LIMITS.maxImageDimension),
    }
  }
  const durationSec = rootObj.durationSec === undefined ? undefined : rootObj.durationSec
  const maxDuration = target.kind === 'music' ? MEDIA_HARD_LIMITS.maxMusicDurationSec : MEDIA_HARD_LIMITS.maxVoiceDurationSec
  if (durationSec !== undefined && (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0 || durationSec > maxDuration))
    throw new MediaLifecycleError(target.kind === 'music' ? 'invalid_media' : 'invalid_voice', `durationSec must be in (0, ${maxDuration}]`)

  return {
    id,
    workspaceId,
    projectId,
    expectedRevision,
    revisionScheme,
    files,
    root,
    originKind,
    verification,
    jobId,
    target,
    writes,
    reason,
    dimensions,
    durationSec,
    capability,
    allowedCapabilities,
    hostCapabilities,
  }
}

async function resolveAndVerifyVoiceProvenance(
  take: Record<string, unknown>,
  target: Extract<MediaTarget, { kind: 'voice' }>,
  originKind: MediaOriginKind,
  verification: MediaVerificationSource,
  compiledCharacters: ReadonlyArray<{ id: string, voiceProfile?: unknown }>,
  files: Readonly<Record<string, string>>,
  root: string,
  displayText: string,
  spokenOverride: string | undefined,
  dependencyPaths: Set<string>,
): Promise<MediaRights | undefined> {
  const providerId = readNonEmptyString(take.providerId, 'take.providerId')
  const voiceId = readNonEmptyString(take.voiceId, 'take.voiceId')
  const model = readNonEmptyString(take.model, 'take.model')
  const takeSource = readMember(take.source, VOICE_TAKE_SOURCES, 'take.source')

  if (providerId === 'web-speech')
    throw new MediaLifecycleError('invalid_voice', 'Web Speech is preview-only and cannot be registered as a publishable voice take')
  if (voiceId.startsWith('reference:') && takeSource !== 'cloned')
    throw new MediaLifecycleError('invalid_voice', 'reference: voice IDs must preserve source "cloned" and rights metadata')
  if (voiceId.startsWith('design:') && takeSource !== 'designed')
    throw new MediaLifecycleError('invalid_voice', 'design: voice IDs must preserve source "designed"')
  if (originKind === 'manual-import' && !MANUAL_VOICE_SOURCES.has(takeSource))
    throw new MediaLifecycleError('invalid_authority', `manual-import only permits system or recorded voice sources, got ${takeSource}`)
  if ((takeSource === 'cloned' || takeSource === 'designed') && (originKind !== 'managed-job' || verification !== 'managed-receipt'))
    throw new MediaLifecycleError('invalid_authority', `Voice source "${takeSource}" requires managed-job with managed-receipt verification`)

  let rawProfile: unknown
  if (target.speakerId === 'narrator') {
    const profilesPath = voiceProfilesPathForRoot(root)
    if (!Object.hasOwn(files, profilesPath))
      throw new MediaLifecycleError('invalid_voice', `Missing narrator voice profile file: ${profilesPath}`)
    const parsedProfiles = readPlainRecord(parseRawJson(files[profilesPath]!, profilesPath), profilesPath)
    rawProfile = parsedProfiles.narrator
    dependencyPaths.add(profilesPath)
  }
  else {
    const character = compiledCharacters.find(item => item.id === target.speakerId)
    if (!character || character.voiceProfile === undefined)
      throw new MediaLifecycleError('invalid_voice', `Missing compiled voiceProfile for speaker: ${target.speakerId}`)
    rawProfile = character.voiceProfile
    dependencyPaths.add(`${root}/characters/${target.speakerId}.character.md`)
    dependencyPaths.add(`${root}/characters/${target.speakerId}.md`)
  }

  try {
    validateCharacterVoiceProfile(toPlainObjectTree(rawProfile))
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_voice', `Invalid voiceProfile: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }

  const profile = readPlainRecord(rawProfile, 'voiceProfile')
  const locales = readPlainRecord(profile.locales, 'voiceProfile.locales')
  const localeProfile = readPlainRecord(locales[target.locale], `voiceProfile.locales.${target.locale}`)
  const providers = readPlainRecord(localeProfile.providers, `voiceProfile.locales.${target.locale}.providers`)
  const binding = readPlainRecord(providers[providerId], `voiceProfile.providers.${providerId}`)

  if (binding.voiceId !== voiceId || binding.model !== model || binding.source !== takeSource)
    throw new MediaLifecycleError('invalid_voice', 'Voice take provider binding does not match character/narrator voiceProfile')

  if (!sameCanonical(binding.rights ?? null, take.rights ?? null))
    throw new MediaLifecycleError('invalid_voice', 'Voice take rights metadata does not match voiceProfile binding')

  const expectedProfileRevision = await sha256Hex(canonicalAudioJson(toPlainObjectTree(profile)))
  if (expectedProfileRevision !== take.voiceProfileRevision)
    throw new MediaLifecycleError('invalid_voice', 'Voice take voiceProfileRevision does not match resolved voiceProfile')

  // Derive authoritative spokenText & pronunciationRevision from project files (never trust caller self-declaration).
  const derived = await deriveAuthoritativeSpokenText(displayText, spokenOverride, target.locale, files, root)
  if (take.spokenText !== derived.text)
    throw new MediaLifecycleError('invalid_voice', 'Voice take spokenText does not match derived authoritative dialogue text')
  if ((take.pronunciationRevision ?? undefined) !== derived.pronunciationRevision)
    throw new MediaLifecycleError('invalid_voice', 'Voice take pronunciationRevision does not match current pronunciation dictionary')

  const parameters = take.parameters === undefined ? Object.create(null) : readPlainRecord(take.parameters, 'take.parameters')
  const voiceInput: Record<string, unknown> = {
    spokenText: derived.text,
    locale: target.locale,
    speakerId: target.speakerId,
    providerId,
    voiceId,
    model,
    voiceProfileRevision: expectedProfileRevision,
    parameters: toPlainObjectTree(parameters),
    ...(derived.pronunciationRevision === undefined ? {} : { pronunciationRevision: derived.pronunciationRevision }),
  }
  const expectedInputFingerprint = await sha256Hex(canonicalAudioJson(voiceInput))
  if (expectedInputFingerprint !== take.inputFingerprint)
    throw new MediaLifecycleError('invalid_voice', 'Voice take inputFingerprint does not match derived voice input')

  if (takeSource === 'cloned' && take.rights === undefined)
    throw new MediaLifecycleError('consent_required', 'Cloned voice takes require consent record and rights metadata')

  if (take.rights !== undefined) {
    try {
      validateVoiceRights(toPlainObjectTree(take.rights))
    }
    catch (cause) {
      throw new MediaLifecycleError('consent_required', `Invalid voice rights metadata: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
    }
    const rights = parseMediaRights(take.rights)
    if (!Object.hasOwn(files, rights.consentRecord))
      throw new MediaLifecycleError('consent_required', `Missing consent record: ${rights.consentRecord}`)
    dependencyPaths.add(rights.consentRecord)
    return rights
  }
  return undefined
}

/**
 * Prepare and validate an immutable media candidate completely decoupled from `CreativeTeamRun`.
 * Validates the resulting project through the shared `@advjs/core/project` compiler and
 * `@advjs/types` audio validators while recording exact read/write dependencies.
 */
export async function prepareAuthoringMediaCandidate(
  rawInput: PrepareAuthoringMediaCandidateInput,
): Promise<AuthoringMediaCandidate> {
  const input = capturePrepareInput(rawInput)
  const { root, files, writes, target } = input
  const mergedFiles: Record<string, string> = Object.create(null)
  for (const [k, v] of Object.entries(files))
    mergedFiles[k] = v
  for (const [k, v] of Object.entries(writes))
    mergedFiles[k] = v

  const beforeCatalog = readCatalog(files, root)
  const afterCatalog = readCatalog(mergedFiles, root)
  validateCatalogTransition(beforeCatalog, afterCatalog, target, input.projectId, root, files)
  const asset = afterCatalog.assets.find(item => item.id === target.assetId)
  if (!asset)
    throw new MediaLifecycleError('invalid_catalog', `Catalog is missing target asset: ${target.assetId}`)
  const checkedAsset = readPlainRecord(asset, `asset.${target.assetId}`, ASSET_KEYS)
  boundedCanonicalJson(checkedAsset)
  const assetPath = readSafeMediaPath(checkedAsset.path, 'asset.path')
  const assetSha = readNonEmptyString(checkedAsset.sha256, 'asset.sha256', 64)
  if (!SHA256_HEX_RE.test(assetSha))
    throw new MediaLifecycleError('invalid_media', 'asset.sha256 must be 64 lowercase hex characters')

  // Resolve binary path from defaultProfile (matching audioProjectMediaPath), NOT hardcoded profiles.local (M13).
  const mediaPath = resolveDefaultProfileMediaPath(afterCatalog.rootDoc!, assetPath)
  const mediaPathLower = mediaPath.toLowerCase()
  for (const path of Object.keys(files)) {
    if (path.toLowerCase() === mediaPathLower)
      throw new MediaLifecycleError('invalid_media', `Resolved mediaPath collides with source file: ${mediaPath}`)
  }
  for (const path of Object.keys(writes)) {
    if (path.toLowerCase() === mediaPathLower)
      throw new MediaLifecycleError('invalid_media', `Resolved mediaPath collides with write file: ${mediaPath}`)
  }
  for (const other of afterCatalog.assets) {
    if (other.id === target.assetId)
      continue
    const otherPath = readSafeMediaPath(other.path, 'other.asset.path')
    const otherResolved = resolveDefaultProfileMediaPath(afterCatalog.rootDoc!, otherPath)
    if (otherResolved.toLowerCase() === mediaPathLower)
      throw new MediaLifecycleError('invalid_media', `Binary destination ${mediaPath} collides with existing asset ${String(other.id)}`)
  }

  // Compile resulting project with shared @advjs/core/project compiler (M7, M8, M9, S2).
  const compiledFiles: Record<string, string> = {}
  for (const [k, v] of Object.entries(mergedFiles))
    compiledFiles[k] = v
  const compiled = await compileProject(
    { id: input.projectId, files: compiledFiles },
    { allowEmptyAssetManifest: true },
  )
  const errorDiag = compiled.diagnostics.find(diag => diag.severity === 'error')
  if (errorDiag)
    throw new MediaLifecycleError(mapDiagnosticCode(errorDiag), `${errorDiag.code}: ${errorDiag.message}`)

  const allowedWritePaths = new Set<string>(
    target.kind === 'voice' && target.phase === 'selected'
      ? [voiceLedgerPathForRoot(root)]
      : Object.keys(afterCatalog.documents),
  )
  const dependencyPaths = new Set<string>([
    ...Object.keys(beforeCatalog.documents),
    ...Object.keys(afterCatalog.documents),
    'adv.config.json',
    'assets.json',
    'game.config.json',
    `${root}/game.config.json`,
    `${root}/settings/game.json`,
    `${root}/assets/index.json`,
  ])

  let evidenceDimensions: MediaDimensions | undefined
  let evidenceDurationSec: number | undefined
  let evidenceRights: MediaRights | undefined

  if (target.kind === 'music') {
    if (checkedAsset.type !== 'audio' || checkedAsset.kind !== 'bgm')
      throw new MediaLifecycleError('invalid_media', 'Music asset must declare type "audio" and kind "bgm"')
    readMember(checkedAsset.mimeType, MEDIA_MUSIC_MIME_TYPES, 'asset.mimeType')
    if (checkedAsset.music === undefined)
      throw new MediaLifecycleError('invalid_media', 'Music asset requires explicit AdvMusicMetadata')
    const musicObj = readPlainRecord(checkedAsset.music, 'asset.music', ['schemaVersion', 'usage', 'source', 'brief', 'rights', 'review'])
    if (musicObj.schemaVersion !== 1)
      throw new MediaLifecycleError('invalid_media', 'Music metadata must declare schemaVersion 1')
    const usage = readMember(musicObj.usage, MUSIC_USAGE_KINDS, 'asset.music.usage')
    if (usage !== target.usage)
      throw new MediaLifecycleError('invalid_binding', `Music metadata usage "${usage}" does not match target usage "${target.usage}"`)
    const sourceObj = readPlainRecord(musicObj.source, 'asset.music.source', ['type', 'tool', 'url', 'providerId', 'model', 'jobId', 'receiptId', 'interactionId'])
    const sourceType = readMember(sourceObj.type, ['manual', 'external-ai', 'provider-ai'] as const, 'asset.music.source.type')
    if (sourceType === 'provider-ai') {
      readNonEmptyString(sourceObj.providerId, 'asset.music.source.providerId', 100)
      readNonEmptyString(sourceObj.model, 'asset.music.source.model', 100)
    }
    else {
      for (const key of ['providerId', 'model', 'jobId', 'receiptId', 'interactionId'] as const) {
        if (sourceObj[key] !== undefined)
          throw new MediaLifecycleError('invalid_media', `asset.music.source.${key} is only permitted for provider-ai music`)
      }
    }
    const reviewObj = readPlainRecord(musicObj.review, 'asset.music.review', ['status', 'sha256', 'reviewedAt'])
    const reviewStatus = readMember(reviewObj.status, ['pending', 'approved', 'rejected'] as const, 'asset.music.review.status')
    if (reviewStatus !== 'pending')
      throw new MediaLifecycleError('invalid_authority', 'New or regenerated music candidates must enter pending explicit review')
    if (input.originKind === 'managed-job' && sourceType !== 'provider-ai')
      throw new MediaLifecycleError('invalid_authority', 'managed-job music candidates must declare source.type "provider-ai"')
    if (checkedAsset.duration !== undefined) {
      const assetDuration = checkedAsset.duration
      if (typeof assetDuration !== 'number' || !Number.isFinite(assetDuration) || assetDuration <= 0 || assetDuration > MEDIA_HARD_LIMITS.maxMusicDurationSec)
        throw new MediaLifecycleError('invalid_media', 'Music asset duration must be in (0, 600]')
      evidenceDurationSec = assetDuration
    }
    else if (input.durationSec !== undefined) {
      evidenceDurationSec = input.durationSec
    }
    if (musicObj.rights !== undefined) {
      const rightsObj = readPlainRecord(musicObj.rights, 'asset.music.rights', ['license', 'credit', 'permissionNote'])
      const license = readNonEmptyString(rightsObj.license, 'asset.music.rights.license', 300)
      if (checkedAsset.license && license !== checkedAsset.license)
        throw new MediaLifecycleError('invalid_media', 'Music license must match asset.license')
    }
  }
  else if (target.kind === 'image') {
    readMember(checkedAsset.mimeType, MEDIA_IMAGE_MIME_TYPES, 'asset.mimeType')
    const assetWidth = readPositiveInt(checkedAsset.width, 'asset.width', MEDIA_HARD_LIMITS.maxImageDimension)
    const assetHeight = readPositiveInt(checkedAsset.height, 'asset.height', MEDIA_HARD_LIMITS.maxImageDimension)
    const width = input.dimensions?.width ?? assetWidth
    const height = input.dimensions?.height ?? assetHeight
    if (width !== assetWidth || height !== assetHeight)
      throw new MediaLifecycleError('invalid_media', 'Decoded dimensions do not match catalog asset metadata')
    if (checkedAsset.type !== 'image' || width * height > MEDIA_HARD_LIMITS.maxImagePixels)
      throw new MediaLifecycleError('invalid_media', 'Invalid image asset metadata or pixel count')
    evidenceDimensions = { width, height }

    if (target.role === 'background') {
      if (checkedAsset.kind !== 'background' || checkedAsset.sceneId !== target.sceneId)
        throw new MediaLifecycleError('invalid_binding', 'Background asset metadata does not match target sceneId')
      const scenePath = `${root}/scenes/${target.sceneId}.md`
      allowedWritePaths.add(scenePath)
      dependencyPaths.add(scenePath)
      const beforeCompiled = await compileProject(
        { id: input.projectId, files: { ...files } },
        { allowEmptyAssetManifest: true },
      )
      const beforeScene = beforeCompiled.project.scenes.find(scene => scene.id === target.sceneId)
      const afterScene = compiled.project.scenes.find(scene => scene.id === target.sceneId)
      if (!afterScene || afterScene.assetId !== target.assetId || afterScene.type !== 'image')
        throw new MediaLifecycleError('invalid_binding', `Scene binding mismatch in ${scenePath}`)
      const beforeLinked = (beforeScene as { linkedLocation?: unknown } | undefined)?.linkedLocation
      const afterLinked = (afterScene as { linkedLocation?: unknown }).linkedLocation
      if (target.locationId !== undefined
        && beforeLinked !== undefined
        && beforeLinked !== target.locationId) {
        throw new MediaLifecycleError('invalid_binding', `Background target locationId conflicts with existing linkedLocation in ${scenePath}`)
      }
      if (target.locationId !== undefined && afterLinked !== target.locationId)
        throw new MediaLifecycleError('invalid_binding', `Scene linkedLocation mismatch in ${scenePath}`)
    }
    else {
      // Rely on @advjs/parser/character validation via compileProject (rejects non-string id/name etc.).
      const character = compiled.project.characters.find(item => item.id === target.characterId)
      if (!character)
        throw new MediaLifecycleError('invalid_binding', `Missing valid compiled character for ${target.characterId}`)
      dependencyPaths.add(`${root}/characters/${target.characterId}.character.md`)
      dependencyPaths.add(`${root}/characters/${target.characterId}.md`)
      const expectedExpression = target.role === 'expression' ? target.expression : 'default'
      if (checkedAsset.kind !== 'character'
        || checkedAsset.characterId !== target.characterId
        || checkedAsset.expression !== expectedExpression) {
        throw new MediaLifecycleError('invalid_binding', 'Character image metadata does not match target character or expression')
      }
      const duplicate = afterCatalog.assets.some(
        item => item.id !== target.assetId
          && item.kind === 'character'
          && item.characterId === target.characterId
          && item.expression === expectedExpression,
      )
      if (duplicate)
        throw new MediaLifecycleError('invalid_binding', 'Duplicate character expression binding in catalog')
    }
  }
  else {
    const ledgerPath = voiceLedgerPathForRoot(root)
    const profilesPath = voiceProfilesPathForRoot(root)
    const pronunciationPath = pronunciationPathForRoot(root)
    dependencyPaths.add(ledgerPath)
    dependencyPaths.add(profilesPath)
    dependencyPaths.add(pronunciationPath)
    dependencyPaths.add(target.sourcePath)
    if (target.speakerId !== 'narrator') {
      dependencyPaths.add(`${root}/characters/${target.speakerId}.character.md`)
      dependencyPaths.add(`${root}/characters/${target.speakerId}.md`)
    }
    if (target.phase === 'registered')
      allowedWritePaths.add(ledgerPath)

    // Bind target strictly to ONE compiled dialog/narration node and sourceMap entry (M8).
    const program = compiled.project.program
    if (!program)
      throw new MediaLifecycleError('source_conflict', 'Compiled program is unavailable for voice binding verification')
    const matchedNodes: Array<{ address: string, kind: string, speakerId: string, text: string, location?: { path: string, line?: number, endLine?: number } }> = []
    for (const [chapterId, chapter] of Object.entries(program.chapters)) {
      for (const [nodeId, node] of Object.entries(chapter.nodes)) {
        if ((node.kind === 'dialog' || node.kind === 'narration') && node.data?.lineId === target.lineId) {
          const address = `${chapterId}#${nodeId}`
          const speakerId = node.kind === 'narration' ? 'narrator' : String(node.data?.speakerId ?? '')
          const text = typeof node.data?.text === 'string' ? node.data.text : ''
          const loc = compiled.sourceMap.nodes?.[address]
          matchedNodes.push({ address, kind: node.kind, speakerId, text, location: loc })
        }
      }
    }
    if (matchedNodes.length !== 1)
      throw new MediaLifecycleError('source_conflict', `Expected exactly 1 compiled node for ${target.lineId}, found ${matchedNodes.length}`)
    const matched = matchedNodes[0]!
    if (!matched.location || matched.location.path !== target.sourcePath)
      throw new MediaLifecycleError('source_conflict', `Voice line ${target.lineId} resolves to ${matched.location?.path ?? 'unknown'}, not ${target.sourcePath}`)
    if (matched.speakerId !== target.speakerId || matched.text !== target.lineText)
      throw new MediaLifecycleError('source_conflict', `Voice line ${target.lineId} speaker/text does not match compiled node`)
    if (target.sourceSpan) {
      const sourceText = Object.hasOwn(files, target.sourcePath) ? files[target.sourcePath]! : ''
      const rows = sourceText.split(/\r?\n/)
      const quoted = target.sourceSpan.text.replace(/\r?\n/g, '\n')
      const spanMatchesFile = target.sourceSpan.line >= 1
        && target.sourceSpan.endLine >= target.sourceSpan.line
        && target.sourceSpan.endLine <= rows.length
        && rows.slice(target.sourceSpan.line - 1, target.sourceSpan.endLine).join('\n') === quoted
      const expectedEndLine = matched.location.endLine ?? matched.location.line
      if (!spanMatchesFile || matched.location.line !== target.sourceSpan.line || expectedEndLine !== target.sourceSpan.endLine)
        throw new MediaLifecycleError('source_conflict', `target.sourceSpan does not match compiled node span for ${target.lineId}`)
    }

    // Reject stale voice warnings for this line.
    const staleWarn = compiled.diagnostics.find(
      diag => diag.code === 'VOICE_STALE' && diag.message.includes(target.lineId),
    )
    if (staleWarn)
      throw new MediaLifecycleError('invalid_voice', staleWarn.message)

    const beforeVoice = readVoiceLedgerBinding(files, ledgerPath, target)
    const afterVoice = readVoiceLedgerBinding(mergedFiles, ledgerPath, target)
    const rawTake = afterVoice.takes.find(item => item.id === target.takeId)
    if (!rawTake)
      throw new MediaLifecycleError('invalid_voice', `Missing voice take ${target.takeId} in ledger`)
    const take = readPlainRecord(rawTake, `voiceTake.${target.takeId}`, VOICE_TAKE_KEYS)
    readMember(checkedAsset.mimeType, MEDIA_VOICE_MIME_TYPES, 'asset.mimeType')
    const duration = checkedAsset.duration
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > MEDIA_HARD_LIMITS.maxVoiceDurationSec)
      throw new MediaLifecycleError('invalid_voice', 'Voice asset duration must be in (0, 120]')
    if (input.durationSec !== undefined && input.durationSec !== duration)
      throw new MediaLifecycleError('invalid_voice', 'Measured durationSec does not match catalog asset duration')
    evidenceDurationSec = duration

    if (checkedAsset.type !== 'audio'
      || checkedAsset.kind !== 'voice'
      || checkedAsset.characterId !== target.speakerId
      || take.assetId !== target.assetId
      || take.sha256 !== assetSha) {
      throw new MediaLifecycleError('invalid_voice', 'Voice take metadata does not match catalog asset or speaker')
    }

    const displayText = typeof afterVoice.locale.displayText === 'string'
      ? afterVoice.locale.displayText
      : (typeof afterVoice.line.displayText === 'string' ? afterVoice.line.displayText : target.lineText)
    const spokenOverride = typeof afterVoice.locale.spokenText === 'string'
      ? afterVoice.locale.spokenText
      : (typeof afterVoice.line.spokenText === 'string' ? afterVoice.line.spokenText : undefined)

    evidenceRights = await resolveAndVerifyVoiceProvenance(
      take,
      target,
      input.originKind,
      input.verification,
      compiled.project.characters,
      files,
      root,
      displayText,
      spokenOverride,
      dependencyPaths,
    )

    const priorTake = beforeVoice.takes.find(item => item.id === target.takeId)
    if (target.phase === 'registered') {
      if (priorTake || beforeCatalog.assets.some(item => item.id === target.assetId))
        throw new MediaLifecycleError('invalid_voice', 'Voice take or asset is already registered')
      if (afterVoice.locale.selectedTake !== beforeVoice.locale.selectedTake)
        throw new MediaLifecycleError('invalid_voice', 'Registering a voice take must not modify selectedTake')
      if (!sameCanonical(beforeVoice.takes, afterVoice.takes.filter(item => item.id !== target.takeId)))
        throw new MediaLifecycleError('invalid_voice', 'Registering a voice take must not alter existing takes')
      if (beforeVoice.line.speakerId !== undefined && beforeVoice.line.speakerId !== target.speakerId)
        throw new MediaLifecycleError('invalid_voice', 'Voice ledger speakerId conflicts with line source')
      const expectedLedger = boundedClone(beforeVoice.ledger)
      const expLines = readPlainRecord(expectedLedger.lines ?? Object.create(null), 'expected.lines')
      const expExisting = Object.hasOwn(expLines, target.lineId)
        ? readPlainRecord(expLines[target.lineId], 'expected.line')
        : Object.create(null)
      const expLocales = Object.hasOwn(expExisting, 'locales')
        ? readPlainRecord(expExisting.locales, 'expected.locales')
        : Object.create(null)
      const expLocale: Record<string, unknown> = {
        ...beforeVoice.locale,
        displayText: target.lineText,
        takes: [...beforeVoice.takes, take],
      }
      const prevSpokenOverride = beforeVoice.locale.spokenText ?? expExisting.spokenText
      if (prevSpokenOverride === undefined)
        delete expLocale.spokenText
      else
        expLocale.spokenText = prevSpokenOverride
      expLines[target.lineId] = {
        ...expExisting,
        speakerId: target.speakerId,
        displayText: expExisting.displayText ?? target.lineText,
        locales: {
          ...expLocales,
          [target.locale]: expLocale,
        },
      }
      expectedLedger.lines = expLines
      if (!sameCanonical(expectedLedger, afterVoice.ledger))
        throw new MediaLifecycleError('invalid_voice', 'Voice ledger registration contains unrelated changes')
    }
    else {
      if (!priorTake)
        throw new MediaLifecycleError('registration_required', 'Voice take must be registered before selection')
      if (checkedAsset.state === 'rejected')
        throw new MediaLifecycleError('invalid_voice', 'Rejected voice takes cannot be selected')
      if (beforeVoice.line.speakerId !== target.speakerId)
        throw new MediaLifecycleError('invalid_voice', 'Existing voice ledger speakerId does not match target speakerId')
      const existingDisplayText = beforeVoice.locale.displayText ?? beforeVoice.line.displayText
      if (existingDisplayText !== target.lineText)
        throw new MediaLifecycleError('invalid_voice', 'Existing voice ledger displayText does not match target lineText')
      if (beforeVoice.locale.selectedTake === target.takeId)
        throw new MediaLifecycleError('invalid_voice', 'Voice take is already selected')
      if (beforeVoice.locale.selectedTake !== null && beforeVoice.locale.selectedTake !== target.takeId && target.replaceSelected !== true)
        throw new MediaLifecycleError('invalid_voice', 'Replacing an existing selected take requires explicit replaceSelected: true')
      if (!sameCanonical(priorTake, take) || afterVoice.locale.selectedTake !== target.takeId)
        throw new MediaLifecycleError('invalid_voice', 'Selecting a voice take must only update selectedTake to the registered take')
      for (const path of Object.keys(writes)) {
        if (path !== ledgerPath)
          throw new MediaLifecycleError('invalid_authority', `Voice selection may only modify ${ledgerPath}, got ${path}`)
      }
      const expectedLedger = boundedClone(beforeVoice.ledger)
      const expLines = readPlainRecord(expectedLedger.lines, 'expected.lines')
      const expLine = readPlainRecord(expLines[target.lineId], 'expected.line')
      const expLocales = readPlainRecord(expLine.locales, 'expected.locales')
      expLocales[target.locale] = { ...beforeVoice.locale, selectedTake: target.takeId }
      expLine.locales = expLocales
      expLines[target.lineId] = expLine
      expectedLedger.lines = expLines
      if (!sameCanonical(expectedLedger, afterVoice.ledger))
        throw new MediaLifecycleError('invalid_voice', 'Voice ledger selection contains unrelated changes')
    }
  }

  const changes: MediaFileChange[] = []
  const operations: Record<string, 'create' | 'modify' | 'delete'> = Object.create(null)
  for (const path of Object.keys(writes).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)) {
    if (!allowedWritePaths.has(path) || !isSafeVerifierWritePath(path, root))
      throw new MediaLifecycleError('invalid_authority', `Write path outside target media authority: ${path}`)
    const before = Object.hasOwn(files, path) ? files[path]! : null
    const after = writes[path]!
    dependencyPaths.add(path)
    if (before !== after) {
      changes.push({ path, before, after })
      operations[path] = before === null ? 'create' : 'modify'
    }
  }
  if (changes.length === 0)
    throw new MediaLifecycleError('empty_change', 'Media candidate produced no file changes')

  const tool = target.kind === 'voice' ? 'adopt-voice-take' : 'adopt-media'
  const artifactKind = target.kind === 'image' ? 'media-image' : target.kind === 'music' ? 'media-music' : 'media-voice-take'
  const authority = assertJointAuthority({
    capability: input.capability,
    allowedCapabilities: input.allowedCapabilities,
    tool,
    artifactKind,
    paths: changes.map(change => change.path),
    root,
    hostCapabilities: input.hostCapabilities,
  }, operations)

  const evidence = parseMediaCandidateEvidence({
    verification: input.verification,
    origin: input.originKind,
    ...(input.jobId ? { jobId: input.jobId } : {}),
    target: target.kind === 'image'
      ? { kind: 'image', assetId: target.assetId }
      : target.kind === 'music'
        ? { kind: 'music', assetId: target.assetId, usage: target.usage }
        : {
            kind: 'voice',
            assetId: target.assetId,
            lineId: target.lineId,
            locale: target.locale,
            takeId: target.takeId,
            phase: target.phase,
          },
    sha256: assetSha,
    bytes: checkedAsset.bytes,
    mimeType: checkedAsset.mimeType,
    mediaPath,
    ...(evidenceDimensions ? { dimensions: evidenceDimensions } : {}),
    ...(evidenceDurationSec !== undefined ? { durationSec: evidenceDurationSec } : {}),
    ...(evidenceRights ? { rights: evidenceRights } : {}),
  })

  const { scheme, revision } = await resolveRevision(files, input.expectedRevision, input.revisionScheme)
  const dependencies: Record<string, string | null> = Object.create(null)
  for (const path of [...dependencyPaths].sort((left, right) => left < right ? -1 : left > right ? 1 : 0))
    dependencies[path] = Object.hasOwn(files, path) ? files[path]! : null

  const fingerprint = await computeCandidateFingerprint({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    projectId: input.projectId,
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    baselineRevision: revision,
    baselineRoot: root,
    evidence,
    changes,
    dependencies,
  })
  const id = input.id ?? `media_${fingerprint.slice(7, 23)}`

  return deepFreezeMedia({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    id,
    projectId: input.projectId,
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    origin: {
      kind: input.originKind,
      ...(input.jobId ? { jobId: input.jobId } : {}),
    },
    baseline: {
      revisionScheme: scheme,
      projectRevision: revision,
      root,
      dependencies,
    },
    evidence,
    changes,
    requiredHostCapabilities: authority.requiredHostCapabilities,
    state: 'candidate',
    fingerprint,
    reason: input.reason,
  })
}

function validateCandidateEnvelope(
  rawCandidate: AuthoringMediaCandidate,
  options: { readonly expectedProjectId?: string, readonly workspaceId?: string, readonly receipt?: MediaAdoptionReceipt } | undefined,
  requireIdentity: boolean,
  requireReceipt: boolean,
) {
  const candidate = readPlainRecord(rawCandidate, 'candidate', [
    'schemaVersion',
    'id',
    'projectId',
    'workspaceId',
    'origin',
    'baseline',
    'evidence',
    'changes',
    'requiredHostCapabilities',
    'state',
    'fingerprint',
    'reason',
  ])
  if (candidate.schemaVersion !== MEDIA_SCHEMA_VERSION)
    throw new MediaLifecycleError('invalid_input', 'Unsupported media candidate schemaVersion')
  const id = readNonEmptyString(candidate.id, 'candidate.id')
  const projectId = readNonEmptyString(candidate.projectId, 'candidate.projectId')
  const workspaceId = candidate.workspaceId === undefined ? undefined : readNonEmptyString(candidate.workspaceId, 'candidate.workspaceId')
  const fingerprint = readNonEmptyString(candidate.fingerprint, 'candidate.fingerprint', 71)
  if (!/^sha256:[a-f0-9]{64}$/.test(fingerprint))
    throw new MediaLifecycleError('invalid_input', 'candidate.fingerprint must be sha256:<64 hex>')

  const baseline = readPlainRecord(candidate.baseline, 'candidate.baseline', ['revisionScheme', 'projectRevision', 'root', 'dependencies'])
  const projectRevision = readNonEmptyString(baseline.projectRevision, 'candidate.baseline.projectRevision', 200)
  const rawRoot = readNonEmptyString(baseline.root, 'candidate.baseline.root', 128)
  const root = normalizeStrictMediaRoot(rawRoot)
  if (root !== rawRoot)
    throw new MediaLifecycleError('invalid_authority', `Non-normalized candidate.baseline.root: ${rawRoot}`)

  // Strictly validate persisted dependencies as bounded string | null records (no nested objects/accessors).
  const rawDeps = readPlainRecord(baseline.dependencies, 'candidate.baseline.dependencies')
  const depKeys = Object.keys(rawDeps).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  if (depKeys.length > MEDIA_HARD_LIMITS.maxFiles)
    throw new MediaLifecycleError('invalid_input', 'candidate.baseline.dependencies exceeds file limit')
  const dependencies: Record<string, string | null> = Object.create(null)
  let totalDepBytes = 0
  for (const key of depKeys) {
    if (PROTOTYPE_KEYS.has(key) || key.split('/').some(seg => PROTOTYPE_KEYS.has(seg)))
      throw new MediaLifecycleError('invalid_input', `Unsafe dependency key: ${key}`)
    const val = rawDeps[key]
    if (val !== null && typeof val !== 'string')
      throw new MediaLifecycleError('invalid_input', `Dependency value for ${key} must be string or null`)
    if (typeof val === 'string') {
      totalDepBytes += textEncoder.encode(val).byteLength
      if (totalDepBytes > MEDIA_HARD_LIMITS.maxTotalBytes)
        throw new MediaLifecycleError('invalid_input', 'candidate.baseline.dependencies exceeds byte budget')
    }
    dependencies[key] = val
  }

  const evidence = parseMediaCandidateEvidence(candidate.evidence)
  const rawChanges = readPlainArray(candidate.changes, 'candidate.changes', MEDIA_HARD_LIMITS.maxWritesPerCandidate)
  if (rawChanges.length === 0)
    throw new MediaLifecycleError('empty_change', 'Media candidate has no changes')

  const isCatalogForRoot = (path: string) => path === `${root}/assets.json` || (path.startsWith(`${root}/assets/`) && path.endsWith('.json'))
  const isSceneForRoot = (path: string) => path.startsWith(`${root}/scenes/`) && path.endsWith('.md') && !path.slice(`${root}/scenes/`.length).includes('/')
  const ledgerForRoot = voiceLedgerPathForRoot(root)

  const changes: MediaFileChange[] = []
  for (let i = 0; i < rawChanges.length; i++) {
    const ch = readPlainRecord(rawChanges[i], `candidate.changes[${i}]`, ['path', 'before', 'after'])
    const path = readNonEmptyString(ch.path, `candidate.changes[${i}].path`, 512)
    if (!isSafeVerifierWritePath(path, root))
      throw new MediaLifecycleError('invalid_authority', `Candidate change path is outside allowed project write scope: ${path}`)
    const domainAllowed = evidence.target.kind === 'image'
      ? (isCatalogForRoot(path) || isSceneForRoot(path))
      : evidence.target.kind === 'music'
        ? isCatalogForRoot(path)
        : evidence.target.phase === 'selected'
          ? path === ledgerForRoot
          : (isCatalogForRoot(path) || path === ledgerForRoot)
    if (!domainAllowed)
      throw new MediaLifecycleError('invalid_authority', `Candidate change path is outside ${evidence.target.kind} target domain: ${path}`)
    if (path.toLowerCase() === evidence.mediaPath.toLowerCase())
      throw new MediaLifecycleError('invalid_media', `Candidate change path collides with preserved mediaPath: ${path}`)
    let before: string | null
    if (ch.before === null || typeof ch.before === 'string')
      before = ch.before
    else
      throw new MediaLifecycleError('invalid_input', `candidate.changes[${i}].before must be string or null`)
    let after: string | null
    if (ch.after === null || typeof ch.after === 'string')
      after = ch.after
    else
      throw new MediaLifecycleError('invalid_input', `candidate.changes[${i}].after must be string or null`)
    changes.push({ path, before, after })
  }

  if (requireIdentity) {
    if (!options || typeof options !== 'object')
      throw new MediaLifecycleError('invalid_authority', 'Trusted project identity options are required')
  }
  if (options !== undefined) {
    const expectedProjectId = options.expectedProjectId
    if (requireIdentity && typeof expectedProjectId !== 'string')
      throw new MediaLifecycleError('invalid_authority', 'expectedProjectId is required')
    if (expectedProjectId !== undefined && expectedProjectId !== projectId)
      throw new MediaLifecycleError('invalid_authority', 'Candidate projectId does not match expectedProjectId')
    if (options.workspaceId !== undefined && options.workspaceId !== workspaceId)
      throw new MediaLifecycleError('invalid_authority', 'Candidate workspaceId does not match expected workspaceId')
    if (requireReceipt && options.receipt === undefined)
      throw new MediaLifecycleError('invalid_authority', 'Adoption receipt is required for undo')
    if (options.receipt !== undefined) {
      const receipt = readPlainRecord(options.receipt, 'receipt', ['candidateId', 'candidateFingerprint', 'projectId', 'workspaceId', 'adoptedAt'])
      if (receipt.candidateId !== id
        || receipt.candidateFingerprint !== fingerprint
        || receipt.projectId !== projectId
        || (receipt.workspaceId !== undefined && receipt.workspaceId !== workspaceId)
        || (workspaceId !== undefined && receipt.workspaceId !== workspaceId)) {
        throw new MediaLifecycleError('invalid_authority', 'Adoption receipt does not match media candidate identity')
      }
      validateUtcIso(receipt.adoptedAt, 'receipt.adoptedAt')
    }
  }

  return { id, projectId, workspaceId, projectRevision, fingerprint, root, dependencies, evidence, changes }
}

/**
 * Recompute and verify the SHA-256 fingerprint of a persisted media candidate.
 */
export async function verifyMediaCandidateIntegrity(
  candidate: AuthoringMediaCandidate,
  options?: { readonly expectedProjectId?: string, readonly workspaceId?: string, readonly receipt?: MediaAdoptionReceipt },
): Promise<boolean> {
  const checked = validateCandidateEnvelope(candidate, options, false, false)
  const expected = await computeCandidateFingerprint({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    projectId: checked.projectId,
    ...(checked.workspaceId ? { workspaceId: checked.workspaceId } : {}),
    baselineRevision: checked.projectRevision,
    baselineRoot: checked.root,
    evidence: checked.evidence,
    changes: checked.changes,
    dependencies: toPlainObjectTree(checked.dependencies),
  })
  return expected === checked.fingerprint
}

function findDuplicateLineIdFiles(
  lineId: string,
  root: string,
  files: Readonly<Record<string, string>>,
  dependencies: Readonly<Record<string, string | null>>,
): string[] {
  const chapterPrefix = `${root}/chapters/`
  const marker = `{#${lineId}}`
  const extraFiles: string[] = []
  for (const path of Object.keys(files)) {
    if (!path.startsWith(chapterPrefix) || (!path.endsWith('.adv.md') && !path.endsWith('.chapter.json')))
      continue
    if (Object.hasOwn(dependencies, path))
      continue
    const content = files[path]
    if (typeof content === 'string' && (content.includes(marker) || content.includes(`"${lineId}"`)))
      extraFiles.push(path)
  }
  return extraFiles
}

/**
 * Determine whether a media candidate can still be reused after subsequent project edits.
 * Mandatory cryptographic integrity verification runs first, and read-only dependencies
 * are checked even when all writes match their after-images (M11, M12).
 */
export async function evaluateMediaCandidateReuse(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
  options: MediaReuseOptions,
): Promise<MediaCandidateReuseResult> {
  const opts = readPlainRecord(options, 'options', ['expectedProjectId', 'workspaceId', 'receipt'])
  const validatedOpts = {
    expectedProjectId: readNonEmptyString(opts.expectedProjectId, 'options.expectedProjectId'),
    ...(opts.workspaceId === undefined ? {} : { workspaceId: readNonEmptyString(opts.workspaceId, 'options.workspaceId') }),
    ...(opts.receipt === undefined ? {} : { receipt: opts.receipt as MediaAdoptionReceipt }),
  }
  const checked = validateCandidateEnvelope(candidate, validatedOpts, true, false)
  if (!(await verifyMediaCandidateIntegrity(candidate, validatedOpts)))
    throw new MediaLifecycleError('invalid_authority', 'Media candidate integrity verification failed')

  const files = readPlainRecord(currentFiles, 'currentFiles')
  const changePathSet = new Set(checked.changes.map(change => change.path))
  const duplicateLineFiles = checked.evidence.target.kind === 'voice'
    ? findDuplicateLineIdFiles(checked.evidence.target.lineId, checked.root, files as Record<string, string>, checked.dependencies)
    : []

  const allWritesAdopted = checked.changes.every((change) => {
    const actual = Object.hasOwn(files, change.path) ? readOwnDataProperty(files, change.path) : null
    return actual === change.after
  })

  if (allWritesAdopted) {
    const changedReadDeps: string[] = [...duplicateLineFiles]
    for (const path of Object.keys(checked.dependencies)) {
      if (changePathSet.has(path))
        continue
      const expected = checked.dependencies[path]
      const actual = Object.hasOwn(files, path) ? readOwnDataProperty(files, path) : null
      if (actual !== expected)
        changedReadDeps.push(path)
    }
    changedReadDeps.sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
    if (changedReadDeps.length > 0)
      return deepFreezeMedia({ status: 'stale', changedDependencies: changedReadDeps })
    return Object.freeze({ status: 'already_adopted' })
  }

  const changedDependencies: string[] = [...duplicateLineFiles]
  for (const path of Object.keys(checked.dependencies)) {
    const expected = checked.dependencies[path]
    const actual = Object.hasOwn(files, path) ? readOwnDataProperty(files, path) : null
    if (actual !== expected)
      changedDependencies.push(path)
  }
  changedDependencies.sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  if (changedDependencies.length > 0)
    return deepFreezeMedia({ status: 'stale', changedDependencies })
  return Object.freeze({ status: 'reusable' })
}

/**
 * Compute a conditional undo plan for an adopted media candidate.
 * Enforces mandatory cryptographic integrity verification, matching adoption receipt,
 * inverse joint host authority, and unconditional binary media preservation (M12, M13).
 */
export async function planMediaCandidateUndo(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
  options: MediaUndoOptions,
): Promise<MediaCandidateUndoPlan> {
  const opts = readPlainRecord(options, 'options', ['expectedProjectId', 'workspaceId', 'receipt', 'hostCapabilities'])
  const validatedOpts = {
    expectedProjectId: readNonEmptyString(opts.expectedProjectId, 'options.expectedProjectId'),
    ...(opts.workspaceId === undefined ? {} : { workspaceId: readNonEmptyString(opts.workspaceId, 'options.workspaceId') }),
    receipt: opts.receipt as MediaAdoptionReceipt,
  }
  const hostCapabilities = readPlainArray(opts.hostCapabilities, 'options.hostCapabilities', 32).map(
    (item, i) => readMember(item, JOINT_HOST_CAPABILITIES, `options.hostCapabilities[${i}]`),
  )
  const checked = validateCandidateEnvelope(candidate, validatedOpts, true, true)
  if (!(await verifyMediaCandidateIntegrity(candidate, validatedOpts)))
    throw new MediaLifecycleError('invalid_authority', 'Media candidate integrity verification failed')

  const files = readPlainRecord(currentFiles, 'currentFiles')
  const changes: MediaFileChange[] = []
  const inverseOperations: Record<string, 'create' | 'modify' | 'delete'> = Object.create(null)
  for (const change of checked.changes) {
    if (change.path.toLowerCase() === checked.evidence.mediaPath.toLowerCase())
      throw new MediaLifecycleError('invalid_media', `Undo cannot target preserved mediaPath: ${change.path}`)
    const actual = Object.hasOwn(files, change.path) ? readOwnDataProperty(files, change.path) : null
    if (actual !== change.after)
      throw new MediaLifecycleError('source_conflict', `Cannot undo media candidate because file changed: ${change.path}`)
    changes.push({
      path: change.path,
      before: change.after,
      after: change.before,
    })
    inverseOperations[change.path] = change.before === null ? 'delete' : 'modify'
  }

  // Verify inverse host capabilities before returning any destructive undo plan (M12).
  assertJointAuthority({
    capability: 'manual-import',
    tool: checked.evidence.target.kind === 'voice' ? 'adopt-voice-take' : 'adopt-media',
    artifactKind: checked.evidence.target.kind === 'image' ? 'media-image' : checked.evidence.target.kind === 'music' ? 'media-music' : 'media-voice-take',
    paths: changes.map(change => change.path),
    root: checked.root,
    hostCapabilities,
  }, inverseOperations)

  return deepFreezeMedia({
    changes,
    preservedMediaPaths: [checked.evidence.mediaPath],
  })
}
