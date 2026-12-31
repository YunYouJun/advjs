// @ts-check
import process from 'node:process'
import antfu from '@antfu/eslint-config'

export default antfu(
  {
    unocss: true,
    formatters: true,
  },
  {
    ignores: [
      // gh-aw owns the compiled workflow and action pin serialization.
      '.github/workflows/*.lock.yml',
      '.github/aw/actions-lock.json',
      '**/.adv/**',
      '**/.codex/**',
      // Generated design-tool context contains copies of source snippets.
      '**/.superdesign/**',
      '**/cache/**',
      '**/test-results/**',
      '**/playwright-report/**',
      // Electron builds, development bundles, and native QA artifacts.
      'apps/desktop/.build/**',
      'apps/desktop/.dev/**',
      'apps/desktop/out/**',
      '**/CAPACITOR.md',
      '**/*.svg',
      // Capacitor native projects are generated/native code — never lint them.
      // Without this, `eslint .` floods the stylish formatter and crashes with
      // `RangeError: Invalid string length`.
      'apps/studio/android/**',
      'apps/studio-ios/Config/compliance-reference/**/*.xml',
      // Native Studio build outputs: SwiftPM/Xcode products, the bundled engine and golden data.
      'apps/studio-ios/**/.build/**',
      'apps/studio-ios/build/**',
      'apps/studio-ios/engine/dist/**',
      'apps/studio-ios/Packages/StudioKit/Sources/StudioKit/EngineBundle/**',
      'apps/studio-ios/Packages/StudioKit/Tests/StudioKitTests/Golden/**',
      'apps/studio-ios/StudioApp/Samples/**',
      'apps/studio-ios/StudioApp/OfflinePlayer.bundle/**',
      'apps/studio-ios/StudioAppUITests/OfflineFixture.bundle/**',
      // Asset catalogs are written by Xcode in its own JSON style.
      'apps/studio-ios/**/*.xcassets/**',
      'MATERIAL_*.md',
      'MISSING_*.md',
      'TEMPLATE_*.md',
    ],
  },
  {
    files: ['pnpm-workspace.yaml'],
    rules: {
      // Electron window discovery needs its own Playwright compatibility pin.
      'pnpm/yaml-no-duplicate-catalog-item': ['error', { allow: ['@playwright/test'] }],
    },
  },
  {
    files: ['packages/create-adv/templates/**/*'],
    rules: {
      // Disable catalog enforcement for template files
      'pnpm/json-enforce-catalog': 'off',
    },
  },
  {
    files: [
      'apps/studio/cloud/functions/**/package.json',
      'apps/studio/cloudbase/functions/**/package.json',
    ],
    rules: {
      // CloudBase functions are not workspace packages; catalog is unavailable
      'pnpm/json-enforce-catalog': 'off',
    },
  },
  {
    files: ['tests/fixtures/star-letter/tickets/*.json'],
    rules: {
      // Frozen localStorage values are compared byte-for-byte on upgrade and export.
      'jsonc/key-spacing': 'off',
      'jsonc/object-curly-spacing': 'off',
      'style/comma-spacing': 'off',
      'style/eol-last': 'off',
    },
  },
  {
    files: ['**/*.adv.md'],
    rules: {
      // AdvScript anchors (`{#start}`) also sit on scene lines, which Markdown does not see as headings.
      'markdown/no-missing-link-fragments': 'off',
    },
  },
  {
    files: ['apps/studio/**/*'],
    rules: {
      'no-console': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
      'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: '@advjs/runtime/internal',
          message: '@advjs/runtime/internal is private to @advjs/runtime and @advjs/core implementation code.',
        }],
      }],
    },
  },
  {
    files: ['packages/runtime/**/*', 'packages/core/src/**/*'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
)
