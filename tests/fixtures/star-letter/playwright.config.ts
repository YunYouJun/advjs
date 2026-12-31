import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3389'
const webkit = process.env.ADV_LETTER_BROWSER === 'webkit'
export default defineConfig({
  testDir: '.',
  testMatch: process.env.ADV_SOAK_MINUTES ? 'soak.spec.ts' : ['journey.spec.ts', 'preferences.spec.ts', 'media.spec.ts'],
  timeout: 60000,
  use: { baseURL, actionTimeout: 6000, browserName: webkit ? 'webkit' : 'chromium', channel: webkit ? undefined : process.env.ADV_BENCH_CHANNEL },
  webServer: {
    command: 'pnpm exec vite preview --config demo/star-letter/vite.config.ts --host 127.0.0.1 --port 3389 --strictPort',
    cwd: fileURLToPath(new URL('../../..', import.meta.url)),
    url: baseURL,
  },
})
