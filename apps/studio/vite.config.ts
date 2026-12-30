/// <reference types="vitest" />

import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parse as parseYaml } from 'yaml'

const legacyPluginPackage: string = '@vitejs/plugin-legacy'
const vuePluginPackage: string = '@vitejs/plugin-vue'
const unocssPluginPackage: string = 'unocss/vite'
const pwaPluginPackage: string = 'vite-plugin-pwa'
const componentsPluginPackage: string = 'unplugin-vue-components/vite'

const FORBIDDEN_PRODUCTION_AI_MODULES = [
  '/agent/byok-dev/',
  '/stores/useAiSettingsStore.ts',
  '/utils/aiClient.ts',
  '/utils/aiImageClient.ts',
  '/utils/aiProviderRegistry.ts',
  '/utils/embeddingClient.ts',
  '/utils/resolveAiConfig.ts',
  '/utils/ttsClient.ts',
] as const

const FORBIDDEN_PRODUCTION_AI_TEXT = [
  'ByokDevAgentRuntime',
  'advjs-studio-ai-settings',
  'apiKey',
  'aiApiKey',
  'aiImageApiKey',
  'ttsApiKey',
  'embeddingApiKey',
  'customBaseURL',
  'api.deepseek.com',
  'api.openai.com',
  'api.siliconflow.cn',
  'openrouter.ai/api',
] as const

function managedAiProductionGuard() {
  return {
    name: 'advjs-studio:managed-ai-production-guard',
    generateBundle(_options: unknown, bundle: Record<string, { code?: string, modules?: Record<string, unknown> }>) {
      const violations: string[] = []
      for (const [fileName, output] of Object.entries(bundle)) {
        for (const moduleId of Object.keys(output.modules ?? {})) {
          const normalized = moduleId.replaceAll('\\', '/')
          if (FORBIDDEN_PRODUCTION_AI_MODULES.some(fragment => normalized.includes(fragment)))
            violations.push(`${fileName}: ${normalized}`)
        }
        for (const forbidden of FORBIDDEN_PRODUCTION_AI_TEXT) {
          if (output.code?.includes(forbidden))
            violations.push(`${fileName}: contains ${forbidden}`)
        }
      }
      if (violations.length) {
        throw new Error([
          'Studio production output contains legacy BYOK or direct-provider code:',
          ...[...new Set(violations)].sort().map(item => `- ${item}`),
        ].join('\n'))
      }
    },
  }
}

