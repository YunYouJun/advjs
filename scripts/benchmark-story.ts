import type { AdvRuntime, RuntimeProgram, RuntimeSnapshot, RuntimeUpdate } from '../packages/runtime/src'
import { strict as assert } from 'node:assert'
import { Buffer } from 'node:buffer'
import { mkdtemp, rm } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { createFileRuntimeStorage } from '../packages/advjs/node/runtime/storage'
import { runStoryRoutes } from '../packages/core/src/project/story-routes'
import { createAdvRuntime } from '../packages/runtime/src'
import { benchmarkClient } from './benchmark-client'
import { buildExitRoutes, compileBenchmark } from './benchmark-program'
import { benchmarkResources } from './benchmark-resources'

const small = process.argv.includes('--smoke')
const chapters = small ? 4 : 100
const chapterLength = small ? 25 : 500
const samples = small ? 10 : 1000
const now = () => 1_800_000_000_000
const ms = (value: number) => Number(value.toFixed(3))

function measure(values: number[]) {
  values.sort((a, b) => a - b)
  const at = (q: number) => ms(values[Math.ceil(values.length * q) - 1])
  return { median: at(0.5), p95: at(0.95), max: at(1) }
}

function step(runtime: AdvRuntime, current: RuntimeUpdate) {
  return current.state.status === 'waiting-choice' ? runtime.choose('choice-1') : runtime.next()
}

async function walk(program: RuntimeProgram, directory: string, maxCheckpoints?: number) {
  const options = { program, maxCheckpoints, now }
  const start = performance.now()
  const runtime = createAdvRuntime(options)
  const constructMs = ms(performance.now() - start)
  const storage = createFileRuntimeStorage(directory)
  const advance: number[] = []
  const save: number[] = []
  const restore: number[] = []
  const milestones = new Set(small ? [10, 30, 50] : [1000, 5000, 10000])
  const history = []
  let steps = 0
  let current = await runtime.start()
  let continuation: Promise<RuntimeUpdate> | undefined
  while (current.state.status !== 'ended') {
    const t = performance.now()
    current = await step(runtime, current)
    advance.push(performance.now() - t)
    assert.equal(current.state.error, undefined)
    assert.ok(++steps <= chapters * chapterLength)
    if (continuation) {
      assert.deepEqual((await continuation).state, current.state)
      continuation = undefined
    }
    const end = current.state.status === 'ended'
    if (!end && !milestones.has(steps))
      continue
    const before = performance.now()
    const snapshot = runtime.snapshot()
    const serialized = performance.now()
    const raw = JSON.stringify(snapshot)
    const after = performance.now()
    save.push(after - before)
    const write = performance.now()
    await storage.set({ id: 'active', snapshot, updatedAt: now() })
    const written = performance.now()
    const saved = await storage.get('active')
    const loaded = performance.now()
    assert.ok(saved)
    assert.deepEqual(saved.snapshot, snapshot)
    const copy = createAdvRuntime(options)
    const read = performance.now()
    const restoredUpdate = copy.restore(saved.snapshot)
    const restored = performance.now()
    restore.push(restored - read)
    assert.deepEqual(copy.state, current.state)
    if (!end)
      continuation = step(copy, restoredUpdate)
    history.push({
      steps,
      visited: current.state.visited.length,
      choices: current.state.choices.length,
      checkpoints: snapshot.checkpoints.length,
      snapshotBytes: Buffer.byteLength(raw),
      snapshotMs: ms(serialized - before),
      stringifyMs: ms(after - serialized),
      fileWriteMs: ms(written - write),
      fileReadMs: ms(loaded - written),
      restoreMs: ms(restored - read),
      advanceTotalMs: ms(advance.reduce((a, b) => a + b, 0)),
    })
  }
  assert.equal(current.state.variables.visits, chapters)
  assert.equal(current.state.choices.length, chapters)
  const result = {
    maxCheckpoints: maxCheckpoints ?? 'default',
    constructMs,
    steps,
    advanceMs: measure(advance),
    saveMs: measure(save),
    restoreMs: measure(restore),
    snapshotBytes: history.at(-1)!.snapshotBytes,
    history,
  }
  return { result, snapshot: (await storage.get('active'))!.snapshot }
}

async function benchmark() {
  const dir = await mkdtemp(join(tmpdir(), 'advjs-story-'))
  try {
    const { program, nodes, compileMs, hashMs } = await compileBenchmark(chapters, chapterLength)
    const client = await benchmarkClient(program, small ? 16 : 32)
    const histories = []
    const snapshots: RuntimeSnapshot[] = []
    for (const limit of [32, undefined]) {
      const { result, snapshot } = await walk(program, dir, limit)
      histories.push(result)
      if (process.argv.includes('--browser'))
        snapshots.push(snapshot)
    }
    // Keep the breadth stress test independent of the full-length sequential walk.
    const branches = await compileBenchmark(chapters, 10)
    const routes = await runStoryRoutes({ program: branches.program, sourceMap: branches.sourceMap, maxCheckpoints: 0 }, buildExitRoutes(branches.program))
    assert.equal(routes.ends.hit, chapters)
    assert.deepEqual(routes.choices.missing, [])
    const simulated = []
    for (const error of [0, -0.3, 0.3])
      simulated.push(await benchmarkResources(chapters, samples, error))
    return {
      node: process.version,
      platform: platform(),
      arch: process.arch,
      chapters,
      nodes,
      compileMs: ms(compileMs),
      hashMs: ms(hashMs),
      client: { ...client, constructMs: ms(client.constructMs), medianMs: ms(client.medianMs), p95Ms: ms(client.p95Ms) },
      histories,
      branching: { nodes: branches.nodes, endings: routes.ends.hit, choices: routes.choices.hit },
      simulated,
      heapUsed: process.memoryUsage().heapUsed,
      browser: snapshots.length ? await (await import('./benchmark-browser')).measureBrowserStorage(snapshots) : undefined,
    }
  }
  finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export type StoryBenchmark = Awaited<ReturnType<typeof benchmark>>

console.log(JSON.stringify(await benchmark(), null, 2))
