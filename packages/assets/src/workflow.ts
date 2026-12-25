export const ADV_ASSET_GENERATION_SCHEMA_VERSION = 1 as const
export const ADV_ASSET_GENERATION_RECEIPT_SCHEMA_VERSION = 1 as const

export type AdvAssetGenerationKind = 'background' | 'cg' | 'character' | 'expression'
export type AdvAssetGenerationTaskStatus
  = | 'planned'
    | 'running'
    | 'unknown'
    | 'generated'
    | 'reviewed'
    | 'accepted'
    | 'registered'
    | 'cancelled'
    | 'failed'
export type AdvAssetGenerationCandidateStatus = 'generated' | 'rejected' | 'accepted'
export type AdvAssetGenerationChargeState = 'unbilled' | 'reserved' | 'settled' | 'unknown' | 'refunded'
export type AdvAssetReferenceRole = 'identity' | 'style' | 'pose' | 'composition'

export interface AdvAssetGenerationExecutor {
  id: string
  model?: string
  revision?: string
}

export interface AdvAssetGenerationTarget {
  width: number
  height: number
  aspectRatio: string
}

export interface AdvAssetReferenceImage {
  assetId?: string
  path: string
  sha256: string
  role?: AdvAssetReferenceRole
}

export interface AdvAssetGenerationBudget {
  maxCandidates: number
  maxCostMicros?: number
  allowUnknownCost: boolean
}

export interface AdvAssetGenerationCandidate {
  id: string
  path: string
  sha256: string
  bytes: number
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  width: number
  height: number
  executor: AdvAssetGenerationExecutor
  status: AdvAssetGenerationCandidateStatus
  createdAt: string
  reviewedAt?: string
  rejectionReason?: string
}

export interface AdvAssetGenerationRegistration {
  assetPath: string
  manifestPath: string
  scenePath?: string
  characterPath?: string
  receiptPath: string
  registeredAt: string
}

export interface AdvAssetGenerationTask {
  schemaVersion: typeof ADV_ASSET_GENERATION_SCHEMA_VERSION
  id: string
  projectId: string
  kind: AdvAssetGenerationKind
  sceneId?: string
  cgId?: string
  characterId?: string
  expression?: string
  batchId?: string
  assetId: string
  prompt: string
  promptVersion?: string
  target: AdvAssetGenerationTarget
  status: AdvAssetGenerationTaskStatus
  createdAt: string
  updatedAt: string
  candidates: AdvAssetGenerationCandidate[]
  registration?: AdvAssetGenerationRegistration
  referenceImages?: AdvAssetReferenceImage[]
  budget?: AdvAssetGenerationBudget
  chargeState?: AdvAssetGenerationChargeState
  spentCostMicros?: number
  reservedCostMicros?: number
  idempotencyKey?: string
  inputFingerprint?: string
  remoteJobId?: string
  errorCode?: string
  cancelledAt?: string
  cancelReason?: string
}

export interface CreateAdvAssetGenerationTaskInput {
  id: string
  projectId: string
  kind?: AdvAssetGenerationKind
  sceneId?: string
  cgId?: string
  characterId?: string
  expression?: string
  batchId?: string
  assetId?: string
  prompt: string
  promptVersion?: string
  width: number
  height: number
  createdAt: string
  referenceImages?: AdvAssetReferenceImage[]
  budget?: AdvAssetGenerationBudget
  idempotencyKey?: string
  inputFingerprint?: string
}

export interface CreateAdvExpressionBatchInput {
  projectId: string
  batchId: string
  characterId: string
  basePrompt: string
  expressions: Array<string | { expression: string, prompt?: string }>
  width: number
  height: number
  createdAt: string
  promptVersion?: string
  referenceImages?: AdvAssetReferenceImage[]
  budget?: AdvAssetGenerationBudget
}

export interface AddAdvAssetGenerationCandidateInput {
  id: string
  path: string
  sha256: string
  bytes: number
  mimeType: AdvAssetGenerationCandidate['mimeType']
  width: number
  height: number
  executor: AdvAssetGenerationExecutor
  createdAt: string
}

export interface AdvAssetGenerationReceipt {
  schemaVersion: typeof ADV_ASSET_GENERATION_RECEIPT_SCHEMA_VERSION
  taskId: string
  projectId: string
  kind: AdvAssetGenerationKind
  sceneId?: string
  cgId?: string
  characterId?: string
  expression?: string
  batchId?: string
  assetId: string
  prompt: string
  promptVersion?: string
  target: AdvAssetGenerationTarget
  candidate: Omit<AdvAssetGenerationCandidate, 'status' | 'rejectionReason'>
  registration: AdvAssetGenerationRegistration
  referenceImages?: AdvAssetReferenceImage[]
  idempotencyKey?: string
  inputFingerprint?: string
}

