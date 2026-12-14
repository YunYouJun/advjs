import { defineConfig } from 'bumpp'
import { ALIGNED_PACKAGE_PATHS } from './scripts/release/package-specs.mjs'

// Runs `bumpp` to update aligned package versions + release constants, then
// syncs internal `workspace:<version>` pins and `pnpm-lock.yaml` without
// pushing directly to the protected `main` branch.
export default defineConfig({
  all: true,
  commit: false,
  tag: false,
  push: false,
  install: false,
  files: [
    ...ALIGNED_PACKAGE_PATHS.map(dir => (dir === '.' ? 'package.json' : `${dir}/package.json`)),
    'scripts/release/package-specs.mjs',
    'tests/launch/packed-install.test.ts',
  ],
  execute: 'node scripts/release/sync-workspace-versions.mjs',
})
