import process from 'node:process'
import { fileURLToPath } from 'node:url'
import Vue from '@vitejs/plugin-vue'
import { defaultExclude, defineConfig } from 'vitest/config'

export default defineConfig({
  define: {
    __DEV__: 'false',
  },
  resolve: {
    alias: {
      '@advjs/editor-sdk/node': fileURLToPath(new URL('./packages/editor-sdk/src/node.ts', import.meta.url)),
      '@advjs/editor-sdk': fileURLToPath(new URL('./packages/editor-sdk/src/index.ts', import.meta.url)),
      '@advjs/audio': fileURLToPath(new URL('./packages/audio/src/index.ts', import.meta.url)),
      '@advjs/parser/character': fileURLToPath(new URL('./packages/parser/src/character-entry.ts', import.meta.url)),
      '@advjs/parser': fileURLToPath(new URL('./packages/parser/src/index.ts', import.meta.url)),
      '@advjs/core/vite': fileURLToPath(new URL('./packages/core/src/compiler/vite.ts', import.meta.url)),
      '@advjs/runtime/internal': fileURLToPath(new URL('./packages/runtime/src/internal.ts', import.meta.url)),
      '@advjs/runtime': fileURLToPath(new URL('./packages/runtime/src/index.ts', import.meta.url)),
      '@advjs/types': fileURLToPath(new URL('./packages/types/src/index.ts', import.meta.url)),
      '@advjs/assets': fileURLToPath(new URL('./packages/assets/src/index.ts', import.meta.url)),
      '@advjs/plugin-three': fileURLToPath(new URL('./plugins/plugin-three/src/index.ts', import.meta.url)),
      '@advjs/template': fileURLToPath(new URL('./packages/advjs/template', import.meta.url)),
      '#advjs/data': fileURLToPath(new URL('./tests/fixtures/adv-data.ts', import.meta.url)),
      '#advjs/game/chapters': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '#advjs/game/characters': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '#advjs/game/scenes': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '#advjs/runtime-plugins': fileURLToPath(new URL('./tests/fixtures/runtime-plugins.ts', import.meta.url)),
      '#advjs/setups/adv': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '#advjs/setups/main': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '#advjs/styles': fileURLToPath(new URL('./tests/fixtures/empty-list.ts', import.meta.url)),
      '/@advjs/locales': fileURLToPath(new URL('./tests/fixtures/locales.ts', import.meta.url)),
    },
  },
  test: {
    // Desktop and both Studio apps run their own suites. Skip nested checkouts.
    exclude: [...defaultExclude, '.claude/worktrees/**', '**/e2e/**', 'apps/desktop/**', 'apps/studio/**', 'apps/studio-ios/**'],

    reporters: [process.env.CI ? ['html', { outputDir: 'vitest-report' }] : 'default'],

    projects: [
      {
        extends: true,
        test: {
          name: 'advjs',
          include: [
            'tests/unit/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
            'packages/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
            'plugins/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
            'skills/*/tests/*.{test,spec}.{js,mjs,cjs,ts}',
          ],
          exclude: [...defaultExclude, '.claude/worktrees/**', '**/e2e/**', 'apps/desktop/**', 'apps/studio/**', 'apps/studio-ios/**', 'packages/advjs/skills/**'],
          environment: 'node',
          fileParallelism: true,
        },
      },
      {
        extends: true,
        test: {
          name: 'advjs:launch',
          include: ['tests/launch/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}', 'tests/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
          environment: 'node',
          // Several launch tests build and package the same workspace artifacts.
          // Running test files concurrently races on dist/ and Nuxt's build lock.
          fileParallelism: false,
        },
      },
    ],
  },

  plugins: [
    Vue(),
  ],
})
