import type { RuntimeProgram, RuntimeSnapshot, RuntimeState, RuntimeTimelineEntry } from '@advjs/types'
import type { Frame } from './checkpoints'
import { decodeFrames, expandFrame, frameFor, rebaseFrames } from './checkpoints'
import { runtimeStatesEqual, snapshotFromFrames } from './snapshot'

/**
 * The tip owns complete histories. A position before it retains redo without
 * copying every intervening state or replaying commands. Only a new command
 * replaces the tip and discards the abandoned future.
 */
export function createTimeline(
  initial: RuntimeState,
  limit: number | undefined,
  now: () => number,
  supportsRollback: (type: string) => boolean,
) {
  let frames: Frame[] = []
  let position = 0
  let tip = initial
  let tipRoutes: string[] = []
  let sequence = 0
  let session: string | undefined
  const ids = new Set<string>()

  function allocateId(time: number) {
    session ??= time.toString(36)
    let id: string
    do {
      id = `${session}-${++sequence}`
    } while (ids.has(id))
    return id
  }

  function routesAt(index: number): string[] {
    return index === frames.length ? tipRoutes : frames[index].routes ?? []
  }

  function blocked(index: number) {
    const pending = (index === frames.length ? tip : frames[index].state).pendingActivity
    return pending && !supportsRollback(pending.type) ? pending.type : undefined
  }

  function entries(): RuntimeTimelineEntry[] {
    const result: RuntimeTimelineEntry[] = []
    let allowed = !blocked(position)
    for (let i = position - 1; i >= 0; i--) {
      const { id, state } = frames[i]
      allowed = allowed && !blocked(i)
      result.push({ id, cursor: { ...state.cursor }, status: state.status, routes: [...routesAt(i)], canRewind: allowed })
    }
    return result.reverse()
  }

  function record(previous: RuntimeState, next: RuntimeState, routes: string[], capture: boolean) {
    const last = frames[position - 1]
    const duplicate = last && last.state.cursor.chapterId === previous.cursor.chapterId
      && last.state.cursor.nodeId === previous.cursor.nodeId && runtimeStatesEqual(expandFrame(last, tip), previous)
    let checkpoint: Frame | undefined
    if (capture && limit !== 0 && !duplicate) {
      const createdAt = now()
      if (!Number.isFinite(createdAt))
        throw new TypeError('now() must return a finite number')
      const crossed = routesAt(position)
      checkpoint = frameFor({
        id: allocateId(createdAt),
        createdAt,
        state: previous,
        ...(crossed.length ? { routes: crossed } : {}),
      }, next, last)
    }
    for (let i = position; i < frames.length; i++)
      ids.delete(frames[i].id)
    frames.length = position
    frames = rebaseFrames(frames, tip, next)
    if (checkpoint) {
      frames.push(checkpoint)
      ids.add(checkpoint.id)
    }
    if (limit !== undefined && frames.length > limit)
      ids.delete(frames.shift()!.id)
    tip = next
    tipRoutes = routes
    position = frames.length
  }

  function move(direction: 'back' | 'forward', id?: string): RuntimeState {
    const index = id === undefined
      ? position + (direction === 'back' ? -1 : 1)
      : frames.findIndex(frame => frame.id === id)
    if (id !== undefined && (index < 0 || index >= position))
      throw new Error('ADV_RUNTIME_UNKNOWN_CHECKPOINT: Not in the current history')
    if (index < 0)
      throw new Error('ADV_RUNTIME_NO_CHECKPOINT: No runtime checkpoint is available')
    if (index > frames.length)
      throw new Error('ADV_RUNTIME_NO_FUTURE: No runtime future state is available')

    // Check the entire interval before moving, including intermediate activities.
    for (let i = Math.min(index, position); i <= Math.max(index, position); i++) {
      const type = blocked(i)
      if (type)
        throw new Error(`ADV_RUNTIME_ACTIVITY_ROLLBACK_UNSUPPORTED: Activity cannot be restored across history navigation: ${type}`)
    }
    position = index
    return index === frames.length ? tip : expandFrame(frames[index], tip)
  }

  function restore(snapshot: RuntimeSnapshot) {
    const decoded = decodeFrames(snapshot)
    frames = limit === undefined ? decoded : decoded.slice(Math.max(0, decoded.length - limit))
    ids.clear()
    for (const frame of frames) {
      // Older snapshots did not enforce unique IDs.
      if (!frame.id || ids.has(frame.id))
        frame.id = allocateId(frame.createdAt)
      ids.add(frame.id)
    }
    position = frames.length
    tip = snapshot.state
    tipRoutes = snapshot.schemaVersion === 4 ? snapshot.routes ?? [] : []
  }

  function snapshot(program: RuntimeProgram, state: RuntimeState) {
    const past = position === frames.length ? frames : rebaseFrames(frames.slice(0, position), tip, state)
    return snapshotFromFrames(program, state, past, now(), routesAt(position))
  }

  return { entries, record, move, restore, snapshot, hasFuture: () => position < frames.length }
}