export interface AdvAssetCandidateComparisonItem {
  id: string
  path: string
  status: AdvAssetGenerationCandidateStatus
  width: number
  height: number
  aspectRatio: string
  matchesTargetSize: boolean
  aspectRatioDelta: number
  bytes: number
  mimeType: AdvAssetGenerationCandidate['mimeType']
  sha256: string
  executor: AdvAssetGenerationExecutor
  createdAt: string
  reviewedAt?: string
  rejectionReason?: string
}

export interface AdvAssetCandidateComparison {
  taskId: string
  kind: AdvAssetGenerationKind
  assetId: string
  target: AdvAssetGenerationTarget
  status: AdvAssetGenerationTaskStatus
  chargeState: AdvAssetGenerationChargeState
  candidateCount: number
  candidates: AdvAssetCandidateComparisonItem[]
}

const SAFE_ID_RE = /^[a-z0-9][a-z0-9._-]*$/u
const SHA256_RE = /^[a-f0-9]{64}$/u
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u
const MIME_TYPES = new Set<AdvAssetGenerationCandidate['mimeType']>([
  'image/jpeg',
  'image/png',
  'image/webp',
])
const GENERATION_KINDS = new Set<AdvAssetGenerationKind>(['background', 'cg', 'character', 'expression'])
const REFERENCE_ROLES = new Set<AdvAssetReferenceRole>(['identity', 'style', 'pose', 'composition'])
const CHARGE_STATES = new Set<AdvAssetGenerationChargeState>(['unbilled', 'reserved', 'settled', 'unknown', 'refunded'])
const TASK_STATUSES = new Set<AdvAssetGenerationTaskStatus>([
  'planned',
  'running',
  'unknown',
  'generated',
  'reviewed',
  'accepted',
  'registered',
  'cancelled',
  'failed',
])
const CANDIDATE_STATUSES = new Set<AdvAssetGenerationCandidateStatus>(['generated', 'rejected', 'accepted'])

function fail(message: string, code = 'ADV_ASSET_WORKFLOW_INVALID'): never {
  throw new Error(`${code}: ${message}`)
}

function assertSafeId(value: string, label: string) {
  if (!SAFE_ID_RE.test(value))
    fail(`${label} must use lowercase letters, digits, dots, underscores, or hyphens`)
}

function assertNonEmpty(value: string, label: string) {
  if (!value.trim())
    fail(`${label} must not be empty`)
}

function assertPositiveInteger(value: number, label: string) {
  if (!Number.isInteger(value) || value <= 0)
    fail(`${label} must be a positive integer`)
}

function assertIsoDate(value: string, label: string) {
  if (!ISO_DATE_RE.test(value) || Number.isNaN(Date.parse(value)))
    fail(`${label} must be an ISO UTC timestamp`)
}

function normalizeProjectPath(path: string) {
  const normalized = path.replaceAll('\\', '/')
  const segments = normalized.split('/').filter(segment => segment && segment !== '.')
  if (normalized.startsWith('/') || segments.length === 0 || segments.includes('..'))
    fail(`path must be project-relative: ${path}`)
  return segments.join('/')
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = left
  let b = right
  while (b !== 0)
    [a, b] = [b, a % b]
  return a
}

function formatAspectRatio(width: number, height: number): string {
  const divisor = greatestCommonDivisor(width, height)
  return `${width / divisor}:${height / divisor}`
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object')
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map(canonicalize).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).filter(key => record[key] !== undefined).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`
}

/** Pure-JS deterministic fingerprint (JSC-compatible, no node:crypto). */
function computeInputFingerprint(payload: Record<string, unknown>): string {
  const text = canonicalize(payload)
  let h1 = 0x811C9DC5
  let h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code + i
    h2 = Math.imul(h2, 0x85EBCA6B)
  }
  return `fnv1a64:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

function validateReferenceImages(refs: readonly AdvAssetReferenceImage[] | undefined): AdvAssetReferenceImage[] | undefined {
  if (refs === undefined)
    return undefined
  if (!Array.isArray(refs) || refs.length > 16)
    fail('referenceImages must be an array with at most 16 items')
  return refs.map((ref, index) => {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref))
      fail(`referenceImages[${index}] must be an object`)
    const path = normalizeProjectPath(ref.path)
    if (!SHA256_RE.test(ref.sha256))
      fail(`referenceImages[${index}].sha256 must be a lowercase SHA-256 digest`)
    if (ref.role !== undefined && !REFERENCE_ROLES.has(ref.role))
      fail(`referenceImages[${index}].role must be identity, style, pose, or composition`)
    if (ref.assetId !== undefined)
      assertNonEmpty(ref.assetId, `referenceImages[${index}].assetId`)
    return {
      ...(ref.assetId !== undefined ? { assetId: ref.assetId } : {}),
      path,
      sha256: ref.sha256,
      ...(ref.role !== undefined ? { role: ref.role } : {}),
    }
  })
}

