import { defineConfig } from '@playwright/test'
import fixtureConfig from './studio-fixture.playwright.config'

export default defineConfig({ ...fixtureConfig, testMatch: 'file-compensation.spec.ts' })
