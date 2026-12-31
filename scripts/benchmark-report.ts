import type { StoryBenchmark } from './benchmark-story'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

interface Measurement {
  environment: Record<string, unknown>
  ms: Record<string, number>
}

function measurements(run: StoryBenchmark): Measurement {
  const { node, platform, arch, chapters, nodes, client, histories, browser } = run
  const environment = {
    node,
    platform,
    arch,
    chapters,
    nodes,
    samples: client.samples,
    histories: histories.map(history => [history.maxCheckpoints, history.steps, ...history.history.map(item => item.steps)]),
    chromium: browser?.chromium ?? null,
  }
  const ms: Record<string, number> = {
    'compile': run.compileMs,
    'hash': run.hashMs,
    'client.construct': client.constructMs,
    'client.median': client.medianMs,
    'client.p95': client.p95Ms,
  }
  for (const history of histories) {
    const prefix = `history.${history.maxCheckpoints}`
    ms[`${prefix}.construct`] = history.constructMs
    ms[`${prefix}.advance.median`] = history.advanceMs.median
    ms[`${prefix}.advance.p95`] = history.advanceMs.p95
    for (const point of history.history) {
      for (const key of ['snapshotMs', 'stringifyMs', 'fileWriteMs', 'fileReadMs', 'restoreMs', 'advanceTotalMs'] as const)
        ms[`${prefix}.${point.steps}.${key.slice(0, -2)}`] = point[key]
    }
  }
  for (const item of browser?.reports ?? []) {
    for (const result of item.results) {
      const prefix = `browser.${item.checkpoints}.every${result.every}`
      ms[`${prefix}.writes.total`] = result.totalMs
      ms[`${prefix}.writes.p95`] = result.p95Ms
      ms[`${prefix}.longestTask`] = result.longestTaskMs
    }
  }
  return { environment, ms }
}

export function summarize(samples: Measurement[], baseline?: Measurement) {
  assert.equal(samples.length, 5, 'Provide five independent runs from the same machine')
  const { environment, ms } = samples[0]
  const keys = Object.keys(ms).sort()
  for (const sample of baseline ? [...samples, baseline] : samples) {
    assert.deepEqual(sample.environment, environment, 'Cannot compare different environments or workloads')
    assert.deepEqual(Object.keys(sample.ms).sort(), keys, 'Missing or unexpected metrics')
    assert.ok(Object.values(sample.ms).every(value => Number.isFinite(value) && value >= 0), 'Invalid duration')
  }
  const medians: Record<string, number> = {}
  const review = []
  for (const key of keys) {
    const median = samples.map(item => item.ms[key]).sort((a, b) => a - b)[2]
    medians[key] = Number(median.toFixed(3))
    const prior = baseline?.ms[key]
    if (prior !== undefined && medians[key] > prior * 1.2)
      review.push({ key, previousMs: prior, currentMs: medians[key] })
  }
  return { environment, ms: medians, review }
}

async function main(args: string[]) {
  const read = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
  const baseline = args[0] === '--baseline' ? await read(args.splice(0, 2)[1]) as Measurement : undefined
  const runs: StoryBenchmark[] = await Promise.all(args.map(read))
  const result = summarize(runs.map(measurements), baseline)
  // Report timing regressions for review. Correctness checks live in the benchmark itself.
  console.log(JSON.stringify({ ...result, runs }, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2))
