import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    'index': 'src/index.ts',
    'byok-dev/index': 'src/byok-dev/index.ts',
    'creative-team/index': 'src/creative-team/index.ts',
    'evaluation/index': 'src/evaluation/index.ts',
    'evaluation/node': 'src/evaluation/node.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  deps: {
    neverBundle: ['@advjs/core', '@advjs/types'],
  },
})
