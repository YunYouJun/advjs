import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    authoring: 'src/authoring.ts',
    runtime: 'src/runtime/headless.ts',
    compiler: 'src/compiler/index.ts',
    project: 'src/project/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  deps: {
    neverBundle: [
      'advjs',
      '@advjs/assets',
      '@advjs/parser',
      '@advjs/types',
      'consola',
      'unstorage',
      'vue',
    ],
  },
})
