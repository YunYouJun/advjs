import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { commonAlias } from '../../config/monorepo-vite'

const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  resolve: {
    alias: commonAlias,
  },
  server: {
    fs: {
      allow: [repositoryRoot],
    },
  },
})
