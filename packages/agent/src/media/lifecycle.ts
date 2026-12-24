import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { JointHostCapability } from './authority'
import type {
  AuthoringMediaCandidate,
  MediaAdoptionReceipt,
  MediaDimensions,
  MediaFileChange,
  MediaOriginKind,
  MediaRights,
  MediaTarget,
  MediaVerificationSource,
} from './contracts'
import { JSON_SCHEMA, load } from 'js-yaml'
import { computeCandidateFingerprint, computeCanonicalProjectRevision } from '../proposals/fingerprints'
import { computeAgentProjectRevision } from '../proposals/review'
import { isSafeVerifierReadPath, isSafeVerifierWritePath, resolveVerifierProjectRoot } from '../verifier/paths'
import { assertJointAuthority, JOINT_HOST_CAPABILITIES } from './authority'
import {
  AUDIO_ASSET_ID_RE,
  AUDIO_LINE_ID_RE,
  AUDIO_TAKE_ID_RE,
  boundedCanonicalJson,
  deepFreezeMedia,
  MEDIA_HARD_LIMITS,
  MEDIA_IMAGE_MIME_TYPES,
  MEDIA_ORIGIN_KINDS,
  MEDIA_SCHEMA_VERSION,
  MEDIA_VERIFICATION_SOURCES,
  MEDIA_VOICE_MIME_TYPES,
  MediaLifecycleError,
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

export interface MediaLifecycleValidationOptions {
  readonly expectedProjectId?: string
  readonly workspaceId?: string
  readonly receipt?: MediaAdoptionReceipt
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

function parseFrontmatter(content: string | undefined, label: string): { data?: Record<string, unknown>, body: string } {
  if (content === undefined)
    return { data: undefined, body: '' }
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match)
    throw new MediaLifecycleError('invalid_binding', `Missing YAML frontmatter in ${label}`)
  const yamlSource = match[1]!
  if (textEncoder.encode(yamlSource).byteLength > MEDIA_HARD_LIMITS.maxYamlSourceBytes)
    throw new MediaLifecycleError('invalid_input', `YAML frontmatter exceeds byte limit in ${label}`)
  let parsed: unknown
  try {
    parsed = load(yamlSource, { schema: JSON_SCHEMA })
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_binding', `Invalid YAML frontmatter in ${label}`, { cause })
  }
  const data = readPlainRecord(parsed, `${label} frontmatter`)
  boundedCanonicalJson(data)
  return {
    data,
    body: content.slice(match[0].length),
  }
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

function gameSettingsPathForRoot(root: string): string {
  return `${root}/settings/game.json`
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
    throw new MediaLifecycleError('invalid_voice', `${label} must be a stable character ID or narrator`)
  return speakerId
}

function isCanonicalLocale(locale: string): boolean {
  if (!locale || locale.length > MEDIA_HARD_LIMITS.maxLocaleLength)
    return false
  try {
    const canonical = Intl.getCanonicalLocales(locale)
    return canonical.length === 1 && canonical[0] === locale
  }
  catch {
    return false
  }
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

function validateCatalogTransition(
  before: ReturnType<typeof readCatalog>,
  after: ReturnType<typeof readCatalog>,
  target: MediaTarget,
  projectId: string,
  root: string,
  beforeFiles: Readonly<Record<string, string>>,
): string {
  if (!after.rootDoc)
    throw new MediaLifecycleError('invalid_catalog', `Missing resulting catalog ${after.mainPath}`)
  if (!before.rootDoc && after.mainPath !== 'assets.json' && Object.hasOwn(beforeFiles, 'assets.json'))
    throw new MediaLifecycleError('invalid_catalog', 'Cannot create root-scoped assets.json that shadows existing top-level assets.json')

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

  // Validate each fragment individually and forbid overwriting unreferenced existing JSON files.
  for (const [path, doc] of Object.entries(after.documents)) {
    if (path === after.mainPath)
      continue
    const prevDoc = Object.hasOwn(before.documents, path) ? before.documents[path] : undefined
    if (!prevDoc && Object.hasOwn(beforeFiles, path))
      throw new MediaLifecycleError('invalid_catalog', `Cannot overwrite existing unreferenced JSON file as catalog fragment: ${path}`)
    if (!sameCanonical(omitKeys(doc, ['assets']), prevDoc ? omitKeys(prevDoc, ['assets']) : { schemaVersion: 2 }))
      throw new MediaLifecycleError('invalid_catalog', `Unrelated metadata changed in catalog fragment: ${path}`)
    const prevEntries = (before.fragmentAssets[path] ?? []).filter(item => item.id !== target.assetId)
    const nextEntries = (after.fragmentAssets[path] ?? []).filter(item => item.id !== target.assetId)
    if (!sameCanonical(prevEntries, nextEntries))
      throw new MediaLifecycleError('invalid_catalog', `Unrelated assets changed in catalog fragment: ${path}`)
  }

  if (Object.hasOwn(after.rootDoc, 'assets')) {
    const prevEntries = (before.fragmentAssets[after.mainPath] ?? []).filter(item => item.id !== target.assetId)
    const nextEntries = (after.fragmentAssets[after.mainPath] ?? []).filter(item => item.id !== target.assetId)
    if (!sameCanonical(prevEntries, nextEntries))
      throw new MediaLifecycleError('invalid_catalog', 'Unrelated catalog asset entries cannot change')
  }

  // Validate same-ID asset replacement rules.
  const existingAsset = before.assets.find(item => item.id === target.assetId)
  const nextAsset = after.assets.find(item => item.id === target.assetId)
  if (existingAsset && nextAsset) {
    if (existingAsset.type !== nextAsset.type || existingAsset.kind !== nextAsset.kind)
      throw new MediaLifecycleError('invalid_catalog', `Cannot replace asset ${target.assetId} with a different type/kind`)
    if (target.kind === 'image' && target.allowReplace !== true && !sameCanonical(existingAsset, nextAsset))
      throw new MediaLifecycleError('invalid_catalog', `Replacing existing asset ${target.assetId} requires explicit allowReplace: true`)
  }

  const localProfile = readPlainRecord(readPlainRecord(after.rootDoc.profiles, 'catalog.profiles').local, 'catalog.profiles.local')
  if (localProfile.provider !== 'project')
    throw new MediaLifecycleError('invalid_catalog', 'Local catalog profile must use provider "project"')
  return typeof localProfile.root === 'string' && localProfile.root ? readSafeMediaPath(localProfile.root, 'catalog.profiles.local.root') : ''
}

function validateCompleteVoiceLedger(ledger: Record<string, unknown>, label: string) {
  readPlainRecord(ledger, label, ['schemaVersion', 'lines'])
  if (ledger.schemaVersion !== 1)
    throw new MediaLifecycleError('invalid_voice', `${label} must use schemaVersion 1`)
  const lines = readPlainRecord(ledger.lines, `${label}.lines`)
  const seenTakeIds = new Set<string>()
  const seenAssetIds = new Set<string>()

  for (const [lineId, rawLine] of Object.entries(lines)) {
    if (!AUDIO_LINE_ID_RE.test(lineId))
      throw new MediaLifecycleError('invalid_voice', `Invalid voice lineId (requires prefixed UUIDv7): ${lineId}`)
    const line = readPlainRecord(rawLine, `${label}.lines.${lineId}`, ['speakerId', 'displayText', 'spokenText', 'locales'])
    validateSpeakerSlug(line.speakerId, `${label}.lines.${lineId}.speakerId`)
    readNonEmptyString(line.displayText, `${label}.lines.${lineId}.displayText`, MEDIA_HARD_LIMITS.maxTextLength)
    if (line.spokenText !== undefined)
      readNonEmptyString(line.spokenText, `${label}.lines.${lineId}.spokenText`, MEDIA_HARD_LIMITS.maxTextLength)
    const locales = readPlainRecord(line.locales, `${label}.lines.${lineId}.locales`)
    for (const [localeKey, rawLocale] of Object.entries(locales)) {
      if (!isCanonicalLocale(localeKey))
        throw new MediaLifecycleError('invalid_voice', `Non-canonical locale key in voice ledger: ${localeKey}`)
      const binding = readPlainRecord(rawLocale, `${label}.lines.${lineId}.locales.${localeKey}`, ['selectedTake', 'takes', 'displayText', 'spokenText'])
      if (binding.displayText !== undefined)
        readNonEmptyString(binding.displayText, `${label}.locales.${localeKey}.displayText`, MEDIA_HARD_LIMITS.maxTextLength)
      if (binding.spokenText !== undefined)
        readNonEmptyString(binding.spokenText, `${label}.locales.${localeKey}.spokenText`, MEDIA_HARD_LIMITS.maxTextLength)
      if (binding.selectedTake !== null) {
        const selected = readNonEmptyString(binding.selectedTake, `${label}.selectedTake`)
        if (!AUDIO_TAKE_ID_RE.test(selected))
          throw new MediaLifecycleError('invalid_voice', `Invalid selectedTake (requires prefixed UUIDv7): ${selected}`)
      }
      const takes = readPlainArray(binding.takes, `${label}.locales.${localeKey}.takes`, MEDIA_HARD_LIMITS.maxVoiceTakesPerLineLocale)
      const localTakeIds = new Set<string>()
      for (let i = 0; i < takes.length; i++) {
        const take = readPlainRecord(takes[i], `${label}.takes[${i}]`, VOICE_TAKE_KEYS)
        const takeId = readNonEmptyString(take.id, 'take.id')
        const assetId = readNonEmptyString(take.assetId, 'take.assetId')
        if (!AUDIO_TAKE_ID_RE.test(takeId))
          throw new MediaLifecycleError('invalid_voice', `Invalid take.id (requires prefixed UUIDv7): ${takeId}`)
        if (!AUDIO_ASSET_ID_RE.test(assetId))
          throw new MediaLifecycleError('invalid_voice', `Invalid take.assetId (requires prefixed UUIDv7): ${assetId}`)
        if (seenTakeIds.has(takeId) || seenAssetIds.has(assetId))
          throw new MediaLifecycleError('invalid_voice', 'Voice take IDs and asset IDs must be unique across the entire ledger')
        seenTakeIds.add(takeId)
        seenAssetIds.add(assetId)
        localTakeIds.add(takeId)
        for (const hashField of ['sha256', 'voiceProfileRevision', 'inputFingerprint'] as const) {
          const val = readNonEmptyString(take[hashField], `take.${hashField}`, 64)
          if (!SHA256_HEX_RE.test(val))
            throw new MediaLifecycleError('invalid_voice', `take.${hashField} must be a 64-char SHA-256 hex digest`)
        }
        if (take.pronunciationRevision !== undefined) {
          const val = readNonEmptyString(take.pronunciationRevision, 'take.pronunciationRevision', 64)
          if (!SHA256_HEX_RE.test(val))
            throw new MediaLifecycleError('invalid_voice', 'take.pronunciationRevision must be a 64-char SHA-256 hex digest')
        }
        for (const textField of ['providerId', 'voiceId', 'model', 'spokenText'] as const)
          readNonEmptyString(take[textField], `take.${textField}`, MEDIA_HARD_LIMITS.maxTextLength)
        validateUtcIso(take.createdAt, 'take.createdAt')
        const source = readMember(take.source, VOICE_TAKE_SOURCES, 'take.source')
        if (take.rights !== undefined)
          parseMediaRights(take.rights)
        if (source === 'cloned' && take.rights === undefined)
          throw new MediaLifecycleError('consent_required', 'Cloned voice takes require rights and consentRecord metadata')
        if (take.parameters !== undefined)
          readPlainRecord(take.parameters, 'take.parameters')
        if (take.alignment !== undefined)
          readPlainRecord(take.alignment, 'take.alignment')
        for (const optField of ['modelRevision', 'projectVoiceId', 'projectVoiceVersion'] as const) {
          if (take[optField] !== undefined)
            readNonEmptyString(take[optField], `take.${optField}`)
        }
      }
      if (binding.selectedTake !== null && !localTakeIds.has(binding.selectedTake as string))
        throw new MediaLifecycleError('invalid_voice', `Selected take ${String(binding.selectedTake)} is missing from ${lineId}/${localeKey}`)
    }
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
  if (exists)
    validateCompleteVoiceLedger(ledger, ledgerPath)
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
    .map((item, i) => readPlainRecord(item, `voiceLedger.takes[${i}]`))
  return { exists, ledger, lines, line, locales, locale, takes }
}

function resolveCharacterFilePath(
  speakerId: string,
  files: Readonly<Record<string, string>>,
  root: string,
): string | undefined {
  const primary = `${root}/characters/${speakerId}.character.md`
  if (Object.hasOwn(files, primary))
    return primary
  const alt = `${root}/characters/${speakerId}.md`
  if (Object.hasOwn(files, alt))
    return alt
  return undefined
}

function speakerMatches(
  declared: string,
  speakerId: string,
  files: Readonly<Record<string, string>>,
  root: string,
  dependencyPaths: Set<string>,
): boolean {
  if (declared === speakerId)
    return true
  const prefix = `${root}/characters/`
  const matches: string[] = []
  for (const [path, source] of Object.entries(files)) {
    if (!path.startsWith(prefix))
      continue
    const relChar = path.slice(prefix.length)
    if (!/^[^/]+\.(?:character\.)?md$/.test(relChar))
      continue
    const fileSlug = relChar.replace(/\.(?:character\.)?md$/, '')
    dependencyPaths.add(path)
    const header = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(source)
    if (!header)
      continue
    try {
      const data = parseFrontmatter(source, path).data
      if (!data)
        continue
      const id = typeof data.id === 'string' ? data.id : fileSlug
      const aliases = Array.isArray(data.aliases) ? data.aliases : []
      if ([id, data.name, ...aliases].includes(declared))
        matches.push(id)
    }
    catch {
      continue
    }
  }
  return matches.length === 1 && matches[0] === speakerId
}

function extractMarkdownLineBinding(
  rows: readonly string[],
  markerRowIndex: number,
  marker: string,
): { speaker?: string, text: string } {
  const rawLine = rows[markerRowIndex]!.trim()
  const markerIndex = rawLine.indexOf(marker)
  const beforeMarker = markerIndex >= 0 ? rawLine.slice(0, markerIndex).trim() : rawLine
  const afterMarker = markerIndex >= 0 ? rawLine.slice(markerIndex + marker.length).trim() : ''
  if (afterMarker.length > 0)
    return { text: '' }

  // Pattern 1: Speaker：「dialogue」 {#line_...} or Speaker: "dialogue" {#line_...}
  const colonQuoteMatch = /^([^：:]+)[：:]\s*[「“"](.*)[」”"]$/.exec(beforeMarker)
  if (colonQuoteMatch) {
    return {
      speaker: colonQuoteMatch[1]!.trim(),
      text: colonQuoteMatch[2]!.trim(),
    }
  }
  // Pattern 2: preceding `@speaker` directive line
  for (let i = markerRowIndex - 1; i >= 0; i--) {
    const prev = rows[i]!.trim()
    if (!prev)
      break
    if (prev.startsWith('@')) {
      return {
        speaker: prev.slice(1).trim(),
        text: beforeMarker,
      }
    }
    if (prev.startsWith('#'))
      break
  }
  // Pattern 3: narration line
  return {
    speaker: 'narrator',
    text: beforeMarker,
  }
}

function matchesVoiceLineSource(
  target: Extract<MediaTarget, { kind: 'voice' }>,
  files: Readonly<Record<string, string>>,
  root: string,
  dependencyPaths: Set<string>,
): boolean {
  const source = Object.hasOwn(files, target.sourcePath) ? files[target.sourcePath] : undefined
  if (source === undefined)
    return false
  try {
    if (target.sourcePath.endsWith('.adv.md')) {
      const marker = `{#${target.lineId}}`
      if (source.split(marker).length !== 2)
        return false
      const rows = source.split(/\r?\n/)
      if (target.sourceSpan) {
        const quoted = target.sourceSpan.text.replace(/\r?\n/g, '\n')
        if (target.sourceSpan.line < 1
          || target.sourceSpan.endLine < target.sourceSpan.line
          || target.sourceSpan.endLine > rows.length
          || rows.slice(target.sourceSpan.line - 1, target.sourceSpan.endLine).join('\n') !== quoted
          || quoted.split(marker).length !== 2) {
          return false
        }
      }
      const markerRowIndex = rows.findIndex(row => row.includes(marker))
      if (markerRowIndex < 0)
        return false
      if (target.sourceSpan && (markerRowIndex + 1 < target.sourceSpan.line || markerRowIndex + 1 > target.sourceSpan.endLine))
        return false
      const binding = extractMarkdownLineBinding(rows, markerRowIndex, marker)
      if (binding.text !== target.lineText)
        return false
      if (!binding.speaker)
        return false
      return speakerMatches(binding.speaker, target.speakerId, files, root, dependencyPaths)
    }
    if (!target.sourcePath.endsWith('.chapter.json'))
      return false
    const chapter = parseJsonObject(source, target.sourcePath)
    if (!Array.isArray(chapter.nodes))
      return false
    const matches: { lineId: unknown, text: unknown, speakerId: unknown }[] = []
    for (const rawNode of chapter.nodes) {
      if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode))
        continue
      const node = rawNode as Record<string, unknown>
      if (node.type === 'narration') {
        if (node.lineId === target.lineId)
          matches.push({ lineId: node.lineId, text: node.text, speakerId: 'narrator' })
      }
      else if ((node.type === 'dialogues' || node.type === undefined) && Array.isArray(node.dialogues)) {
        for (const rawRow of node.dialogues) {
          if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow))
            continue
          const row = rawRow as Record<string, unknown>
          if (row.lineId === target.lineId) {
            matches.push({
              lineId: row.lineId,
              text: row.text,
              speakerId: row.speakerId || row.speaker || 'narrator',
            })
          }
        }
      }
    }
    if (matches.length !== 1)
      return false
    const row = matches[0]!
    return row.text === target.lineText
      && typeof row.speakerId === 'string'
      && speakerMatches(row.speakerId, target.speakerId, files, root, dependencyPaths)
  }
  catch {
    return false
  }
}

