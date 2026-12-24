import type { AdvRuntime } from '@advjs/core/runtime'
import type { RuntimeProgram, RuntimeSnapshot } from '@advjs/types'
import type { Signal } from './map.ts'
import { createAdvRuntime } from '@advjs/core/runtime'
import starter from '../../../demo/starter/game.config.json' with { type: 'json' }

// Xiaoyun greets the visitor at the end of the delivery, in place of the tutorial.
export const letterVariables = { ...starter.variables, greeted: true, signal: '', echo: '' }

export async function openLetter(program: RuntimeProgram, signal: Signal, snapshot?: RuntimeSnapshot) {
  const runtime = createAdvRuntime({
    program,
    initialVariables: { ...letterVariables, signal },
    // Keep the line immediately preceding a choice visible, even after a reload.
    maxCheckpoints: 1,
    maxTraceEntries: 0,
  })
  if (snapshot) {
    runtime.restore(snapshot)
    if (runtime.state.variables.signal !== signal)
      throw new Error('Letter belongs to another crossing')
    const { status } = runtime.state
    const kind = runtime.current?.kind
    if (!(status === 'playing' && (kind === 'narration' || kind === 'dialog'))
      && !(status === 'waiting-choice' && kind === 'choices')
      && !(status === 'ended' && kind === 'end')) {
      throw new Error('Cannot resume this letter')
    }
  }
  else {
    await runtime.start()
  }
  return runtime
}

export async function rereadLetter(program: RuntimeProgram, signal: Signal) {
  const runtime = await openLetter(program, signal)
  await runtime.go('letter#window')
  return runtime
}

export function letterSnapshot(runtime: AdvRuntime) {
  const snapshot = runtime.snapshot()
  // Re-reading can loop indefinitely. Only variables determine the outcome.
  // At a new line it's safe to discard old choices and their checkpoint,
  // keeping both the running game and the shared map save bounded.
  if (snapshot.state.status === 'playing' && snapshot.state.choices.length > 64) {
    snapshot.state.choices = []
    snapshot.checkpoints = []
    runtime.restore(snapshot)
  }
  return snapshot
}
