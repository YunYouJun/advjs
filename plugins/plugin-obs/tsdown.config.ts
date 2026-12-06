import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
  deps: {
    neverBundle: ['advjs', '@advjs/client', '@advjs/core', '@advjs/shared', '@advjs/types', 'vue', 'pinia'],
  },
})
