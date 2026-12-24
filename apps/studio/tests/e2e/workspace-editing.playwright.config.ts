import { defineConfig } from '@playwright/test'
import fixtureConfig from './studio-fixture.playwright.config'

export default defineConfig({ ...fixtureConfig, testMatch: 'workspace-editing.spec.ts' })