// https://vitejs.dev/config/
export default async function createViteConfig({ command }: { command: 'serve' | 'build' }) {
  // Keep Vite plugin imports dynamic so editors using legacy moduleResolution do not fail on package .d.ts/.d.mts exports.
  const [
    { default: legacy },
    { default: vue },
    { default: UnoCSS },
    { VitePWA },
    { default: Components },
  ] = await Promise.all([
    import(legacyPluginPackage),
    import(vuePluginPackage),
    import(unocssPluginPackage),
    import(pwaPluginPackage),
    import(componentsPluginPackage),
  ])

  // The embedded `@advjs/client` runtime (Play tab) renders `AdvGame.vue`,
  // whose template references game components (AdvContainer / AdvDialogBox /
  // AdvChoice / AdvGameUI / ...) **without importing them** — the main advjs
  // app resolves these via unplugin-vue-components auto-import over both the
  // client component tree and the active theme's components (AdvIcon et al.
  // live in theme-default). Studio embeds the runtime directly, so without the
  // same auto-import those children fail to resolve and the game renders blank.
  const advComponentDirs = [
    path.join(import.meta.dirname, '../../packages/client/components'),
    path.join(import.meta.dirname, '../../themes/theme-default/components'),
  ]

  const callbackOutputs = new Set<string>()
  return {
    // Define replacement text must be a literal: inserting import.meta.env.DEV
    // here happens after Vite's env pass and leaves an undefined env at runtime.
    define: {
      __DEV__: command === 'serve' ? 'true' : 'false',
    },
    plugins: [
      // The runtime and Studio share Vue I18n. Reuse the engine dictionaries;
      // Studio merges its own authoring copy over them without losing nested keys.
      {
        name: 'advjs-studio:game-locales',
        resolveId(id: string) {
          if (id === '/@advjs/locales' || id === 'virtual:advjs-game-locales')
            return '\0virtual:advjs-locales'
        },
        load(this: { addWatchFile: (file: string) => void }, id: string) {
          if (id !== '\0virtual:advjs-locales')
            return
          const messages = Object.fromEntries(['en', 'zh-CN'].map((locale) => {
            const file = path.join(import.meta.dirname, `../../packages/client/locales/${locale}.yml`)
            this.addWatchFile(file)
            return [locale, parseYaml(readFileSync(file, 'utf8'))]
          }))
          return `export default ${JSON.stringify(messages)}`
        },
      },
      UnoCSS(),
      Components({
        // Scope strictly to the @advjs/client component tree. Studio's own
        // components are explicitly imported, so we deliberately do NOT scan
        // src/components here to avoid surprise global auto-registration.
        dirs: advComponentDirs,
        extensions: ['vue'],
        include: [/\.vue$/, /\.vue\?vue/],
        dts: false,
      }),
      vue(),
      ...(process.env.VITE_LEGACY_BUILD === 'false' ? [] : [legacy()]),
      managedAiProductionGuard(),
      // Build separately. Legacy entry probes use inline/data: scripts and the
      // editor's chunk graph would make a 4 MB download block OAuth completion.
      {
        name: 'advjs-studio:callback',
        apply: 'build' as const,
        async writeBundle(output: { dir?: string, format?: string }) {
          if (output.format !== 'es' || !output.dir || callbackOutputs.has(output.dir))
            return
          callbackOutputs.add(output.dir)
          const { build } = await import('vite')
          await build({
            configFile: false,
            root: import.meta.dirname,
            publicDir: false,
            build: {
              outDir: output.dir,
              emptyOutDir: false,
              rollupOptions: { input: path.resolve(import.meta.dirname, 'auth/callback.html') },
            },
          })
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['favicon.ico'],
        manifest: {
          name: 'ADV.JS Studio',
          short_name: 'ADV Studio',
          description: 'Visual novel creation studio',
          theme_color: '#2563eb',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          // Monaco editor ts.worker.js ~7MB, editor.api2 ~4MB
          maximumFileSizeToCacheInBytes: 10 * 1000 * 1000,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          // The OAuth entry handles its own response. Never precache it or serve the SPA instead.
          globIgnores: ['auth/callback.html'],
          navigateFallbackDenylist: [/^\/auth\/callback/, /^\/\.well-known\//],
          runtimeCaching: [
            {
              // Cache app shell and static assets
              urlPattern: /^https:\/\/.*\.(js|css|html|png|svg|ico|woff2)$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'static-assets',
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
                },
              },
            },
          ],
        },
      }),
    ],
    build: {
      chunkSizeWarningLimit: 5000,
      // Pages uploads the original files; gzip estimates only add build work.
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            const normalized = id.replace(/\\/g, '/')
            // Monaco Editor — largest dependency, cache separately
            if (normalized.includes('monaco-editor'))
              return 'monaco-editor'
            if (normalized.includes('node_modules/pixi.js/') || normalized.includes('node_modules/@pixi/'))
              return 'pixi'
            if (
              normalized.includes('node_modules/three/')
              || normalized.includes('node_modules/@babylonjs/')
              || normalized.includes('node_modules/@google/model-viewer/')
            ) {
              return '3d-engine'
            }
            if (normalized.includes('node_modules/@vue-flow/'))
              return 'vue-flow'
            if (
              normalized.includes('node_modules/unified/')
              || normalized.includes('node_modules/remark-')
              || normalized.includes('node_modules/rehype-')
              || normalized.includes('node_modules/mdast-')
              || normalized.includes('node_modules/micromark')
              || normalized.includes('node_modules/unist-')
              || normalized.includes('node_modules/markdown-it')
            ) {
              return 'markdown-parser'
            }
            if (
              normalized.includes('node_modules/dexie/')
              || normalized.includes('node_modules/jszip/')
              || normalized.includes('node_modules/zod/')
            ) {
              return 'data-utils'
            }
            if (
              normalized.includes('node_modules/vue/')
              || normalized.includes('node_modules/@vue/')
              || normalized.includes('node_modules/vue-router/')
              || normalized.includes('node_modules/pinia/')
              || normalized.includes('node_modules/vue-i18n/')
            ) {
              return 'vue-vendor'
            }
          },
        },
      },
    },
    resolve: {
      alias: [
        // Client and theme components still use the package's public barrel.
        // Point only that exact import at the embed-safe surface; subpath
        // imports continue to resolve through the package exports normally.
        {
          find: /^@advjs\/client$/,
          replacement: path.join(import.meta.dirname, '../../packages/client/embed.ts'),
        },
        {
          find: /^@advjs\/agent$/,
          replacement: path.join(import.meta.dirname, '../../packages/agent/src/index.ts'),
        },
        { find: '@', replacement: path.join(import.meta.dirname, 'src') },
        { find: /^@advjs\/runtime\/internal$/, replacement: path.join(import.meta.dirname, '../../packages/runtime/src/internal.ts') },
        { find: /^@advjs\/runtime$/, replacement: path.join(import.meta.dirname, '../../packages/runtime/src/index.ts') },
        { find: /^@advjs\/types$/, replacement: path.join(import.meta.dirname, '../../packages/types/src/index.ts') },
        { find: '@advjs/parser', replacement: path.join(import.meta.dirname, '../../packages/parser/src/index.ts') },
      ],
    },
    test: {
      globals: true,
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      exclude: ['tests/**', 'src/**/*.e2e.*'],
    },
  }
}
