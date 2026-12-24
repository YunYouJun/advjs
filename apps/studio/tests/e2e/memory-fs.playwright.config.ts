import { defineConfig, devices } from '@playwright/test'
import fixtureConfig from './studio-fixture.playwright.config'

export default defineConfig({
  ...fixtureConfig,
  testMatch: 'memory-fs.spec.ts',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
