import type { RuntimeProgram, RuntimeSnapshot } from '@advjs/types'
import type { Point, Signal } from './map'
import { createAdvRuntime, defineAdvPlugin, visibleRuntimeChoices } from '@advjs/core/runtime'
import { near } from './map'

const harbor = defineAdvPlugin({
  name: 'harbor',
  version: '1.0.0',
  nodes: {
    signal: ({ activity, node }) => activity('signal', node.data),
  },
  activities: {
    signal({ state }, result) {
      if (result !== 'lamp' && result !== 'bell')
        throw new Error('Unknown harbor signal')
      state.variables.signal = result
    },
  },
  // The map can reconstruct this request without replaying a reward or spawning a new NPC.
  activityRollback: { signal: 'supported' },
})

export type Frame
  = | { kind: 'dialog', speaker: string, text: string }
    | { kind: 'choice', options: { id: string, label: string }[] }
    | { kind: 'explore', requestId: string }
    | { kind: 'end' }

// Only the dialogue changed between these two shipped versions. The fixture
// test compares the complete graphs, including activity and choice IDs.
const firstRelease = '2db4abc1d07e94d47fcafc8abaca9b8af42ab98c57cb74e27e71fdfcde989eee'
const prequel = 'b13b318a308c8f2149a2901a442845fc41e93b1e02fde39b6061af35c3f64d3b'

function upgradePier(save: RuntimeSnapshot, program: RuntimeProgram): RuntimeSnapshot {
  if (program.id !== 'fog-harbor' || program.hash !== prequel
    || save.program.id !== program.id || save.program.hash !== firstRelease) {
    return save
  }
  return { ...save, program: { id: program.id, hash: program.hash } }
}

export async function openQuest(program: RuntimeProgram, save?: RuntimeSnapshot) {
  const runtime = createAdvRuntime({
    program,
    plugins: [harbor],
    initialVariables: { signal: '' },
    maxCheckpoints: 0,
    maxTraceEntries: 0,
  })
  if (save)
    runtime.restore(upgradePier(save, program))
  else
    await runtime.start()

  function frame(): Frame {
    const { state, current } = runtime
    switch (state.status) {
      case 'playing':
        return {
          kind: 'dialog',
          speaker: String(current?.data?.character ?? ''),
          text: String(current?.data?.text ?? ''),
        }
      case 'waiting-choice':
        return { kind: 'choice', options: visibleRuntimeChoices(current?.data, state) }
      case 'waiting-activity': {
        const request = state.pendingActivity
        if (request?.type !== 'harbor/signal' || request.input.voyage !== 'last-mail')
          throw new Error('Unknown harbor activity')
        return { kind: 'explore', requestId: request.id }
      }
      case 'ended':
        return { kind: 'end' }
      default:
        throw new Error(state.error?.message ?? 'Story is not ready')
    }
  }

  return {
    frame,
    snapshot: runtime.snapshot,
    next: runtime.next,
    choose: runtime.choose,
    async signal(requestId: string, source: Signal, player: Point) {
      // The host checks the live request and the player's actual position.
      const active = frame()
      if (active.kind !== 'explore' || active.requestId !== requestId || !near(player, source))
        return false
      await runtime.completeActivity(source)
      return true
    },
  }
}

export type Quest = Awaited<ReturnType<typeof openQuest>>
