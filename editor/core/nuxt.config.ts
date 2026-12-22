import { createRequire } from 'node:module'
import path, { resolve } from 'node:path'
import process from 'node:process'
import { simpleGit } from 'simple-git'
import { commonAliasMap, packagesDir, themesDir } from '../../config/monorepo-vite'

import { resolveOptions } from '../../packages/advjs/node/options/utils'
import ADV from '../../packages/advjs/node/vite/framework'
import { pwa } from './app/config/pwa'
import { appDescription } from './app/constants/index'
import { editorBuildContract } from './build-contract'
import { editorBundledPlugins } from './bundled-plugins'
import { resolveEditorCapabilities } from './capabilities'

const editorCapabilities = resolveEditorCapabilities(process.env)
const monacoPublicDirectory = path.join(path.dirname(createRequire(import.meta.url).resolve('monaco-editor/package.json')), 'esm')
const clarityId = editorCapabilities.integrations.analytics
  ? process.env.ADVJS_EDITOR_CLARITY_ID
  : undefined

const options = await resolveOptions({
  env: 'plugin',
  theme: 'default',
}, '')

const git = simpleGit()
/**
 * simple-git 获取当前最新 git commit
 */
async function getLatestCommit() {
  try {
    const commit = await git.log({ n: 1 }) // 获取最近1条提交记录
    const latestCommit = commit.all[0] // 提取第一条记录
    return latestCommit?.hash // 返回最新提交的哈希值
  }
  catch (err) {
    console.error('获取 commit 失败:', err)
  }
}

/**
 * add global env
 */
import.meta.env.VITE_APP_BUILD_TIME = Date.now().toString()
getLatestCommit().then((hash) => {
  import.meta.env.VITE_APP_LATEST_COMMIT_HASH = hash
})

export default defineNuxtConfig({
  buildDir: process.env.ADVJS_EDITOR_BUILD_DIR || '.nuxt',
  ssr: false,

  routeRules: {
    '/': { ssr: false },
  },

  alias: {
    '@advjs/editor': `${resolve(__dirname, '.')}`,
    ...commonAliasMap,
  },

  imports: {
    dirs: [
      './composables',
      './stores',
      './utils',
    ],
  },

  modules: [
    '@vueuse/nuxt',
    '@unocss/nuxt',
    '@pinia/nuxt',
    '@nuxtjs/color-mode',
    '@vite-pwa/nuxt',
    '@advjs/gui/nuxt',
    'nuxt-monaco-editor',
    '@nuxtjs/i18n',
    'nuxt-auth-utils',
  ],

  future: {
    compatibilityVersion: 4,
  },

  experimental: {
    // when using generate, payload js assets included in sw precache manifest
    // but missing on offline, disabling extraction it until fixed
    payloadExtraction: false,
    renderJsonPayloads: true,
    typedPages: true,
  },

  compatibilityDate: '2024-08-14',

  css: [
  ],

  colorMode: {
    // avoid conflict with game dark mode
    classPrefix: 'editor-',
    classSuffix: '',
    preference: 'dark',
    fallback: 'dark',
  },

  nitro: {
    preset: editorBuildContract.preset,
    // Keep worker URLs stable when the Monaco module's Vite copy preserves
    // pnpm's dependency path instead of emitting the expected vs/ directory.
    publicAssets: [{ dir: monacoPublicDirectory, baseURL: '/_nuxt/nuxt-monaco-editor/' }],
    ignore: [
      ...editorCapabilities.integrations.feishu
        ? []
        : ['api/auth/feishu.get.ts', 'api/auth/feishu/**', 'api/feishu/**'],
      ...editorCapabilities.integrations.github
        ? []
        : ['api/auth/github.get.ts'],
      ...editorCapabilities.integrations.analytics
        ? []
        : ['api/pageview.ts'],
    ],
    output: {
      dir: process.env.ADVJS_EDITOR_OUTPUT_DIR || editorBuildContract.outputDirectory,
      publicDir: process.env.ADVJS_EDITOR_OUTPUT_DIR ? resolve(process.env.ADVJS_EDITOR_OUTPUT_DIR, 'public') : editorBuildContract.publicDirectory,
      serverDir: process.env.ADVJS_EDITOR_OUTPUT_DIR ? resolve(process.env.ADVJS_EDITOR_OUTPUT_DIR, 'server') : editorBuildContract.serverDirectory,
    },
    esbuild: {
      options: {
        target: 'esnext',
      },
    },
    prerender: {
      crawlLinks: false,
      routes: ['/'],
      ignore: ['/hi'],
    },
  },

  app: {
    head: {
      viewport: 'width=device-width,initial-scale=1',
      link: [
        // { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: appDescription },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      ],
      script: [
        // https://clarity.microsoft.com/
        ...clarityId
          ? [{
              type: 'text/javascript' as const,
              innerHTML: `(function(c,l,a,r,i,t,y){
            c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
            t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
            y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
        })(window, document, "clarity", "script", ${JSON.stringify(clarityId)});`,
            }]
          : [],
      ],
    },
  },

  components: [
    // remove prefix
    { path: '~/components', pathPrefix: false },
    // base components from @advjs/client (priority: 1)
    { path: path.resolve(packagesDir, 'client/components'), pathPrefix: false, priority: 1 },
    // theme components override client components (priority: 2)
    { path: path.resolve(themesDir, 'theme-default/components'), pathPrefix: false, priority: 2 },
  ],

  pwa: {
    ...pwa,
    disable: editorCapabilities.mode === 'local',
  },

  devtools: {
    enabled: true,
  },

  vue: {
    compilerOptions: {
      isCustomElement: (tag: string) => {
        const customElements = [
          'model-viewer',
        ]
        return customElements.includes(tag)
      },
    },
    runtimeCompiler: true,
  },

  vite: {
    define: {
      // dev adv.js
      __DEV__: 'true',
    },

    optimizeDeps: {
      include: [
        'qrcode', // CJS
        'pixi.js',
        '@vue/devtools-core',
        '@vue/devtools-kit',
        'colord',
        'reka-ui',
        'splitpanes',
        '@iconify/vue',
        'dayjs', // CJS
        'js-yaml',
        'rehype-stringify',
        'remark-frontmatter',
        'remark-gfm',
        'remark-parse',
        'remark-rehype',
        'unified',
      ],
    },

    plugins: [
      editorBundledPlugins(process.env.ADVJS_EDITOR_PLUGIN_ENTRIES, process.env.ADVJS_EDITOR_PLUGIN_PACKAGES),
      // Nuxt compiles only the two locale files registered below.
      ADV({ ...options, playerLocales: ['en', 'zh-CN'] }, { i18n: false }),
    ],
  },

  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'en',
    // The editor owns persisted preferences and browser detection without route redirects.
    detectBrowserLanguage: false,
    langDir: 'locales',
    locales: [
      { code: 'en', language: 'en', name: 'English', files: ['../../../../packages/client/locales/en.yml', 'en.json'] },
      { code: 'zh-CN', language: 'zh-CN', name: '中文（简体）', files: ['../../../../packages/client/locales/zh-CN.yml', 'zh-CN.json'] },
    ],
  },

  runtimeConfig: {
    public: {
      editorCapabilities,
    },
    feishu: {
      appId: '',
      appSecret: '',
      bitableAppToken: '',
      redirectUri: '',
    },
    oauth: {
      github: {
        clientId: '',
        clientSecret: '',
      },
    },
  },
})
