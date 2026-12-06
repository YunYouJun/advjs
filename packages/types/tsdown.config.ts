import { defineConfig } from 'tsdown'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
  deps: {
    neverBundle: [
      'mdast',
      '@vueuse/core',
      '@vueuse/shared',
      /^@advjs\//,
      '@advjs/client',
      'vfile',
      ...Object.keys(pkg.peerDependencies),
    ],
  },
})
