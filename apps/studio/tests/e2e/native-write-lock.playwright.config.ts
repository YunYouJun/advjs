import { defineConfig } from '@playwright/test'
import fixtureConfig from './studio-fixture.playwright.config'

export default defineConfig({ ...fixtureConfig, testMatch: 'native-write-lock.spec.ts' })
