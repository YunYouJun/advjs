import type { AdvRuntimePlugin, JsonObject, JsonValue, RuntimeAddress, RuntimeProgram } from '@advjs/runtime'
import { createAdvRuntime, getRuntimeNode, RuntimeSnapshotError, validateRuntimeSnapshot } from '@advjs/runtime'
import { hashRuntimeProgram } from './hash'

export interface StoryRestartRule {
  fromHash: string
  toHash: string
  /** Require a known source chapter and restart only at a declared target anchor. */
  fromChapter: string
  anchor: RuntimeAddress
  /** Explicit source variable name → destination variable name. All others are discarded. */
  transfer: Record<string, string>
  /** Source keys allowed to be absent. Their destinations must have explicit defaults. */
  optional?: readonly string[]
  /** Each transfer must have a destination type or a default that supplies its type. */
  types?: Record<string, 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'>
  defaults?: JsonObject
}

function jsonType(value: JsonValue) {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
}

/**
 * Author-approved recovery after a breaking change. Obtain player consent before saving
 * the result to a new slot. Never carries over history, stage or pending activities.
 */
export async function restartStorySnapshot(
  snapshot: unknown,
  previous: RuntimeProgram,
  current: RuntimeProgram,
  rule: StoryRestartRule,
  plugins: readonly AdvRuntimePlugin[] = [],
) {
  const backup = validateRuntimeSnapshot(snapshot, previous)
  const { hash: from, ...source } = structuredClone(previous)
  const { hash: to, ...target } = structuredClone(current)
  const policy = structuredClone(rule)
  const mismatch = (reason: string) => new RuntimeSnapshotError('ADV_RUNTIME_SNAPSHOT_MISMATCH', reason)
  if (source.id !== target.id || policy.fromHash !== from || policy.toHash !== to
    || await hashRuntimeProgram(source) !== from || await hashRuntimeProgram(target) !== to) {
    throw mismatch('Restart rule does not match the released programs')
  }
  if (backup.state.cursor.chapterId !== policy.fromChapter || backup.state.pendingActivity
    || !['playing', 'waiting-choice', 'ended'].includes(backup.state.status)) {
    throw mismatch('No restart rule for this position')
  }
  const program = { ...target, hash: to }
  if (getRuntimeNode(program, policy.anchor)?.kind !== 'anchor')
    throw mismatch('Restart target must be a stable anchor')

  const variables = new Map(Object.entries(policy.defaults ?? {}))
  const optional = new Set(policy.optional)
  for (const key of optional) {
    if (!Object.hasOwn(policy.transfer, key) || !variables.has(policy.transfer[key]))
      throw mismatch(`Missing default for optional transfer: ${key}`)
  }
  const types = new Map(Object.entries(policy.types ?? {}))
  for (const [key, value] of variables) {
    if (types.has(key) && jsonType(value) !== types.get(key))
      throw mismatch(`Invalid default type: ${key}`)
  }
  const used = new Set<string>()
  for (const [key, destination] of Object.entries(policy.transfer)) {
    const present = Object.hasOwn(backup.state.variables, key)
    if (!destination || used.has(destination) || (!present && !optional.has(key)))
      throw mismatch(`Invalid variable transfer: ${key}`)
    used.add(destination)
    if (!present)
      continue
    const value = backup.state.variables[key]
    const type = types.get(destination) ?? (variables.has(destination) ? jsonType(variables.get(destination)!) : undefined)
    if (!type)
      throw mismatch(`Missing destination type: ${destination}`)
    if (jsonType(value) !== type)
      throw mismatch(`Invalid variable type: ${key} → ${destination}`)
    variables.set(destination, value)
  }
  const game = createAdvRuntime({ program, initialVariables: Object.fromEntries(variables), plugins, maxCheckpoints: 0 })
  const { state } = await game.go(policy.anchor)
  if (state.error || state.pendingActivity)
    throw mismatch('Restart did not reach a safe position')
  return { backup, migrated: validateRuntimeSnapshot(game.snapshot(), program) }
}
