import { readFile } from 'node:fs/promises'
import { compareStoryCoverage, exploreStoryRoutes, parseStoryRoutes, runStoryRoutes } from '@advjs/core/authoring'
import { basename } from 'pathe'
import { loadProject } from '../project'

export interface ProjectRouteOptions {
  root?: string
  cases?: string
  baseline?: string
  maxRoutes?: number
  maxSteps?: number
  strictCoverage?: boolean
}

export async function analyzeProjectRoutes(options: ProjectRouteOptions) {
  const { root, result, runtimePlugins } = await loadProject({ root: options.root })
  const { project, sourceMap, diagnostics } = result
  const errors = diagnostics.filter(item => item.severity === 'error')
  if (!project.program || errors.length)
    throw new Error(errors.map(item => `${item.path}:${item.line ?? '?'} ${item.message}`).join('\n') || 'No compiled story')
  // Projects without an explicit id compile with a common fallback. Scope their
  // coverage by directory so unrelated games cannot silently share that baseline.
  const story = project.program.id === 'adv-project' ? `adv-project/${basename(root)}` : project.program.id
  const variables = project.game.variables
  const input = {
    program: project.program,
    sourceMap: sourceMap.nodes,
    initialVariables: variables && typeof variables === 'object' && !Array.isArray(variables) ? variables : undefined,
    plugins: runtimePlugins,
  }
  const cases = options.cases ? parseStoryRoutes(await readFile(options.cases, 'utf8')) : undefined
  const exploration = cases ? undefined : await exploreStoryRoutes(input, { maxRoutes: options.maxRoutes, maxSteps: options.maxSteps })
  const report = exploration ?? await runStoryRoutes(input, cases!)
  const { nodes, choices, ends, syntheticEnds } = report
  const coverage = { nodes, choices, ends, syntheticEnds }
  let changes
  if (options.baseline) {
    const baseline = JSON.parse(await readFile(options.baseline, 'utf8'))
    if (baseline?.story !== story)
      throw new Error('The baseline belongs to a different story')
    changes = compareStoryCoverage(baseline.coverage, coverage)
  }
  const interrupted = exploration?.interrupted ?? []
  const omitted = exploration?.omitted ?? 0
  const regression = changes && Object.values(changes).some(section => section.lost.length)
  const incomplete = Boolean(choices.missing.length || ends.missing.length || interrupted.length || omitted)
  return {
    story,
    programId: project.program.id,
    hash: project.program.hash,
    mode: cases ? 'cases' : 'explore',
    routes: cases ?? exploration!.routes,
    results: report.results.map(({ name, end, steps }) => ({ name, end, steps })),
    interrupted,
    omitted,
    coverage,
    changes,
    ok: !regression && !(options.strictCoverage && incomplete),
  }
}

export function formatProjectRoutes(report: Awaited<ReturnType<typeof analyzeProjectRoutes>>) {
  const { nodes, choices, ends } = report.coverage
  const lines = [
    `${report.programId} (${report.mode})`,
    `Nodes ${nodes.hit}/${nodes.total} · Choices ${choices.hit}/${choices.total} · Endings ${ends.hit}/${ends.total}`,
    ...report.results.map(item => `${item.name} → ${item.end} (${item.steps})`),
    ...report.interrupted.map(item => `${item.name} @ ${item.at}: ${item.activity ?? item.reason}`),
  ]
  if (report.omitted)
    lines.push(`Omitted branches: ${report.omitted}`)
  for (const [kind, section] of Object.entries({ nodes, choices, ends })) {
    for (const [reason, addresses] of Object.entries(section.reasons)) {
      if (addresses.length)
        lines.push(`${kind} ${reason}: ${addresses.join(', ')}`)
    }
  }
  for (const [kind, diff] of Object.entries(report.changes ?? {})) {
    for (const [change, addresses] of Object.entries(diff)) {
      if (addresses.length)
        lines.push(`${kind} ${change}: ${addresses.join(', ')}`)
    }
  }
  return lines.join('\n')
}