function validateBudget(budget: AdvAssetGenerationBudget | undefined): AdvAssetGenerationBudget | undefined {
  if (budget === undefined)
    return undefined
  if (!Number.isInteger(budget.maxCandidates) || budget.maxCandidates <= 0 || budget.maxCandidates > 64)
    fail('budget.maxCandidates must be an integer between 1 and 64')
  if (budget.maxCostMicros !== undefined && (!Number.isInteger(budget.maxCostMicros) || budget.maxCostMicros < 0))
    fail('budget.maxCostMicros must be a non-negative integer')
  if (typeof budget.allowUnknownCost !== 'boolean')
    fail('budget.allowUnknownCost must be a boolean')
  return {
    maxCandidates: budget.maxCandidates,
    ...(budget.maxCostMicros !== undefined ? { maxCostMicros: budget.maxCostMicros } : {}),
    allowUnknownCost: budget.allowUnknownCost,
  }
}

function validateKindTargets(kind: AdvAssetGenerationKind, target: { sceneId?: string, cgId?: string, characterId?: string, expression?: string }): string {
  if (kind === 'background') {
    if (!target.sceneId)
      fail('background task requires sceneId')
    assertSafeId(target.sceneId, 'scene id')
    return `background/${target.sceneId}`
  }
  if (kind === 'cg') {
    if (!target.cgId)
      fail('cg task requires cgId')
    assertSafeId(target.cgId, 'cg id')
    return `cg/${target.cgId}`
  }
  if (kind === 'character') {
    if (!target.characterId)
      fail('character task requires characterId')
    assertSafeId(target.characterId, 'character id')
    if (target.expression !== undefined)
      assertSafeId(target.expression, 'expression')
    return `character/${target.characterId}/${target.expression ?? 'default'}`
  }
  if (!target.characterId)
    fail('expression task requires characterId')
  if (!target.expression)
    fail('expression task requires expression')
  assertSafeId(target.characterId, 'character id')
  assertSafeId(target.expression, 'expression')
  return `character/${target.characterId}/${target.expression}`
}

function cloneTask(task: AdvAssetGenerationTask): AdvAssetGenerationTask {
  return {
    ...task,
    target: { ...task.target },
    candidates: task.candidates.map(candidate => ({
      ...candidate,
      executor: { ...candidate.executor },
    })),
    ...(task.registration ? { registration: { ...task.registration } } : {}),
    ...(task.referenceImages ? { referenceImages: task.referenceImages.map(ref => ({ ...ref })) } : {}),
    ...(task.budget ? { budget: { ...task.budget } } : {}),
  }
}

export function advAssetGenerationTaskDirectory(taskId: string) {
  assertSafeId(taskId, 'task id')
  return `.adv/generated/tasks/${taskId}`
}

export function advAssetGenerationCandidateDirectory(taskId: string) {
  return `${advAssetGenerationTaskDirectory(taskId)}/candidates`
}

export function advAssetGenerationTaskPath(taskId: string) {
  return `${advAssetGenerationTaskDirectory(taskId)}/task.json`
}

export function assertAdvAssetGenerationCandidatePath(taskId: string, path: string) {
  const normalized = normalizeProjectPath(path)
  const prefix = `${advAssetGenerationCandidateDirectory(taskId)}/`
  if (!normalized.startsWith(prefix) || normalized.length === prefix.length)
    fail(`candidate path must be owned by task "${taskId}"`)
  return normalized
}

