import type { AdvRuntime, AdvRuntimeOptions, JsonObject, JsonValue, RuntimeChoice, RuntimeProgram } from '@advjs/runtime'
import type { CompileSourceLocation } from '../compiler/types'
import { createAdvRuntime, runtimeAddressKey, runtimeStatesEqual, visibleRuntimeChoices } from '@advjs/runtime'
import { runtimeNavigation } from '../compiler/analyze'

export interface StoryRoute {
  name: string
  steps: ({ choiceId: string } | { label: string } | { activity: string, result: JsonValue })[]
  expect?: { end?: string, variables?: JsonObject }
  maxSteps?: number
  /** Also execute the next command on a restored runtime. Use deterministic plugins. */
  verifySaves?: boolean
}

export interface StoryExplorationLimits {
  maxRoutes?: number
  maxSteps?: number
  maxVisits?: number
  /** A host must opt into each activity and supply its deterministic inputs. */
  activities?: Readonly<Record<string, readonly JsonValue[]>>
  signal?: AbortSignal
  /** Let an interactive authoring host yield between independent paths. */
  onProgress?: (completed: number, queued: number) => void | Promise<void>
}

type Input = StoryRoute['steps'][number]

interface Exploration {
  limits: Required<Pick<StoryExplorationLimits, 'maxRoutes' | 'maxSteps' | 'maxVisits'>> & StoryExplorationLimits
  attempted: Set<string>
  omitted: number
  interrupted: Array<{ name: string, at: string, reason: 'steps' | 'visits' | 'activity' | 'blocked', activity?: string }>
}

export interface StoryRouteOptions extends AdvRuntimeOptions {
  /** Without compiler provenance, count all ends. A hand-authored "end" ID is valid. */
  sourceMap?: Readonly<Record<string, CompileSourceLocation>>
}

function catalog(program: RuntimeProgram, sourceMap: StoryRouteOptions['sourceMap']) {
  const nodes: string[] = []
  const choices = new Map<string, string>()
  const ends: string[] = []
  const syntheticEnds: string[] = []
  const chapters = Object.values(program.chapters).map(chapter => ({
    id: chapter.id,
    entry: chapter.entry,
    nodes: Object.values(chapter.nodes).map((node) => {
      const key = runtimeAddressKey({ chapterId: chapter.id, nodeId: node.id })
      if (node.kind === 'end' && sourceMap?.[key]?.synthetic) {
        syntheticEnds.push(key)
      }
      else {
        nodes.push(key)
        if (node.kind === 'end')
          ends.push(key)
      }
      if (node.kind !== 'choices')
        return node
      const options = node.data?.options as unknown as RuntimeChoice[]
      for (const choice of options)
        choices.set(`${key}/${choice.id}`, key)
      return { ...node, choices: options }
    }),
  }))
  const flow = runtimeNavigation({ id: program.id, entry: program.entry, chapters })
  return { nodes, choices, ends, syntheticEnds, flow }
}

/** Explicit paths only. A visible unselected option is different from one never offered. */
export function runStoryRoutes(options: StoryRouteOptions, routes: StoryRoute[]) {
  return executeRoutes(options, routes)
}

/** Bounded, deterministic exploration. Generated routes can be reviewed and replayed as tests. */
export async function exploreStoryRoutes(options: StoryRouteOptions, settings: StoryExplorationLimits = {}) {
  const { maxRoutes = 32, maxSteps = 512, maxVisits = 4 } = settings
  if (![maxRoutes, maxSteps, maxVisits].every(value => Number.isSafeInteger(value) && value > 0))
    throw new RangeError('Exploration limits must be positive integers')
  const search: Exploration = {
    limits: { ...settings, maxRoutes, maxSteps, maxVisits },
    attempted: new Set(),
    omitted: 0,
    interrupted: [],
  }
  const queue: StoryRoute[] = [{ name: 'route-1', steps: [], maxSteps }]
  const report = await executeRoutes({ ...options, maxCheckpoints: 0, maxTraceEntries: 0 }, queue, search)
  const ends = new Map(report.results.map(item => [item.name, item.end]))
  return {
    ...report,
    routes: queue.filter(item => ends.has(item.name)).map(item => ({ ...item, expect: { end: ends.get(item.name)! } })),
    attempted: queue.length,
    omitted: search.omitted,
    interrupted: search.interrupted,
  }
}

function branch(search: Exploration, queue: StoryRoute[], route: StoryRoute, at: string, candidates: Input[]) {
  const key = (step: Input) => `${at}/${JSON.stringify(step)}`
  const fresh = candidates.findIndex(item => !search.attempted.has(key(item)))
  const chosen = candidates.splice(Math.max(fresh, 0), 1)[0]
  if (chosen) {
    for (const alternative of candidates) {
      if (queue.length < search.limits.maxRoutes)
        queue.push({ name: `route-${queue.length + 1}`, steps: [...route.steps, alternative], maxSteps: route.maxSteps })
      else
        search.omitted++
    }
    route.steps.push(chosen)
    search.attempted.add(key(chosen))
  }
  return chosen
}

