import type { RuntimeProgram } from '@advjs/types'

// Only trust views created here. A frozen root supplied by a caller may have mutable children.
const views = new WeakSet<RuntimeProgram>()

function freezeTree(value: unknown) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value))
      freezeTree(child)
  }
}

/** A JSON program is immutable for the lifetime of one installation, including across restore. */
export function createProgramView(program: RuntimeProgram): RuntimeProgram {
  const view = structuredClone(program)
  freezeTree(view)
  views.add(view)
  return view
}

export function isProgramView(program: RuntimeProgram) {
  return views.has(program)
}

export function shareOrCloneProgram(program: RuntimeProgram): RuntimeProgram {
  return isProgramView(program) ? program : structuredClone(program)
}
