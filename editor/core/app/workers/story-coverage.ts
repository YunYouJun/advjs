import type { CoverageInput, CoverageMessage } from '../utils/story-coverage'
import { exploreStoryRoutes } from '@advjs/core/authoring'

// An isolated, read-only rehearsal. No editor store, workspace access, persistence or host effects.
globalThis.onmessage = async ({ data }: MessageEvent<CoverageInput>) => {
  try {
    const { program, variables, locations } = data
    if (!program)
      throw new Error('No compiled program')
    const { nodes, choices, ends, attempted, interrupted, omitted } = await exploreStoryRoutes({
      program,
      initialVariables: variables && typeof variables === 'object' && !Array.isArray(variables) ? variables : undefined,
      sourceMap: locations,
    })
    globalThis.postMessage({ report: { nodes, choices, ends, attempted, interrupted, omitted } } satisfies CoverageMessage)
  }
  catch (error) {
    globalThis.postMessage({ error: String(error) } satisfies CoverageMessage)
  }
}
