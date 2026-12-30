declare module '*.adv.md' {
  import type { RuntimeProgram } from '@advjs/runtime'

  const program: RuntimeProgram
  export default program
}