function snapshotTarget(rawTarget: unknown): MediaTarget {
  const source = readPlainRecord(rawTarget, 'target')
  const kind = readMember(source.kind, ['image', 'voice'] as const, 'target.kind')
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
  ])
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
  const root = resolveVerifierProjectRoot(files)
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
  if (durationSec !== undefined && (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0 || durationSec > MEDIA_HARD_LIMITS.maxVoiceDurationSec))
    throw new MediaLifecycleError('invalid_voice', 'durationSec must be in (0, 120]')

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

async function resolveVoiceProfileAndVerifyTake(
  take: Record<string, unknown>,
  target: Extract<MediaTarget, { kind: 'voice' }>,
  files: Readonly<Record<string, string>>,
  root: string,
  dependencyPaths: Set<string>,
): Promise<MediaRights | undefined> {
  let profile: Record<string, unknown>
  if (target.speakerId === 'narrator') {
    const profilesPath = voiceProfilesPathForRoot(root)
    if (!Object.hasOwn(files, profilesPath))
      throw new MediaLifecycleError('invalid_voice', `Missing narrator voice profile file: ${profilesPath}`)
    const parsed = parseJsonObject(files[profilesPath]!, profilesPath)
    profile = readPlainRecord(parsed.narrator, `${profilesPath}.narrator`)
    dependencyPaths.add(profilesPath)
  }
  else {
    const charPath = resolveCharacterFilePath(target.speakerId, files, root)
    if (!charPath)
      throw new MediaLifecycleError('invalid_voice', `Missing character file for voice speaker: ${target.speakerId}`)
    dependencyPaths.add(charPath)
    const { data } = parseFrontmatter(files[charPath], charPath)
    const declaredId = typeof data?.id === 'string' ? data.id : charPath.slice(`${root}/characters/`.length).replace(/\.(?:character\.)?md$/, '')
    if (declaredId !== target.speakerId)
      throw new MediaLifecycleError('invalid_voice', `Character file ${charPath} id ${declaredId} does not match speakerId ${target.speakerId}`)
    profile = readPlainRecord(data?.voiceProfile, `${charPath}.voiceProfile`)
  }

  const providerId = readNonEmptyString(take.providerId, 'take.providerId')
  const voiceId = readNonEmptyString(take.voiceId, 'take.voiceId')
  const model = readNonEmptyString(take.model, 'take.model')
  const takeSource = readMember(take.source, VOICE_TAKE_SOURCES, 'take.source')
  const spokenText = readNonEmptyString(take.spokenText, 'take.spokenText', MEDIA_HARD_LIMITS.maxTextLength).normalize('NFC')

  const locales = readPlainRecord(profile.locales, 'voiceProfile.locales')
  const localeProfile = readPlainRecord(locales[target.locale], `voiceProfile.locales.${target.locale}`)
  const providers = readPlainRecord(localeProfile.providers, `voiceProfile.locales.${target.locale}.providers`)
  const binding = readPlainRecord(providers[providerId], `voiceProfile.providers.${providerId}`)

  if (binding.voiceId !== voiceId || binding.model !== model || binding.source !== takeSource)
    throw new MediaLifecycleError('invalid_voice', 'Voice take provider binding does not match character/narrator voiceProfile')

  if (!sameCanonical(binding.rights ?? null, take.rights ?? null))
    throw new MediaLifecycleError('invalid_voice', 'Voice take rights metadata does not match voiceProfile binding')

  const expectedProfileRevision = await sha256Hex(boundedCanonicalJson(profile))
  if (expectedProfileRevision !== take.voiceProfileRevision)
    throw new MediaLifecycleError('invalid_voice', 'Voice take voiceProfileRevision does not match resolved voiceProfile')

  const parameters = take.parameters === undefined ? Object.create(null) : readPlainRecord(take.parameters, 'take.parameters')
  const voiceInput: Record<string, unknown> = {
    spokenText,
    locale: target.locale,
    speakerId: target.speakerId,
    providerId,
    voiceId,
    model,
    voiceProfileRevision: take.voiceProfileRevision,
    parameters,
    ...(take.pronunciationRevision === undefined ? {} : { pronunciationRevision: take.pronunciationRevision }),
  }
  const expectedInputFingerprint = await sha256Hex(boundedCanonicalJson(voiceInput))
  if (expectedInputFingerprint !== take.inputFingerprint)
    throw new MediaLifecycleError('invalid_voice', 'Voice take inputFingerprint does not match prepared voice input')

  if (takeSource === 'cloned' && take.rights === undefined)
    throw new MediaLifecycleError('consent_required', 'Cloned voice takes require consent record and rights metadata')

  if (take.rights !== undefined) {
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
 * Records only exact dependency files so unrelated chapter edits leave the candidate reusable.
 */
export async function prepareAuthoringMediaCandidate(
  rawInput: PrepareAuthoringMediaCandidateInput,
): Promise<AuthoringMediaCandidate> {
  // Capture and validate all caller-owned inputs synchronously before the first await.
  const input = capturePrepareInput(rawInput)
  const { root, files, writes, target } = input
  const mergedFiles: Record<string, string> = Object.create(null)
  for (const [k, v] of Object.entries(files))
    mergedFiles[k] = v
  for (const [k, v] of Object.entries(writes))
    mergedFiles[k] = v

  const beforeCatalog = readCatalog(files, root)
  const afterCatalog = readCatalog(mergedFiles, root)
  const localRoot = validateCatalogTransition(beforeCatalog, afterCatalog, target, input.projectId, root, files)
  const asset = afterCatalog.assets.find(item => item.id === target.assetId)
  if (!asset)
    throw new MediaLifecycleError('invalid_catalog', `Catalog is missing target asset: ${target.assetId}`)
  const checkedAsset = readPlainRecord(asset, `asset.${target.assetId}`, ASSET_KEYS)
  boundedCanonicalJson(checkedAsset)
  const assetPath = readSafeMediaPath(checkedAsset.path, 'asset.path')
  const assetSha = readNonEmptyString(checkedAsset.sha256, 'asset.sha256', 64)
  if (!SHA256_HEX_RE.test(assetSha))
    throw new MediaLifecycleError('invalid_media', 'asset.sha256 must be 64 lowercase hex characters')
  const mediaPath = readSafeMediaPath([localRoot, assetPath].filter(Boolean).join('/'), 'mediaPath')

  // Binary media destination must never collide with source files or metadata writes (M13).
  if (Object.hasOwn(files, mediaPath) || Object.hasOwn(writes, mediaPath))
    throw new MediaLifecycleError('invalid_media', `Resolved mediaPath collides with a source or write file: ${mediaPath}`)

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
  ])

  let evidenceDimensions: MediaDimensions | undefined
  let evidenceDurationSec: number | undefined
  let evidenceRights: MediaRights | undefined

  if (target.kind === 'image') {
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
      const beforeScene = parseFrontmatter(Object.hasOwn(files, scenePath) ? files[scenePath] : undefined, scenePath)
      const afterScene = parseFrontmatter(Object.hasOwn(mergedFiles, scenePath) ? mergedFiles[scenePath] : undefined, scenePath)
      if (target.locationId !== undefined
        && beforeScene.data?.linkedLocation !== undefined
        && beforeScene.data.linkedLocation !== target.locationId) {
        throw new MediaLifecycleError('invalid_binding', `Background target locationId conflicts with existing linkedLocation in ${scenePath}`)
      }
      const expectedData: Record<string, unknown> = {
        ...(beforeScene.data ?? { id: target.sceneId, name: target.sceneId }),
        type: 'image',
        assetId: target.assetId,
      }
      if (target.locationId && expectedData.linkedLocation === undefined)
        expectedData.linkedLocation = target.locationId
      delete expectedData.src
      if (!sameCanonical(afterScene.data, expectedData) || afterScene.body !== beforeScene.body || afterScene.data?.id !== target.sceneId)
        throw new MediaLifecycleError('invalid_binding', `Scene binding mismatch in ${scenePath}`)
    }
    else {
      const characterPath = resolveCharacterFilePath(target.characterId, files, root)
      if (!characterPath)
        throw new MediaLifecycleError('invalid_binding', `Missing character file for ${target.characterId}`)
      dependencyPaths.add(characterPath)
      const charFrontmatter = parseFrontmatter(files[characterPath], characterPath).data
      const fallbackId = characterPath.slice(`${root}/characters/`.length).replace(/\.(?:character\.)?md$/, '')
      const declaredId = typeof charFrontmatter?.id === 'string' ? charFrontmatter.id : fallbackId
      if (declaredId !== target.characterId)
        throw new MediaLifecycleError('invalid_binding', `Character file ${characterPath} id (${declaredId}) does not match target.characterId (${target.characterId})`)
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
    const settingsPath = gameSettingsPathForRoot(root)
    dependencyPaths.add(ledgerPath)
    dependencyPaths.add(profilesPath)
    dependencyPaths.add(pronunciationPath)
    dependencyPaths.add(settingsPath)
    dependencyPaths.add(target.sourcePath)
    if (target.speakerId !== 'narrator') {
      const charPath = resolveCharacterFilePath(target.speakerId, files, root)
      if (charPath)
        dependencyPaths.add(charPath)
    }
    if (target.phase === 'registered')
      allowedWritePaths.add(ledgerPath)

    if (!matchesVoiceLineSource(target, files, root, dependencyPaths))
      throw new MediaLifecycleError('source_conflict', `Target voice line source does not match ${target.sourcePath}`)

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

    evidenceRights = await resolveVoiceProfileAndVerifyTake(take, target, files, root, dependencyPaths)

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
      const spokenOverride = beforeVoice.locale.spokenText ?? expExisting.spokenText
      if (spokenOverride === undefined)
        delete expLocale.spokenText
      else
        expLocale.spokenText = spokenOverride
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
      if (beforeVoice.line.speakerId !== target.speakerId)
        throw new MediaLifecycleError('invalid_voice', 'Existing voice ledger speakerId does not match target speakerId')
      const existingDisplayText = beforeVoice.locale.displayText ?? beforeVoice.line.displayText
      if (existingDisplayText !== target.lineText)
        throw new MediaLifecycleError('invalid_voice', 'Existing voice ledger displayText does not match target lineText')
      if (beforeVoice.locale.selectedTake === target.takeId)
        throw new MediaLifecycleError('invalid_voice', 'Voice take is already selected')
      if (!sameCanonical(priorTake, take) || afterVoice.locale.selectedTake !== target.takeId)
        throw new MediaLifecycleError('invalid_voice', 'Selecting a voice take must only update selectedTake to the registered take')
      // Selection MUST leave all catalog files byte-for-byte untouched (M10).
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

  // Enforce S6 joint authority across capability × tool × paths × artifactKind × hostCapabilities.
  const tool = target.kind === 'image' ? 'adopt-media' : 'adopt-voice-take'
  const artifactKind = target.kind === 'image' ? 'media-image' : 'media-voice-take'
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
  options?: MediaLifecycleValidationOptions,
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
  if (rawRoot.startsWith('/') || rawRoot.includes('\\') || /^[a-z]:/iu.test(rawRoot) || rawRoot.split('/').includes('..'))
    throw new MediaLifecycleError('invalid_authority', `Unsafe candidate.baseline.root: ${rawRoot}`)
  const root = resolveVerifierProjectRoot({ 'adv.config.json': JSON.stringify({ root: rawRoot }) })
  if (root !== rawRoot)
    throw new MediaLifecycleError('invalid_authority', `Non-normalized candidate.baseline.root: ${rawRoot}`)
  const dependencies = readPlainRecord(baseline.dependencies, 'candidate.baseline.dependencies')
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
      : evidence.target.phase === 'selected'
        ? path === ledgerForRoot
        : (isCatalogForRoot(path) || path === ledgerForRoot)
    if (!domainAllowed)
      throw new MediaLifecycleError('invalid_authority', `Candidate change path is outside ${evidence.target.kind} target domain: ${path}`)
    if (path === evidence.mediaPath)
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

  if (options !== undefined) {
    const opts = readPlainRecord(options, 'options', ['expectedProjectId', 'workspaceId', 'receipt'])
    if (opts.expectedProjectId !== undefined && opts.expectedProjectId !== projectId)
      throw new MediaLifecycleError('invalid_authority', 'Candidate projectId does not match expectedProjectId')
    if (opts.workspaceId !== undefined && opts.workspaceId !== workspaceId)
      throw new MediaLifecycleError('invalid_authority', 'Candidate workspaceId does not match expected workspaceId')
    if (opts.receipt !== undefined) {
      const receipt = readPlainRecord(opts.receipt, 'receipt', ['candidateId', 'candidateFingerprint', 'projectId', 'workspaceId', 'adoptedAt'])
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
  options?: MediaLifecycleValidationOptions,
): Promise<boolean> {
  const checked = validateCandidateEnvelope(candidate, options)
  const expected = await computeCandidateFingerprint({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    projectId: checked.projectId,
    ...(checked.workspaceId ? { workspaceId: checked.workspaceId } : {}),
    baselineRevision: checked.projectRevision,
    baselineRoot: checked.root,
    evidence: checked.evidence,
    changes: checked.changes,
    dependencies: checked.dependencies,
  })
  return expected === checked.fingerprint
}

/**
 * Determine whether a media candidate can still be reused after subsequent project edits.
 * Evaluates read-only dependencies BEFORE returning `already_adopted` so deleted profiles,
 * dictionaries, dialogue, or revoked consent records are always surfaced as `stale` (M11).
 */
export function evaluateMediaCandidateReuse(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
  options?: MediaLifecycleValidationOptions,
): MediaCandidateReuseResult {
  const checked = validateCandidateEnvelope(candidate, options)
  const files = readPlainRecord(currentFiles, 'currentFiles')
  const changePathSet = new Set(checked.changes.map(change => change.path))

  const allWritesAdopted = checked.changes.every((change) => {
    const actual = Object.hasOwn(files, change.path) ? readOwnDataProperty(files, change.path) : null
    return actual === change.after
  })

  if (allWritesAdopted) {
    const changedReadDeps: string[] = []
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

  const changedDependencies: string[] = []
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
 * Refuses cross-project/forged candidates, refuses to overwrite subsequent external edits,
 * and unconditionally preserves binary media bytes.
 */
export function planMediaCandidateUndo(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
  options?: MediaLifecycleValidationOptions,
): MediaCandidateUndoPlan {
  const checked = validateCandidateEnvelope(candidate, options)
  const files = readPlainRecord(currentFiles, 'currentFiles')
  const changes: MediaFileChange[] = []
  for (const change of checked.changes) {
    if (change.path === checked.evidence.mediaPath)
      throw new MediaLifecycleError('invalid_media', `Undo cannot target preserved mediaPath: ${change.path}`)
    const actual = Object.hasOwn(files, change.path) ? readOwnDataProperty(files, change.path) : null
    if (actual !== change.after)
      throw new MediaLifecycleError('source_conflict', `Cannot undo media candidate because file changed: ${change.path}`)
    changes.push({
      path: change.path,
      before: change.after,
      after: change.before,
    })
  }
  return deepFreezeMedia({
    changes,
    preservedMediaPaths: [checked.evidence.mediaPath],
  })
}
