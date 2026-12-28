import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3455'
const outDir = 'node_modules/.cache/studio-callback'

export default defineConfig({
  testDir: '.',
  testMatch: 'studio-callback.spec.ts',
  outputDir: resolve(import.meta.dirname, '../..', outDir, 'results'),
  use: { baseURL, locale: 'zh-CN', trace: 'off' },
  webServer: {
    cwd: resolve(import.meta.dirname, '../..'),
    command: `pnpm exec vite build --outDir "${outDir}/dist" && pnpm exec vite preview --outDir "${outDir}/dist" --host 127.0.0.1 --port 3455 --strictPort`,
    env: { VITE_ADVJS_STUDIO_API_ORIGIN: 'http://127.0.0.1:4380' },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180000,
  },
})
