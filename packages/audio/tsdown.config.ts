import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    testing: 'src/testing.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  deps: {
    neverBundle: ['@advjs/types', '@advjs/assets'],
  },
})
