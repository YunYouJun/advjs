import type { RuntimeCheckpoint, RuntimeSnapshot, RuntimeSnapshotCheckpoint, RuntimeState, RuntimeTimelineCheckpoint } from '@advjs/types'
import { TIMELINE_INTERVAL } from './history'

export type Frame = RuntimeSnapshotCheckpoint & { routes?: string[] }

function commonLength<T>(a: T[], b: T[], equal: (left: T, right: T) => boolean): number {
  let i = 0
  while (i < a.length && i < b.length && equal(a[i], b[i]))
    i++
  return i
}

function sameJson(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

export function frameFor(checkpoint: RuntimeCheckpoint, source: RuntimeState, previous?: Frame): Frame {
  const { visited, choices, stage, variables } = checkpoint.state
  return {
    ...checkpoint,
    state: {
      ...checkpoint.state,
      visited: commonLength(visited, source.visited, (a, b) => a === b) === visited.length ? visited.length : visited,
      choices: commonLength(choices, source.choices, sameJson) === choices.length ? choices.length : choices,
      variables: previous && sameJson(variables, previous.state.variables) ? previous.state.variables : variables,
      stage: previous && sameJson(stage, previous.state.stage) ? previous.state.stage : stage,
    },
  }
}

// A plugin, a divergent legacy checkpoint or a new branch may replace a prefix.
// Materialize only references that would otherwise point at different history.
export function rebaseFrames(frames: Frame[], source: RuntimeState, next: RuntimeState): Frame[] {
  if (!frames.length || source === next)
    return frames
  const visits = commonLength(source.visited, next.visited, (a, b) => a === b)
  const matches = commonLength(source.choices, next.choices, sameJson)
  if (visits === source.visited.length && matches === source.choices.length)
    return frames
  return frames.map((frame) => {
    const { visited, choices } = frame.state
    const copyVisits = typeof visited === 'number' && visited > visits
    const copyChoices = typeof choices === 'number' && choices > matches
    if (!copyVisits && !copyChoices)
      return frame
    return {
      ...frame,
      state: {
        ...frame.state,
        visited: copyVisits ? source.visited.slice(0, visited) : visited,
        choices: copyChoices ? source.choices.slice(0, choices) : choices,
      },
    }
  })
}

export function expandFrame({ state }: Frame, source: RuntimeState): RuntimeState {
  return {
    ...state,
    visited: typeof state.visited === 'number' ? source.visited.slice(0, state.visited) : state.visited,
    choices: typeof state.choices === 'number' ? source.choices.slice(0, state.choices) : state.choices,
  }
}

export function encodeFrames(frames: Frame[]): RuntimeTimelineCheckpoint[] {
  return frames.map((frame, index) => {
    if (index % TIMELINE_INTERVAL === 0)
      return frame
    const previous = frames[index - 1].state
    const { variables, stage, ...rest } = frame.state
    return {
      ...frame,
      state: {
        ...rest,
        ...(variables === previous.variables ? {} : { variables }),
        ...(stage === previous.stage ? {} : { stage }),
      },
    }
  })
}

/** Input is already validated and cloned. Inherited blocks are immutable inside the timeline. */
export function decodeFrames(snapshot: RuntimeSnapshot): Frame[] {
  const frames: Frame[] = []
  if (snapshot.schemaVersion === 2) {
    for (const cp of snapshot.checkpoints)
      frames.push(frameFor(cp, snapshot.state, frames.at(-1)))
  }
  else if (snapshot.schemaVersion === 3) {
    for (const cp of snapshot.checkpoints) {
      const prior = frames.at(-1)?.state
      if (prior && sameJson(cp.state.variables, prior.variables))
        cp.state.variables = prior.variables
      if (prior && sameJson(cp.state.stage, prior.stage))
        cp.state.stage = prior.stage
      frames.push(cp)
    }
  }
  else {
    // The validator requires complete blocks at every base. Fill in only the
    // omitted references. Re-comparing all unchanged blocks dominates read time.
    for (const cp of snapshot.checkpoints) {
      const prior = frames.at(-1)?.state
      if (prior) {
        cp.state.variables ??= prior.variables
        cp.state.stage ??= prior.stage
      }
      frames.push(cp as Frame)
    }
  }
  return frames
}
