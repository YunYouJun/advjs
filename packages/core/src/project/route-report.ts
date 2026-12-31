import type { runStoryRoutes, StoryRoute } from './story-routes'

type Coverage = Pick<Awaited<ReturnType<typeof runStoryRoutes>>, 'nodes' | 'choices' | 'ends'>

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function only(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every(key => keys.includes(key))
}

function validStep(value: unknown) {
  if (!object(value))
    return false
  return (only(value, ['choiceId']) && typeof value.choiceId === 'string')
    || (only(value, ['label']) && typeof value.label === 'string')
    || (only(value, ['activity', 'result']) && typeof value.activity === 'string' && Object.hasOwn(value, 'result'))
}

/** Accept an authored JSON array or a generated report. Don't silently ignore misspelt assertions. */
export function parseStoryRoutes(json: string): StoryRoute[] {
  const input: unknown = JSON.parse(json)
  const routes = object(input) ? input.routes : input
  if (!Array.isArray(routes) || !routes.length)
    throw new TypeError('Expected at least one story route')
  const names = new Set<string>()
  for (const [i, route] of routes.entries()) {
    if (!object(route) || !only(route, ['name', 'steps', 'expect', 'maxSteps', 'verifySaves'])
      || typeof route.name !== 'string' || !route.name.trim() || names.has(route.name)
      || !Array.isArray(route.steps) || !route.steps.every(validStep)
      || (route.maxSteps !== undefined && (!Number.isSafeInteger(route.maxSteps) || Number(route.maxSteps) < 1))
      || (route.verifySaves !== undefined && typeof route.verifySaves !== 'boolean')) {
      throw new TypeError(`Invalid or duplicate story route at index ${i}`)
    }
    names.add(route.name)
    const expectation = route.expect
    if (expectation !== undefined && (!object(expectation) || !only(expectation, ['end', 'variables'])
      || (expectation.end !== undefined && (typeof expectation.end !== 'string' || !expectation.end.includes('#')))
      || (expectation.variables !== undefined && !object(expectation.variables)))) {
      throw new TypeError(`Invalid assertions for ${route.name}`)
    }
  }
  return routes
}

/** Only report a regression for a previously exercised address that still exists. */
export function compareStoryCoverage(previous: unknown, current: Coverage) {
  function changes(kind: keyof Coverage) {
    const group = object(previous) ? previous[kind] : undefined
    const values = object(group) ? group.covered : undefined
    if (!Array.isArray(values) || values.some(key => typeof key !== 'string'))
      throw new TypeError(`Invalid story coverage baseline: ${kind}`)
    const before = new Set<string>(values)
    const hit = new Set(current[kind].covered)
    const missing = new Set(current[kind].missing)
    return {
      gained: [...hit].filter(key => !before.has(key)),
      lost: [...before].filter(key => missing.has(key)),
      removed: [...before].filter(key => !hit.has(key) && !missing.has(key)),
    }
  }
  return { nodes: changes('nodes'), choices: changes('choices'), ends: changes('ends') }
}
