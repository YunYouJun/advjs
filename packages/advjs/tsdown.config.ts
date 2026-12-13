import { defineConfig } from 'tsdown'
import { ADV_VIRTUAL_MODULES } from './node/config/constants.ts'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  entry: {
    'client/index': 'client/index.ts',
    'node/index': 'node/index.ts',
    'node/cli/index': 'node/cli/index.ts',
    'vite/index': 'node/vite/framework.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  deps: {
    neverBundle: [
      '@advjs/plugin-cos',
      '@playwright/test',
      'mdast',
      ...Object.keys(pkg.dependencies),
      ...ADV_VIRTUAL_MODULES,
    ],
  },
})
