import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

function source(path: string) {
  return fileURLToPath(new URL(`../../packages/${path}.ts`, import.meta.url))
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [vue()],
  resolve: {
    alias: [
      { find: /^@advjs\/assets$/, replacement: source('assets/src/index') },
      { find: '@advjs/runtime/internal', replacement: source('runtime/src/internal') },
      { find: '@advjs/runtime', replacement: source('runtime/src/index') },
      // Keep compiler, Editor and Node dependencies out of the player.
      { find: /^@advjs\/core$/, replacement: fileURLToPath(new URL('./core.ts', import.meta.url)) },
      { find: /^@advjs\/types$/, replacement: source('types/src/index') },
    ],
  },
})
