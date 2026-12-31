import type { RuntimeSnapshot } from '../packages/runtime/src'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { build } from 'vite'

/** Isolated browser, real client adapter. Never touch an existing profile's save slots. */
export async function measureBrowserStorage(snapshots: RuntimeSnapshot[]) {
  const source = (path: string) => fileURLToPath(new URL(`../packages/${path}.ts`, import.meta.url))
  const result = await build({
    configFile: false,
    logLevel: 'error',
    resolve: {
      alias: {
        '@advjs/runtime/internal': source('runtime/src/internal'),
        '@advjs/runtime': source('runtime/src/index'),
        '@advjs/types': source('types/src/index'),
        '@advjs/core': source('core/src/storage/index'),
      },
    },
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL('./benchmark-storage.ts', import.meta.url)), name: 'advStorage', formats: ['iife'] },
    },
  })
  const output = Array.isArray(result) ? result[0] : result
  if (!('output' in output) || output.output[0]?.type !== 'chunk')
    throw new Error('The browser adapter did not build')
  const browser = await chromium.launch({
    channel: process.env.ADV_BENCH_CHANNEL,
    args: ['--enable-precise-memory-info'],
  })
  try {
    const page = await browser.newPage()
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Storage</title>' }))
    await page.goto('http://localhost/')
    await page.addScriptTag({ content: output.output[0].code })
    const reports = []
    for (const snapshot of snapshots) {
      const report = await page.evaluate(raw => (window as unknown as {
        advStorage: typeof import('./benchmark-storage')
      }).advStorage.measure(raw), JSON.stringify(snapshot))
      reports.push(report)
    }
    return { chromium: browser.version(), reports }
  }
  finally {
    await browser.close()
  }
}
