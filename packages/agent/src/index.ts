// Production surface: browser clients talk only to the managed REST/SSE API.
// Local BYOK support must be imported explicitly from ./byok-dev in dev/test code.
// Legacy 6-role DAG orchestration is isolated under ./creative-team-compat (P6).
export * from './capabilities'
export * from './core'
export * from './core/task-store'
export * from './managed'
export * from './media'
export * from './proposals'
export * from './verifier'
