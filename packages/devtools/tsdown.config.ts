import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    vite: 'src/vite.ts',
    devframe: 'src/devframe.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  outExtensions: () => ({ js: '.mjs', dts: '.d.ts' }),
  deps: {
    neverBundle: ['vite', 'vue', 'vue-router', 'unstorage', 'nitropack'],
  },
})
