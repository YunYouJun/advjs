import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4355'

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'evidence/playwright',
  tsconfig: '../../tests/tsconfig.playwright.json',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL,
    serviceWorkers: 'block',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'pnpm build && pnpm exec vite preview --host 127.0.0.1 --port 4355 --strictPort',
    url: baseURL,
    timeout: 120_000,
  },
})