export function createAdvAssetGenerationTask(input: CreateAdvAssetGenerationTaskInput): AdvAssetGenerationTask {
  assertSafeId(input.id, 'task id')
  assertNonEmpty(input.projectId, 'project id')
  const kind = input.kind ?? 'background'
  if (!GENERATION_KINDS.has(kind))
    fail(`unsupported asset generation kind: ${kind}`)
  const defaultAssetId = validateKindTargets(kind, input)
  if (input.batchId !== undefined)
    assertSafeId(input.batchId, 'batch id')
  assertNonEmpty(input.prompt, 'prompt')
  assertPositiveInteger(input.width, 'target width')
  assertPositiveInteger(input.height, 'target height')
  assertIsoDate(input.createdAt, 'createdAt')
  const referenceImages = validateReferenceImages(input.referenceImages)
  const budget = validateBudget(input.budget)
  const prompt = input.prompt.trim()
  const assetId = input.assetId ?? defaultAssetId
  assertNonEmpty(assetId, 'asset id')
  const inputFingerprint = input.inputFingerprint ?? computeInputFingerprint({
    projectId: input.projectId,
    kind,
    sceneId: input.sceneId,
    cgId: input.cgId,
    characterId: input.characterId,
    expression: input.expression,
    assetId,
    prompt,
    promptVersion: input.promptVersion,
    width: input.width,
    height: input.height,
    referenceImages,
  })

  return {
    schemaVersion: ADV_ASSET_GENERATION_SCHEMA_VERSION,
    id: input.id,
    projectId: input.projectId,
    kind,
    ...(input.sceneId !== undefined ? { sceneId: input.sceneId } : {}),
    ...(input.cgId !== undefined ? { cgId: input.cgId } : {}),
    ...(input.characterId !== undefined ? { characterId: input.characterId } : {}),
    ...(input.expression !== undefined ? { expression: input.expression } : {}),
    ...(input.batchId !== undefined ? { batchId: input.batchId } : {}),
    assetId,
    prompt,
    ...(input.promptVersion !== undefined ? { promptVersion: input.promptVersion } : {}),
    target: {
      width: input.width,
      height: input.height,
      aspectRatio: formatAspectRatio(input.width, input.height),
    },
    status: 'planned',
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    candidates: [],
    ...(referenceImages !== undefined ? { referenceImages } : {}),
    ...(budget !== undefined ? { budget, chargeState: 'unbilled' as const } : {}),
    ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(kind !== 'background' || input.inputFingerprint !== undefined || referenceImages !== undefined || budget !== undefined
      ? { inputFingerprint }
      : {}),
  }
}

export function createAdvExpressionBatchTasks(input: CreateAdvExpressionBatchInput): AdvAssetGenerationTask[] {
  assertNonEmpty(input.projectId, 'project id')
  assertSafeId(input.batchId, 'batch id')
  assertSafeId(input.characterId, 'character id')
  assertNonEmpty(input.basePrompt, 'basePrompt')
  if (!Array.isArray(input.expressions) || input.expressions.length === 0 || input.expressions.length > 32)
    fail('expressions must contain between 1 and 32 items')
  const seen = new Set<string>()
  return input.expressions.map((item) => {
    const expression = typeof item === 'string' ? item.trim() : item.expression.trim()
    assertSafeId(expression, 'expression')
    if (seen.has(expression))
      fail(`duplicate expression in batch: ${expression}`)
    seen.add(expression)
    const extra = typeof item === 'string' ? undefined : item.prompt?.trim()
    const prompt = extra ? `${input.basePrompt.trim()}, ${extra}` : `${input.basePrompt.trim()}, expression: ${expression}`
    return createAdvAssetGenerationTask({
      id: `${input.batchId}-${expression}`,
      projectId: input.projectId,
      kind: 'expression',
      characterId: input.characterId,
      expression,
      batchId: input.batchId,
      prompt,
      promptVersion: input.promptVersion,
      width: input.width,
      height: input.height,
      createdAt: input.createdAt,
      referenceImages: input.referenceImages,
      budget: input.budget,
      idempotencyKey: `${input.batchId}:${input.characterId}:${expression}`,
    })
  })
}

export function markAdvAssetGenerationRunning(
  task: AdvAssetGenerationTask,
  startedAt: string,
  options: { remoteJobId?: string, estimatedCostMicros?: number } = {},
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(startedAt, 'startedAt')
  if (task.status === 'running')
    fail(`task "${task.id}" is already running`)
  if (task.chargeState === 'reserved' || task.reservedCostMicros !== undefined)
    fail(`task "${task.id}" has an unresolved reserved charge and must be reconciled before retrying`, 'ADV_ASSET_WORKFLOW_UNKNOWN_CHARGE')
  if (task.status === 'unknown' || task.chargeState === 'unknown')
    fail(`task "${task.id}" has unknown charge state and must be reconciled before retrying`, 'ADV_ASSET_WORKFLOW_UNKNOWN_CHARGE')
  if (task.status === 'accepted' || task.status === 'registered' || task.status === 'cancelled')
    fail(`task "${task.id}" cannot start from status "${task.status}"`)
  if (options.estimatedCostMicros !== undefined
    && (!Number.isInteger(options.estimatedCostMicros) || options.estimatedCostMicros < 0)) {
    fail('estimatedCostMicros must be a non-negative integer')
  }
  const spent = task.spentCostMicros ?? 0
  const reserved = options.estimatedCostMicros ?? 0
  if (task.budget) {
    if (task.candidates.length >= task.budget.maxCandidates)
      fail(`task "${task.id}" reached budget.maxCandidates (${task.budget.maxCandidates})`)
    if (options.estimatedCostMicros === undefined && !task.budget.allowUnknownCost)
      fail(`task "${task.id}" requires an estimated cost unless budget.allowUnknownCost is true`)
    if (task.budget.maxCostMicros !== undefined && spent + reserved > task.budget.maxCostMicros) {
      fail(`estimated cost (${reserved}) plus spent (${spent}) exceeds budget.maxCostMicros (${task.budget.maxCostMicros})`)
    }
  }
  const next = cloneTask(task)
  next.status = 'running'
  next.chargeState = 'reserved'
  if (options.estimatedCostMicros !== undefined) {
    next.reservedCostMicros = options.estimatedCostMicros
    next.spentCostMicros = spent + options.estimatedCostMicros
  }
  else {
    next.reservedCostMicros = undefined
  }
  if (options.remoteJobId !== undefined)
    next.remoteJobId = options.remoteJobId
  next.errorCode = undefined
  next.updatedAt = startedAt
  return next
}

