import type { AgentRevisionScheme } from '../proposals/fingerprints'
import type { JointHostCapability } from './authority'
import type {
  AuthoringMediaCandidate,
  MediaDimensions,
  MediaFileChange,
  MediaImageMimeType,
  MediaOriginKind,
  MediaRights,
  MediaTarget,
  MediaVerificationSource,
  MediaVoiceMimeType,
} from './contracts'
import { JSON_SCHEMA, load } from 'js-yaml'
import { computeCandidateFingerprint, computeCanonicalProjectRevision } from '../proposals/fingerprints'
import { computeAgentProjectRevision } from '../proposals/review'
import { isSafeVerifierReadPath, isSafeVerifierWritePath, resolveVerifierProjectRoot } from '../verifier/paths'
import { assertJointAuthority } from './authority'
import {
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
} from './contracts'

export interface PrepareAuthoringMediaCandidateInput {
  readonly id?: string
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

export type MediaCandidateReuseResult
  = | { readonly status: 'reusable' }
    | { readonly status: 'already_adopted' }
    | { readonly status: 'stale', readonly changedDependencies: readonly string[] }

export interface MediaCandidateUndoPlan {
  readonly changes: readonly MediaFileChange[]
  /** Binary media files are preserved unconditionally on undo. */
  readonly preservedMediaPaths: readonly string[]
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/
const UUID_ID_LINE_RE = /^line_[a-f0-9-]{36}$/
const UUID_ID_TAKE_RE = /^take_[a-f0-9-]{36}$/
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

const textEncoder = new TextEncoder()

function parseJsonObject(content: string, label: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_catalog', `Malformed JSON in ${label}`, { cause })
  }
  return readPlainRecord(parsed, label)
}

function sameCanonical(left: unknown, right: unknown): boolean {
  return boundedCanonicalJson(left) === boundedCanonicalJson(right)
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
  let parsed: unknown
  try {
    parsed = load(match[1]!, { schema: JSON_SCHEMA })
  }
  catch (cause) {
    throw new MediaLifecycleError('invalid_binding', `Invalid YAML frontmatter in ${label}`, { cause })
  }
  return {
    data: readPlainRecord(parsed, `${label} frontmatter`),
    body: content.slice(match[0].length),
  }
}

function snapshotFileMap(value: unknown, label: string, maxFiles: number, maxTotalBytes: number): Record<string, string> {
  const raw = readPlainRecord(value, label)
  const keys = Object.keys(raw).sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  if (keys.length > maxFiles)
    throw new MediaLifecycleError('invalid_input', `${label} exceeds max file count (${maxFiles})`)
  const files: Record<string, string> = {}
  let totalBytes = 0
  for (const path of keys) {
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

function readCatalog(files: Readonly<Record<string, string>>, root: string) {
  const mainPath = catalogPathForRoot(root)
  const rootDoc = Object.hasOwn(files, mainPath) ? parseJsonObject(files[mainPath]!, mainPath) : undefined
  const documents: Record<string, Record<string, unknown>> = {}
  const assets: Record<string, unknown>[] = []
  if (!rootDoc)
    return { mainPath, rootDoc, documents, assets }

  if (rootDoc.schemaVersion !== 2 || Array.isArray(rootDoc.assets) === Array.isArray(rootDoc.includes))
    throw new MediaLifecycleError('invalid_catalog', 'Asset catalog must use schemaVersion 2 with either assets or includes')
  documents[mainPath] = rootDoc

  if (Array.isArray(rootDoc.assets)) {
    const rawAssets = readPlainArray(rootDoc.assets, `${mainPath}.assets`, MEDIA_HARD_LIMITS.maxCatalogAssets)
    assets.push(...rawAssets.map((item, i) => readPlainRecord(item, `${mainPath}.assets[${i}]`)))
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
      if (fragment.schemaVersion !== 2 || !Array.isArray(fragment.assets))
        throw new MediaLifecycleError('invalid_catalog', `Invalid catalog fragment: ${fullPath}`)
      documents[fullPath] = fragment
      const fragmentAssets = readPlainArray(fragment.assets, `${fullPath}.assets`, MEDIA_HARD_LIMITS.maxCatalogAssets)
      assets.push(...fragmentAssets.map((item, j) => readPlainRecord(item, `${fullPath}.assets[${j}]`)))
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
  return { mainPath, rootDoc, documents, assets }
}

function validateCatalogTransition(
  before: ReturnType<typeof readCatalog>,
  after: ReturnType<typeof readCatalog>,
  assetId: string,
  projectId: string,
  root: string,
): string {
  if (!after.rootDoc)
    throw new MediaLifecycleError('invalid_catalog', `Missing resulting catalog ${after.mainPath}`)
  const expectedBase: Record<string, unknown> = before.rootDoc
    ? omitKeys(before.rootDoc, ['assets', 'includes'])
    : { schemaVersion: 2, id: projectId, defaultProfile: 'local', profiles: {} }
  const profiles = before.rootDoc?.profiles
    ? { ...readPlainRecord(before.rootDoc.profiles, 'catalog.profiles') }
    : {}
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

  const originalIncludes = before.rootDoc?.includes
  if (Array.isArray(originalIncludes)) {
    if (!Array.isArray(after.rootDoc.includes)
      || after.rootDoc.includes.length > originalIncludes.length + 1
      || !sameCanonical(after.rootDoc.includes.slice(0, originalIncludes.length), originalIncludes)) {
      throw new MediaLifecycleError('invalid_catalog', 'Existing catalog includes cannot be reordered or removed')
    }
  }
  if (before.rootDoc && Array.isArray(before.rootDoc.assets) !== Array.isArray(after.rootDoc.assets))
    throw new MediaLifecycleError('invalid_catalog', 'Catalog storage layout (assets vs includes) cannot change')

  for (const [path, doc] of Object.entries(after.documents)) {
    if (path === after.mainPath)
      continue
    const prevDoc = before.documents[path]
    if (!sameCanonical(omitKeys(doc, ['assets']), prevDoc ? omitKeys(prevDoc, ['assets']) : { schemaVersion: 2 }))
      throw new MediaLifecycleError('invalid_catalog', `Unrelated metadata changed in catalog fragment: ${path}`)
  }

  const unchangedBefore = before.assets.filter(item => item.id !== assetId)
  const unchangedAfter = after.assets.filter(item => item.id !== assetId)
  if (!sameCanonical(unchangedBefore, unchangedAfter))
    throw new MediaLifecycleError('invalid_catalog', 'Unrelated catalog asset entries cannot change')

  const localProfile = readPlainRecord(readPlainRecord(after.rootDoc.profiles, 'catalog.profiles').local, 'catalog.profiles.local')
  if (localProfile.provider !== 'project')
    throw new MediaLifecycleError('invalid_catalog', 'Local catalog profile must use provider "project"')
  return typeof localProfile.root === 'string' && localProfile.root ? readSafeMediaPath(localProfile.root, 'catalog.profiles.local.root') : ''
}

function readVoiceLedgerBinding(
  files: Readonly<Record<string, string>>,
  ledgerPath: string,
  target: Extract<MediaTarget, { kind: 'voice' }>,
) {
  const ledger = Object.hasOwn(files, ledgerPath)
    ? parseJsonObject(files[ledgerPath]!, ledgerPath)
    : { schemaVersion: 1, lines: {} }
  if (ledger.schemaVersion !== 1)
    throw new MediaLifecycleError('invalid_voice', 'voice-ledger.json must use schemaVersion 1')
  const lines = readPlainRecord(ledger.lines ?? {}, 'voiceLedger.lines')
  const line = readPlainRecord(lines[target.lineId] ?? {}, `voiceLedger.lines.${target.lineId}`)
  const locales = readPlainRecord(line.locales ?? {}, `voiceLedger.lines.${target.lineId}.locales`)
  const locale = readPlainRecord(locales[target.locale] ?? { selectedTake: null, takes: [] }, `voiceLedger.locales.${target.locale}`)
  const takes = readPlainArray(locale.takes ?? [], 'voiceLedger.takes', MEDIA_HARD_LIMITS.maxVoiceTakesPerLineLocale)
    .map((item, i) => readPlainRecord(item, `voiceLedger.takes[${i}]`))
  return { ledger, lines, line, locales, locale, takes }
}

function speakerMatches(declared: string, speakerId: string, files: Readonly<Record<string, string>>, root: string): boolean {
  if (declared === speakerId)
    return true
  const prefix = `${root}/characters/`
  const matches: string[] = []
  for (const [path, source] of Object.entries(files)) {
    if (!path.startsWith(prefix))
      continue
    const fileMatch = /^([^/]+)\.(?:character\.)?md$/.exec(path.slice(prefix.length))
    if (!fileMatch)
      continue
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
    if (!header)
      continue
    try {
      const data = readPlainRecord(load(header[1]!, { schema: JSON_SCHEMA }), `${path} frontmatter`)
      const id = typeof data.id === 'string' ? data.id : fileMatch[1]!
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

function matchesVoiceLineSource(
  target: Extract<MediaTarget, { kind: 'voice' }>,
  files: Readonly<Record<string, string>>,
  root: string,
): boolean {
  const source = Object.hasOwn(files, target.sourcePath) ? files[target.sourcePath] : undefined
  if (source === undefined)
    return false
  try {
    if (target.sourcePath.endsWith('.adv.md')) {
      const marker = `{#${target.lineId}}`
      if (target.sourceSpan) {
        const rows = source.split(/\r?\n/)
        const quoted = target.sourceSpan.text.replace(/\r?\n/g, '\n')
        return target.sourceSpan.line >= 1
          && target.sourceSpan.endLine >= target.sourceSpan.line
          && target.sourceSpan.endLine <= rows.length
          && rows.slice(target.sourceSpan.line - 1, target.sourceSpan.endLine).join('\n') === quoted
          && quoted.split(marker).length === 2
      }
      return source.split(marker).length === 2 && source.includes(target.lineText)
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
      && speakerMatches(row.speakerId, target.speakerId, files, root)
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
      const checked = readPlainRecord(source, 'target', ['kind', 'role', 'assetId', 'sceneId', 'locationId'])
      return {
        kind: 'image',
        role: 'background',
        assetId: readNonEmptyString(checked.assetId, 'target.assetId'),
        sceneId: readNonEmptyString(checked.sceneId, 'target.sceneId'),
        ...(checked.locationId !== undefined ? { locationId: readNonEmptyString(checked.locationId, 'target.locationId') } : {}),
      }
    }
    const checked = readPlainRecord(source, 'target', ['kind', 'role', 'assetId', 'characterId', 'expression'])
    const expression = readNonEmptyString(checked.expression, 'target.expression')
    return {
      kind: 'image',
      role,
      assetId: readNonEmptyString(checked.assetId, 'target.assetId'),
      characterId: readNonEmptyString(checked.characterId, 'target.characterId'),
      expression: role === 'character' ? 'default' : expression,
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
  const lineId = readNonEmptyString(checked.lineId, 'target.lineId')
  const takeId = readNonEmptyString(checked.takeId, 'target.takeId')
  if (!UUID_ID_LINE_RE.test(lineId) || !UUID_ID_TAKE_RE.test(takeId))
    throw new MediaLifecycleError('invalid_voice', 'Invalid stable lineId or takeId format')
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
    assetId: readNonEmptyString(checked.assetId, 'target.assetId'),
    lineId,
    locale: readNonEmptyString(checked.locale, 'target.locale', MEDIA_HARD_LIMITS.maxLocaleLength),
    takeId,
    speakerId: readNonEmptyString(checked.speakerId, 'target.speakerId'),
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
  const capability = rootObj.capability === undefined
    ? (originKind === 'manual-import' ? 'manual-import' : 'dispatch-media-job')
    : readNonEmptyString(rootObj.capability, 'capability')
  const allowedCapabilities = rootObj.allowedCapabilities === undefined
    ? undefined
    : readPlainArray(rootObj.allowedCapabilities, 'allowedCapabilities', 64).map((item, i) => readNonEmptyString(item, `allowedCapabilities[${i}]`))
  const hostCapabilities = readPlainArray(rootObj.hostCapabilities, 'hostCapabilities', 32).map(
    (item, i) => readNonEmptyString(item, `hostCapabilities[${i}]`) as JointHostCapability,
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
  const mergedFiles: Record<string, string> = { ...files, ...writes }

  const beforeCatalog = readCatalog(files, root)
  const afterCatalog = readCatalog(mergedFiles, root)
  const localRoot = validateCatalogTransition(beforeCatalog, afterCatalog, target.assetId, input.projectId, root)
  const asset = afterCatalog.assets.find(item => item.id === target.assetId)
  if (!asset)
    throw new MediaLifecycleError('invalid_catalog', `Catalog is missing target asset: ${target.assetId}`)
  const checkedAsset = readPlainRecord(asset, `asset.${target.assetId}`, ASSET_KEYS)
  const assetPath = readSafeMediaPath(checkedAsset.path, 'asset.path')
  const assetSha = readNonEmptyString(checkedAsset.sha256, 'asset.sha256', 64)
  if (!SHA256_HEX_RE.test(assetSha))
    throw new MediaLifecycleError('invalid_media', 'asset.sha256 must be 64 lowercase hex characters')
  const mediaPath = [localRoot, assetPath].filter(Boolean).join('/')

  const allowedWritePaths = new Set(Object.keys(afterCatalog.documents))
  const dependencyPaths = new Set<string>([
    ...Object.keys(beforeCatalog.documents),
    ...Object.keys(afterCatalog.documents),
    'adv.config.json',
  ])

  let evidenceDimensions: MediaDimensions | undefined
  let evidenceDurationSec: number | undefined
  let evidenceRights: MediaRights | undefined

  if (target.kind === 'image') {
    const mimeType = readMember(checkedAsset.mimeType, MEDIA_IMAGE_MIME_TYPES, 'asset.mimeType') as MediaImageMimeType
    const width = input.dimensions?.width ?? readPositiveInt(checkedAsset.width, 'asset.width', MEDIA_HARD_LIMITS.maxImageDimension)
    const height = input.dimensions?.height ?? readPositiveInt(checkedAsset.height, 'asset.height', MEDIA_HARD_LIMITS.maxImageDimension)
    if (width !== readPositiveInt(checkedAsset.width, 'asset.width', MEDIA_HARD_LIMITS.maxImageDimension)
      || height !== readPositiveInt(checkedAsset.height, 'asset.height', MEDIA_HARD_LIMITS.maxImageDimension)) {
      throw new MediaLifecycleError('invalid_media', 'Decoded dimensions do not match catalog asset metadata')
    }
    if (checkedAsset.type !== 'image' || width * height > MEDIA_HARD_LIMITS.maxImagePixels)
      throw new MediaLifecycleError('invalid_media', 'Invalid image asset metadata or pixel count')
    evidenceDimensions = { width, height }
    void mimeType

    if (target.role === 'background') {
      if (checkedAsset.kind !== 'background' || checkedAsset.sceneId !== target.sceneId)
        throw new MediaLifecycleError('invalid_binding', 'Background asset metadata does not match target sceneId')
      const scenePath = `${root}/scenes/${target.sceneId}.md`
      allowedWritePaths.add(scenePath)
      dependencyPaths.add(scenePath)
      const beforeScene = parseFrontmatter(Object.hasOwn(files, scenePath) ? files[scenePath] : undefined, scenePath)
      const afterScene = parseFrontmatter(Object.hasOwn(mergedFiles, scenePath) ? mergedFiles[scenePath] : undefined, scenePath)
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
      const characterPath = `${root}/characters/${target.characterId}.character.md`
      if (!Object.hasOwn(files, characterPath))
        throw new MediaLifecycleError('invalid_binding', `Missing character file: ${characterPath}`)
      dependencyPaths.add(characterPath)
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
    allowedWritePaths.add(ledgerPath)
    dependencyPaths.add(ledgerPath)
    dependencyPaths.add(profilesPath)
    dependencyPaths.add(pronunciationPath)
    dependencyPaths.add(settingsPath)
    dependencyPaths.add(target.sourcePath)
    if (target.speakerId !== 'narrator')
      dependencyPaths.add(`${root}/characters/${target.speakerId}.character.md`)

    if (!matchesVoiceLineSource(target, files, root))
      throw new MediaLifecycleError('source_conflict', `Target voice line source does not match ${target.sourcePath}`)

    const beforeVoice = readVoiceLedgerBinding(files, ledgerPath, target)
    const afterVoice = readVoiceLedgerBinding(mergedFiles, ledgerPath, target)
    const rawTake = afterVoice.takes.find(item => item.id === target.takeId)
    if (!rawTake)
      throw new MediaLifecycleError('invalid_voice', `Missing voice take ${target.takeId} in ledger`)
    const take = readPlainRecord(rawTake, `voiceTake.${target.takeId}`, VOICE_TAKE_KEYS)
    const mimeType = readMember(checkedAsset.mimeType, MEDIA_VOICE_MIME_TYPES, 'asset.mimeType') as MediaVoiceMimeType
    void mimeType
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
      || take.sha256 !== assetSha
      || (take.source !== 'system' && take.source !== 'recorded')) {
      throw new MediaLifecycleError('invalid_voice', 'Voice take metadata does not match catalog asset or speaker')
    }
    if (!SHA256_HEX_RE.test(String(take.inputFingerprint)) || !SHA256_HEX_RE.test(String(take.voiceProfileRevision)))
      throw new MediaLifecycleError('invalid_voice', 'Voice take requires valid inputFingerprint and voiceProfileRevision')
    if (!Number.isFinite(Date.parse(readNonEmptyString(take.createdAt, 'take.createdAt'))))
      throw new MediaLifecycleError('invalid_voice', 'Voice take createdAt must be a valid ISO timestamp')

    if (take.rights !== undefined) {
      evidenceRights = parseMediaRights(take.rights)
      if (!Object.hasOwn(files, evidenceRights.consentRecord))
        throw new MediaLifecycleError('consent_required', `Missing consent record: ${evidenceRights.consentRecord}`)
      dependencyPaths.add(evidenceRights.consentRecord)
    }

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
      const expectedLedger = structuredClone(beforeVoice.ledger)
      const expLines = readPlainRecord(expectedLedger.lines ?? {}, 'expected.lines')
      const expExisting = readPlainRecord(expLines[target.lineId] ?? {}, 'expected.line')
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
          ...readPlainRecord(expExisting.locales ?? {}, 'expected.locales'),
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
      if (!sameCanonical(priorTake, take) || afterVoice.locale.selectedTake !== target.takeId)
        throw new MediaLifecycleError('invalid_voice', 'Selecting a voice take must only update selectedTake to the registered take')
      if (!sameCanonical(beforeCatalog.assets, afterCatalog.assets))
        throw new MediaLifecycleError('invalid_voice', 'Selecting a voice take must not mutate catalog assets')
      const expectedLedger = structuredClone(beforeVoice.ledger)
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
  const operations: Record<string, 'create' | 'modify' | 'delete'> = {}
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
  const dependencies: Record<string, string | null> = {}
  for (const path of [...dependencyPaths].sort((left, right) => left < right ? -1 : left > right ? 1 : 0))
    dependencies[path] = Object.hasOwn(files, path) ? files[path]! : null

  const fingerprint = await computeCandidateFingerprint({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    projectId: input.projectId,
    baselineRevision: revision,
    evidence,
    changes,
    dependencies,
  })
  const id = input.id ?? `media_${fingerprint.slice(7, 23)}`

  return deepFreezeMedia({
    schemaVersion: MEDIA_SCHEMA_VERSION,
    id,
    projectId: input.projectId,
    origin: {
      kind: input.originKind,
      ...(input.jobId ? { jobId: input.jobId } : {}),
    },
    baseline: {
      revisionScheme: scheme,
      projectRevision: revision,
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

/**
 * Determine whether a media candidate can still be reused after subsequent project edits.
 * Unrelated chapter prose changes do NOT invalidate the candidate because only true
 * read/write dependencies are recorded in `baseline.dependencies`.
 */
export function evaluateMediaCandidateReuse(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
): MediaCandidateReuseResult {
  const files = readPlainRecord(currentFiles, 'currentFiles')
  const alreadyAdopted = candidate.changes.every((change) => {
    const actual = Object.hasOwn(files, change.path) ? readOwnDataProperty(files, change.path) : null
    return actual === change.after
  })
  if (alreadyAdopted)
    return Object.freeze({ status: 'already_adopted' })

  const changedDependencies: string[] = []
  for (const [path, expected] of Object.entries(candidate.baseline.dependencies)) {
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
 * Refuses to overwrite subsequent external edits and unconditionally preserves binary media bytes.
 */
export function planMediaCandidateUndo(
  candidate: AuthoringMediaCandidate,
  currentFiles: Readonly<Record<string, string>>,
): MediaCandidateUndoPlan {
  const files = readPlainRecord(currentFiles, 'currentFiles')
  const changes: MediaFileChange[] = []
  for (const change of candidate.changes) {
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
    preservedMediaPaths: [candidate.evidence.mediaPath],
  })
}
