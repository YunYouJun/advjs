import type { RuntimeProgram } from '../packages/runtime/src'
import { strict as assert } from 'node:assert'
import { createPinia } from 'pinia'
import { createAdvRuntimeHost } from '../packages/client/composables/useAdvRuntime'
import { useAdvStore } from '../packages/client/stores/useAdvStore'

/** Include the real Vue host and Pinia publication cost, without DOM painting or network. */
export async function benchmarkClient(program: RuntimeProgram, samples: number) {
  const store = useAdvStore(createPinia())
  let publications = 0
  let previous: RuntimeProgram | undefined
  const begin = performance.now()
  const host = createAdvRuntimeHost({
    program,
    shareProgram: true,
    maxCheckpoints: 32,
    onState(state, current, program) {
      store.$syncRuntime(state, current, program)
      if (store.program !== previous) {
        publications++
        previous = store.program
      }
    },
  })
  const constructMs = performance.now() - begin
  const timings: number[] = []
  try {
    await host.start()
    for (let i = 0; i < samples; i++) {
      const start = performance.now()
      const update = host.state.value.status === 'waiting-choice' ? await host.choose('choice-1') : await host.next()
      timings.push(performance.now() - start)
      assert.equal(update.state.error, undefined)
      assert.equal(host.state.value.variables.visits, update.state.variables.visits)
      assert.equal(store.state.cursor.nodeId, update.state.cursor.nodeId)
      assert.equal(store.state.cursor.chapterId, update.state.cursor.chapterId)
    }
    assert.equal(publications, 1)
    timings.sort((a, b) => a - b)
    return { constructMs, publications, samples, medianMs: timings[Math.floor(samples / 2)], p95Ms: timings[Math.ceil(samples * 0.95) - 1] }
  }
  finally {
    host.dispose()
    store.$dispose()
  }
}
