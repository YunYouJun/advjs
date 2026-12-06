import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    'index': 'src/index.ts',
    'client/index': 'client/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
  deps: {
    alwaysBundle: ['@antfu/utils'],
    neverBundle: ['advjs', '@advjs/client', '@advjs/core', '@advjs/shared', '@advjs/types', 'vue', 'defu'],
  },
})