export function markAdvAssetGenerationUnknown(
  task: AdvAssetGenerationTask,
  updatedAt: string,
  options: { remoteJobId?: string, errorCode?: string } = {},
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(updatedAt, 'updatedAt')
  if (task.status !== 'running')
    fail(`task "${task.id}" must be running before entering unknown state`)
  const next = cloneTask(task)
  next.status = 'unknown'
  next.chargeState = 'unknown'
  if (options.remoteJobId !== undefined)
    next.remoteJobId = options.remoteJobId
  if (options.errorCode !== undefined)
    next.errorCode = options.errorCode
  next.updatedAt = updatedAt
  return next
}

export function markAdvAssetGenerationFailed(
  task: AdvAssetGenerationTask,
  failedAt: string,
  errorCode: string,
  options: { releaseCharge?: boolean } = {},
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(failedAt, 'failedAt')
  assertNonEmpty(errorCode, 'errorCode')
  const canReconcileFailed = task.status === 'failed'
    && (task.chargeState === 'reserved' || task.chargeState === 'unknown')
    && options.releaseCharge === true
  if (task.status !== 'running' && task.status !== 'unknown' && !canReconcileFailed)
    fail(`task "${task.id}" must be running or unknown before failing`)
  const next = cloneTask(task)
  next.status = 'failed'
  next.errorCode = errorCode.trim()
  if (options.releaseCharge && (task.chargeState === 'reserved' || task.chargeState === 'unknown')) {
    const refund = next.reservedCostMicros ?? 0
    next.spentCostMicros = Math.max(0, (next.spentCostMicros ?? 0) - refund)
    next.reservedCostMicros = undefined
    next.chargeState = 'refunded'
  }
  else {
    next.chargeState = task.chargeState ?? 'unbilled'
  }
  next.updatedAt = failedAt
  return next
}

export function cancelAdvAssetGenerationTask(
  task: AdvAssetGenerationTask,
  cancelledAt: string,
  reason?: string,
  options: { chargeRefunded?: boolean } = {},
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(cancelledAt, 'cancelledAt')
  if (!['planned', 'running', 'unknown', 'failed', 'generated', 'reviewed'].includes(task.status))
    fail(`task "${task.id}" cannot be cancelled from status "${task.status}"`)
  const next = cloneTask(task)
  next.status = 'cancelled'
  next.cancelledAt = cancelledAt
  if (reason?.trim())
    next.cancelReason = reason.trim()
  if (task.chargeState === 'unknown') {
    if (options.chargeRefunded) {
      const refund = next.reservedCostMicros ?? 0
      next.spentCostMicros = Math.max(0, (next.spentCostMicros ?? 0) - refund)
      next.reservedCostMicros = undefined
      next.chargeState = 'refunded'
    }
    else {
      next.chargeState = 'unknown'
    }
  }
  else if (task.chargeState === 'reserved') {
    if (options.chargeRefunded) {
      const refund = next.reservedCostMicros ?? 0
      next.spentCostMicros = Math.max(0, (next.spentCostMicros ?? 0) - refund)
      next.reservedCostMicros = undefined
      next.chargeState = 'refunded'
    }
    else {
      // Without explicit refund confirmation, retain reservation as unknown for reconciliation.
      next.chargeState = 'unknown'
    }
  }
  next.updatedAt = cancelledAt
  return next
}

