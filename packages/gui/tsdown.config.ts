import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    'node/index': 'node/index.ts',
    'unocss/index': 'unocss/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: false,
  outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
})
