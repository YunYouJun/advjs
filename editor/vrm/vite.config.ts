import path from 'node:path'
import VueI18n from '@intlify/unplugin-vue-i18n/vite'
import Shiki from '@shikijs/markdown-exit'
import Vue from '@vitejs/plugin-vue'
import LinkAttributes from 'markdown-it-link-attributes'
import Unocss from 'unocss/vite'
import Components from 'unplugin-vue-components/vite'
import Markdown from 'unplugin-vue-markdown/vite'
import { defineConfig } from 'vite'
import Inspect from 'vite-plugin-inspect'

import { VitePWA } from 'vite-plugin-pwa'
import Layouts from 'vite-plugin-vue-layouts-next'
import VueRouter from 'vue-router/vite'

import { commonAlias, themesDir } from '../../config/monorepo-vite'
import { ADV_VIRTUAL_MODULES } from '../../packages/advjs/node/config/constants'

const markdownWrapperClasses = 'prose prose-sm m-auto text-left'

// Regular expressions moved to module scope to avoid re-compilation
const VUE_REGEX = /\.vue$/
const VUE_QUERY_REGEX = /\.vue\?vue/
const MD_REGEX = /\.md$/
const HTTPS_REGEX = /^https?:\/\//
const VUE_I18N_PATTERN = 'vue-i18n'

function vrmManualChunks(id: string) {
  const normalizedId = id.replaceAll('\\', '/')
  if (normalizedId.includes('@babylonjs/core'))
    return 'babylonjs-core'
  if (normalizedId.includes('@babylonjs/gui'))
    return 'babylonjs-gui'
  if (normalizedId.includes('@babylonjs/loaders'))
    return 'babylonjs-loaders'
  if (normalizedId.includes('@babylonjs/materials'))
    return 'babylonjs-materials'
  if (normalizedId.includes('babylon-vrm-loader'))
    return 'babylon-vrm-loader'
}

export default defineConfig((config) => {
  return {
    define: {
      __DEV__: config.mode === 'development',
    },
    // The generated route table hides the viewport and auto-imported inspector
    // from the initial scan. Discover them before opening the first local file.
    optimizeDeps: {
      entries: ['index.html', 'src/pages/index.vue', 'src/components/*.vue'],
    },
    server: {
      fs: {
        strict: false,
      },
    },
    resolve: {
      alias: [
        { find: '~/', replacement: `${path.resolve(__dirname, 'src')}/` },
        ...commonAlias,
      ],
    },

    build: {
      rollupOptions: {
        external: [
          ...ADV_VIRTUAL_MODULES,
        ],
        output: {
          manualChunks: vrmManualChunks,
        },
      },
    },

    plugins: [
      Vue({
        include: [VUE_REGEX, MD_REGEX],
      }),

      // https://github.com/posva/unplugin-vue-router
      VueRouter({
        extensions: ['.vue', '.md'],
        dts: 'src/route-map.d.ts',
      }),

      // https://github.com/loicduong/vite-plugin-vue-layouts-next
      Layouts(),

      // https://github.com/antfu/unplugin-vue-components
      Components({
        dirs: ['src/components', path.resolve(themesDir, 'components')],
        // allow auto load markdown components under `./src/components/`
        extensions: ['vue', 'md'],

        // allow auto import and register components used in markdown
        include: [VUE_REGEX, VUE_QUERY_REGEX, MD_REGEX],
        dts: 'src/components.d.ts',
      }),

      // https://github.com/antfu/unocss
      // see unocss.config.ts for config
      Unocss(),

      // https://github.com/antfu/unplugin-vue-markdown
      Markdown({
        wrapperClasses: markdownWrapperClasses,
        headEnabled: true,
        markdownSetup(md) {
          // https://prismjs.com/
          md.use(LinkAttributes, {
            pattern: HTTPS_REGEX,
            attrs: {
              target: '_blank',
              rel: 'noopener',
            },
          })
          md.use(Shiki({
            defaultColor: false,
            themes: {
              light: 'vitesse-light',
              dark: 'vitesse-dark',
            },
          }))
        },
        exclude: ['**/*.adv.md'],
      }),

      // https://github.com/antfu/vite-plugin-pwa
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'robots.txt'],
        manifest: {
          name: 'VRM Editor',
          short_name: 'VRM',
          theme_color: '#0078e7',
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5000000,
        },
      }),

      // https://github.com/intlify/bundle-tools/tree/main/packages/unplugin-vue-i18n
      VueI18n({
        runtimeOnly: true,
        compositionOnly: true,
        include: [path.resolve(__dirname, 'locales/**')],
      }),

      // https://github.com/antfu/vite-plugin-inspect
      Inspect({
        // change this to enable inspect for debugging
        enabled: false,
      }),
    ],

    // https://github.com/vitest-dev/vitest
    test: {
      include: ['test/**/*.test.ts'],
      environment: 'jsdom',
      deps: {
        inline: ['@vue', '@vueuse'],
      },
    },

    // https://github.com/antfu/vite-ssg
    ssgOptions: {
      script: 'async',
      formatting: 'minify',
    },

    ssr: {
      // TODO: workaround until they support native ESM
      noExternal: ['workbox-window', VUE_I18N_PATTERN],
    },
  }
})