export function addAdvAssetGenerationCandidate(
  task: AdvAssetGenerationTask,
  input: AddAdvAssetGenerationCandidateInput,
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  if (task.status === 'accepted' || task.status === 'registered' || task.status === 'cancelled')
    fail(`task "${task.id}" no longer accepts candidates`)
  if (task.budget && task.candidates.length >= task.budget.maxCandidates)
    fail(`task "${task.id}" reached budget.maxCandidates (${task.budget.maxCandidates})`)
  assertSafeId(input.id, 'candidate id')
  if (task.candidates.some(candidate => candidate.id === input.id))
    fail(`duplicate candidate id: ${input.id}`)
  const path = assertAdvAssetGenerationCandidatePath(task.id, input.path)
  if (!SHA256_RE.test(input.sha256))
    fail('candidate sha256 must be a lowercase SHA-256 digest')
  assertPositiveInteger(input.bytes, 'candidate bytes')
  assertPositiveInteger(input.width, 'candidate width')
  assertPositiveInteger(input.height, 'candidate height')
  if (!MIME_TYPES.has(input.mimeType))
    fail(`unsupported candidate media type: ${input.mimeType}`)
  assertNonEmpty(input.executor.id, 'executor id')
  assertIsoDate(input.createdAt, 'candidate createdAt')

  const next = cloneTask(task)
  next.candidates.push({
    ...input,
    path,
    executor: { ...input.executor },
    status: 'generated',
  })
  next.status = 'generated'
  if (next.chargeState === 'reserved' || next.chargeState === 'unknown') {
    next.chargeState = 'settled'
    next.reservedCostMicros = undefined
  }
  next.errorCode = undefined
  next.updatedAt = input.createdAt
  return next
}

export function rejectAdvAssetGenerationCandidate(
  task: AdvAssetGenerationTask,
  candidateId: string,
  reviewedAt: string,
  reason: string,
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(reviewedAt, 'reviewedAt')
  assertNonEmpty(reason, 'rejection reason')
  if (task.status === 'running' || task.status === 'unknown' || task.chargeState === 'reserved' || task.chargeState === 'unknown' || task.reservedCostMicros !== undefined)
    fail(`task "${task.id}" has an active or unresolved job and cannot reject candidates until it settles`)
  if (task.status === 'accepted' || task.status === 'registered' || task.status === 'cancelled')
    fail(`task "${task.id}" has already been accepted or cancelled`)
  const next = cloneTask(task)
  const candidate = next.candidates.find(item => item.id === candidateId)
  if (!candidate)
    fail(`unknown candidate: ${candidateId}`)
  if (candidate.status !== 'generated')
    fail(`candidate "${candidateId}" is already ${candidate.status}`)
  candidate.status = 'rejected'
  candidate.reviewedAt = reviewedAt
  candidate.rejectionReason = reason.trim()
  next.status = 'reviewed'
  next.updatedAt = reviewedAt
  return next
}

export function acceptAdvAssetGenerationCandidate(
  task: AdvAssetGenerationTask,
  candidateId: string,
  reviewedAt: string,
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  assertIsoDate(reviewedAt, 'reviewedAt')
  if (task.status === 'running' || task.status === 'unknown' || task.chargeState === 'reserved' || task.chargeState === 'unknown' || task.reservedCostMicros !== undefined)
    fail(`task "${task.id}" has an active or unresolved job and cannot accept candidates until it settles`)
  if (task.status === 'accepted' || task.status === 'registered' || task.status === 'cancelled')
    fail(`task "${task.id}" has already been accepted or cancelled`)
  const next = cloneTask(task)
  const candidate = next.candidates.find(item => item.id === candidateId)
  if (!candidate)
    fail(`unknown candidate: ${candidateId}`)
  if (candidate.status !== 'generated')
    fail(`candidate "${candidateId}" is already ${candidate.status}`)
  candidate.status = 'accepted'
  candidate.reviewedAt = reviewedAt
  next.status = 'accepted'
  next.updatedAt = reviewedAt
  return next
}

export function registerAdvAssetGenerationTask(
  task: AdvAssetGenerationTask,
  registration: AdvAssetGenerationRegistration,
): AdvAssetGenerationTask {
  validateAdvAssetGenerationTask(task)
  if (task.status !== 'accepted')
    fail(`task "${task.id}" must be accepted before registration`)
  assertIsoDate(registration.registeredAt, 'registeredAt')
  if (task.kind === 'background' && !registration.scenePath)
    fail(`background task "${task.id}" requires registration.scenePath`)
  const next = cloneTask(task)
  next.registration = {
    assetPath: normalizeProjectPath(registration.assetPath),
    manifestPath: normalizeProjectPath(registration.manifestPath),
    ...(registration.scenePath ? { scenePath: normalizeProjectPath(registration.scenePath) } : {}),
    ...(registration.characterPath ? { characterPath: normalizeProjectPath(registration.characterPath) } : {}),
    receiptPath: normalizeProjectPath(registration.receiptPath),
    registeredAt: registration.registeredAt,
  }
  next.status = 'registered'
  next.updatedAt = registration.registeredAt
  return next
}

