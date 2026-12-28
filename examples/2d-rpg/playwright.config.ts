import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4358'

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'evidence/playwright',
  tsconfig: '../../tests/tsconfig.playwright.json',
  use: { baseURL, locale: 'zh-CN' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: [{
    command: 'pnpm build && pnpm exec vite preview --host 127.0.0.1 --port 4358 --strictPort',
    url: baseURL,
    timeout: 120_000,
  }, {
    command: 'pnpm exec vite --host 127.0.0.1 --port 3358 --strictPort',
    url: 'http://127.0.0.1:3358',
    timeout: 120_000,
  }],
})