async function executeRoutes(options: StoryRouteOptions, routes: StoryRoute[], search?: Exploration) {
  const all = catalog(options.program, options.sourceMap)
  const nodes = new Set<string>()
  const choices = new Set<string>()
  const offered = new Set<string>()
  const inspected = new Set<string>()
  const ends = new Set<string>()
  const results = []

  function coverage(keys: string[], hits: Set<string>, groups?: Map<string, string>) {
    const missing = keys.filter(key => !hits.has(key))
    const reasons = { untested: [] as string[], locked: [] as string[], unreachable: [] as string[], unknown: [] as string[] }
    for (const key of missing) {
      const address = groups?.get(key) ?? key
      if (groups && inspected.has(address) && !offered.has(key))
        reasons.locked.push(key)
      else if (!all.flow.reachable.has(address) || all.flow.disabled.has(address))
        reasons[all.flow.unknownNavigation ? 'unknown' : 'unreachable'].push(key)
      else
        reasons.untested.push(key)
    }
    const covered = keys.filter(key => hits.has(key))
    return { total: keys.length, hit: covered.length, covered, missing, reasons }
  }

  function collect(state: AdvRuntime['state']) {
    for (const address of state.visited)
      nodes.add(address)
    for (const choice of state.choices)
      choices.add(`${runtimeAddressKey(choice.node)}/${choice.choiceId}`)
  }

  for (const [position, route] of routes.entries()) {
    search?.limits.signal?.throwIfAborted()
    const runtime = createAdvRuntime(options)
    const visits = new Map<string, number>()
    const limit = route.maxSteps ?? 10000
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError(`${route.name}: invalid step limit`)
    let index = 0
    let steps = 0
    async function execute(command: (game: AdvRuntime) => Promise<unknown>) {
      if (!route.verifySaves) {
        await command(runtime)
        return
      }
      const restored = createAdvRuntime(options)
      restored.restore(JSON.parse(JSON.stringify(runtime.snapshot())))
      if (!runtimeStatesEqual(runtime.state, restored.state))
        throw new Error('save round trip changed state')
      await command(runtime)
      await command(restored)
      if (!runtimeStatesEqual(runtime.state, restored.state))
        throw new Error('continuation after restore changed state')
    }
    try {
      await runtime.start()
      while (runtime.state.status !== 'ended') {
        const state = runtime.state
        if (state.error)
          throw new Error(state.error.message)
        const at = runtimeAddressKey(state.cursor)
        if (search) {
          search.limits.signal?.throwIfAborted()
          const times = (visits.get(at) ?? 0) + 1
          visits.set(at, times)
          if (steps >= limit || times > search.limits.maxVisits) {
            search.interrupted.push({ name: route.name, at, reason: steps >= limit ? 'steps' : 'visits' })
            break
          }
        }
        if (++steps > limit)
          throw new Error(`step limit ${limit} exceeded`)
        if (state.status === 'playing') {
          await execute(game => game.next())
          continue
        }
        let step = route.steps[index++]
        if (state.pendingActivity) {
          if (!step && search) {
            const activity = state.pendingActivity.type
            const results = search.limits.activities?.[activity]
            if (!Array.isArray(results) || !results.length) {
              search.interrupted.push({ name: route.name, at, reason: 'activity', activity })
              break
            }
            step = branch(search, routes, route, at, results.map(result => ({ activity, result })))
          }
          if (!step || !('activity' in step) || step.activity !== state.pendingActivity.type)
            throw new Error(`expected activity ${state.pendingActivity.type}`)
          const { result } = step
          await execute(game => game.completeActivity(result))
          continue
        }
        if (state.status !== 'waiting-choice')
          throw new Error('expected a choice')
        const visible = visibleRuntimeChoices(runtime.current?.data, state)
        inspected.add(at)
        for (const choice of visible)
          offered.add(`${at}/${choice.id}`)
        if (!step && search) {
          if (!visible.length) {
            search.interrupted.push({ name: route.name, at, reason: 'blocked' })
            break
          }
          step = branch(search, routes, route, at, visible.map(choice => ({ choiceId: choice.id })))
        }
        if (!step || 'activity' in step)
          throw new Error('expected a choice')
        const matches = visible.filter(choice => 'choiceId' in step ? choice.id === step.choiceId : choice.label === step.label)
        if (matches.length !== 1)
          throw new Error(`expected one visible choice for ${JSON.stringify(step)}, got ${matches.length}`)
        await execute(game => game.choose(matches[0].id))
      }
      const final = runtime.state
      if (search) {
        await search.limits.onProgress?.(position + 1, routes.length)
        search.limits.signal?.throwIfAborted()
      }
      collect(final)
      if (final.status !== 'ended')
        continue
      const end = runtimeAddressKey(final.cursor)
      if (index !== route.steps.length)
        throw new Error('unused route steps')
      if (route.expect?.end && route.expect.end !== end)
        throw new Error(`expected ending ${route.expect.end}, reached ${end}`)
      for (const [key, value] of Object.entries(route.expect?.variables ?? {})) {
        if (!runtimeStatesEqual(final, { ...final, variables: { ...final.variables, [key]: value } }))
          throw new Error(`unexpected variable ${key}`)
      }
      ends.add(end)
      results.push({ name: route.name, end, steps, state: final })
    }
    catch (error) {
      search?.limits.signal?.throwIfAborted()
      throw new Error(`${route.name} @ ${runtimeAddressKey(runtime.state.cursor)}: ${String(error)}`, { cause: error })
    }
  }
  return {
    results,
    nodes: coverage(all.nodes, nodes),
    choices: coverage([...all.choices.keys()], choices, all.choices),
    ends: coverage(all.ends, ends),
    syntheticEnds: coverage(all.syntheticEnds, ends),
  }
}