export function createAdvAssetGenerationReceipt(task: AdvAssetGenerationTask): AdvAssetGenerationReceipt {
  validateAdvAssetGenerationTask(task)
  if (task.status !== 'registered' || !task.registration)
    fail(`task "${task.id}" must be registered before creating a receipt`)
  const candidate = task.candidates.find(item => item.status === 'accepted')
  if (!candidate)
    fail(`task "${task.id}" has no accepted candidate`)
  const { rejectionReason: _rejectionReason, status: _status, ...acceptedCandidate } = candidate
  return {
    schemaVersion: ADV_ASSET_GENERATION_RECEIPT_SCHEMA_VERSION,
    taskId: task.id,
    projectId: task.projectId,
    kind: task.kind,
    ...(task.sceneId !== undefined ? { sceneId: task.sceneId } : {}),
    ...(task.cgId !== undefined ? { cgId: task.cgId } : {}),
    ...(task.characterId !== undefined ? { characterId: task.characterId } : {}),
    ...(task.expression !== undefined ? { expression: task.expression } : {}),
    ...(task.batchId !== undefined ? { batchId: task.batchId } : {}),
    assetId: task.assetId,
    prompt: task.prompt,
    ...(task.promptVersion !== undefined ? { promptVersion: task.promptVersion } : {}),
    target: { ...task.target },
    candidate: {
      ...acceptedCandidate,
      executor: { ...acceptedCandidate.executor },
    },
    registration: { ...task.registration },
    ...(task.referenceImages ? { referenceImages: task.referenceImages.map(ref => ({ ...ref })) } : {}),
    ...(task.idempotencyKey !== undefined ? { idempotencyKey: task.idempotencyKey } : {}),
    ...(task.inputFingerprint !== undefined ? { inputFingerprint: task.inputFingerprint } : {}),
  }
}

export function compareAdvAssetGenerationCandidates(task: AdvAssetGenerationTask): AdvAssetCandidateComparison {
  validateAdvAssetGenerationTask(task)
  const targetRatio = task.target.width / task.target.height
  return {
    taskId: task.id,
    kind: task.kind,
    assetId: task.assetId,
    target: { ...task.target },
    status: task.status,
    chargeState: task.chargeState ?? 'unbilled',
    candidateCount: task.candidates.length,
    candidates: task.candidates.map((candidate) => {
      const ratio = candidate.width / candidate.height
      return {
        id: candidate.id,
        path: candidate.path,
        status: candidate.status,
        width: candidate.width,
        height: candidate.height,
        aspectRatio: formatAspectRatio(candidate.width, candidate.height),
        matchesTargetSize: candidate.width === task.target.width && candidate.height === task.target.height,
        aspectRatioDelta: round4(Math.abs(ratio - targetRatio)),
        bytes: candidate.bytes,
        mimeType: candidate.mimeType,
        sha256: candidate.sha256,
        executor: { ...candidate.executor },
        createdAt: candidate.createdAt,
        ...(candidate.reviewedAt !== undefined ? { reviewedAt: candidate.reviewedAt } : {}),
        ...(candidate.rejectionReason !== undefined ? { rejectionReason: candidate.rejectionReason } : {}),
      }
    }),
  }
}

export function validateAdvAssetGenerationTask(task: AdvAssetGenerationTask) {
  if (task.schemaVersion !== ADV_ASSET_GENERATION_SCHEMA_VERSION)
    fail(`unsupported task schema version: ${task.schemaVersion}`)
  assertSafeId(task.id, 'task id')
  assertNonEmpty(task.projectId, 'project id')
  if (!GENERATION_KINDS.has(task.kind))
    fail(`unsupported asset generation kind: ${task.kind}`)
  validateKindTargets(task.kind, task)
  if (task.batchId !== undefined)
    assertSafeId(task.batchId, 'batch id')
  assertNonEmpty(task.assetId, 'asset id')
  assertNonEmpty(task.prompt, 'prompt')
  if (!TASK_STATUSES.has(task.status))
    fail(`unsupported task status: ${task.status}`)
  if (task.chargeState !== undefined && !CHARGE_STATES.has(task.chargeState))
    fail(`unsupported charge state: ${task.chargeState}`)
  validateReferenceImages(task.referenceImages)
  validateBudget(task.budget)
  if (task.spentCostMicros !== undefined && (!Number.isInteger(task.spentCostMicros) || task.spentCostMicros < 0))
    fail('spentCostMicros must be a non-negative integer')
  if (task.reservedCostMicros !== undefined && (!Number.isInteger(task.reservedCostMicros) || task.reservedCostMicros < 0))
    fail('reservedCostMicros must be a non-negative integer')
  if (task.reservedCostMicros !== undefined && task.chargeState !== 'reserved' && task.chargeState !== 'unknown')
    fail('reservedCostMicros is only allowed when chargeState is reserved or unknown')
  if (task.spentCostMicros !== undefined && task.reservedCostMicros !== undefined && task.reservedCostMicros > task.spentCostMicros)
    fail('reservedCostMicros must not exceed spentCostMicros')
  assertPositiveInteger(task.target.width, 'target width')
  assertPositiveInteger(task.target.height, 'target height')
  assertIsoDate(task.createdAt, 'createdAt')
  assertIsoDate(task.updatedAt, 'updatedAt')
  if (task.cancelledAt !== undefined)
    assertIsoDate(task.cancelledAt, 'cancelledAt')
  const candidateIds = new Set<string>()
  let acceptedCandidates = 0
  let generatedCandidates = 0
  let rejectedCandidates = 0
  for (const candidate of task.candidates) {
    assertSafeId(candidate.id, 'candidate id')
    if (candidateIds.has(candidate.id))
      fail(`duplicate candidate id: ${candidate.id}`)
    candidateIds.add(candidate.id)
    assertAdvAssetGenerationCandidatePath(task.id, candidate.path)
    if (!SHA256_RE.test(candidate.sha256))
      fail(`candidate "${candidate.id}" has an invalid sha256`)
    assertPositiveInteger(candidate.bytes, 'candidate bytes')
    assertPositiveInteger(candidate.width, 'candidate width')
    assertPositiveInteger(candidate.height, 'candidate height')
    if (!MIME_TYPES.has(candidate.mimeType))
      fail(`unsupported candidate media type: ${candidate.mimeType}`)
    if (!CANDIDATE_STATUSES.has(candidate.status))
      fail(`unsupported candidate status: ${candidate.status}`)
    assertNonEmpty(candidate.executor.id, 'executor id')
    assertIsoDate(candidate.createdAt, 'candidate createdAt')
    if (candidate.status === 'generated') {
      generatedCandidates += 1
      if (candidate.reviewedAt || candidate.rejectionReason)
        fail(`generated candidate "${candidate.id}" must not contain review metadata`)
    }
    else {
      if (!candidate.reviewedAt)
        fail(`${candidate.status} candidate "${candidate.id}" must declare reviewedAt`)
      assertIsoDate(candidate.reviewedAt, 'candidate reviewedAt')
      if (candidate.status === 'accepted') {
        acceptedCandidates += 1
        if (candidate.rejectionReason)
          fail(`accepted candidate "${candidate.id}" must not contain a rejection reason`)
      }
      else {
        rejectedCandidates += 1
        if (!candidate.rejectionReason?.trim())
          fail(`rejected candidate "${candidate.id}" must declare a rejection reason`)
      }
    }
  }
  if (acceptedCandidates > 1)
    fail(`task "${task.id}" must not contain multiple accepted candidates`)
  if (task.status === 'planned' && task.candidates.length > 0)
    fail(`planned task "${task.id}" must not contain candidates`)
  if (task.status === 'generated' && generatedCandidates === 0)
    fail(`generated task "${task.id}" must contain a generated candidate`)
  if (acceptedCandidates > 0 && task.status !== 'accepted' && task.status !== 'registered')
    fail(`${task.status} task "${task.id}" must not contain an accepted candidate`)
  if (task.status === 'reviewed' && (rejectedCandidates === 0 || acceptedCandidates > 0))
    fail(`reviewed task "${task.id}" must contain a rejection and no accepted candidate`)
  if ((task.status === 'accepted' || task.status === 'registered') && acceptedCandidates !== 1)
    fail(`${task.status} task "${task.id}" must contain exactly one accepted candidate`)
  if (task.status === 'registered') {
    if (!task.registration)
      fail(`registered task "${task.id}" must declare registration metadata`)
    const entries: Array<[string, string | undefined]> = [
      ['assetPath', task.registration.assetPath],
      ['manifestPath', task.registration.manifestPath],
      ['receiptPath', task.registration.receiptPath],
    ]
    if (task.kind === 'background')
      entries.push(['scenePath', task.registration.scenePath])
    else if (task.registration.scenePath !== undefined)
      entries.push(['scenePath', task.registration.scenePath])
    if (task.registration.characterPath !== undefined)
      entries.push(['characterPath', task.registration.characterPath])
    for (const [label, path] of entries) {
      if (!path)
        fail(`registration ${label} must not be empty`)
      normalizeProjectPath(path)
    }
    assertIsoDate(task.registration.registeredAt, 'registeredAt')
  }
  else if (task.registration) {
    fail(`${task.status} task "${task.id}" must not contain registration metadata`)
  }
  return task
}
