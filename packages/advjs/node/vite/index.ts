import type { ResolvedAdvOptions } from '@advjs/types'
import type { PluginOption } from 'vite'
import type { AdvPluginOptions, AdvServerOptions } from '../options'
import { join } from 'node:path'
import VueI18n from '@intlify/unplugin-vue-i18n/vite'
import LinkAttributes from 'markdown-it-link-attributes'
import { resolve } from 'pathe'
import Markdown from 'unplugin-vue-markdown/vite'

import Layouts from 'vite-plugin-vue-layouts-next'
import VueRouter from 'vue-router/vite'

import { ensureDirSync } from '../utils/fs'
import { createComponentsPlugin } from './components'
import { createDevToolsPlugins } from './devtools'
import { createConfigPlugin } from './extendConfig'
import { createAdvLoader } from './loaders'
import { createRoutesFolders } from './routes'
// import { createClientSetupPlugin } from './setupClient'
import { createUnocssPlugin } from './unocss'
import { createVuePlugin } from './vue'

export { advFramework, vitePluginAdv } from './framework'

const httpsPattern = /^https?:\/\//

export async function ViteAdvPlugin(
  options: ResolvedAdvOptions,
  pluginOptions: AdvPluginOptions,
  serverOptions: AdvServerOptions = {},
): Promise<PluginOption[]> {
  // generated files for adv
  ensureDirSync(options.tempRoot)

  const plugins: PluginOption[] | Promise<PluginOption[]> = [
    createConfigPlugin(options),
    createUnocssPlugin(options, pluginOptions),

    createVuePlugin(options, pluginOptions),
    createAdvLoader(options, serverOptions),

    // https://github.com/posva/unplugin-vue-router
    VueRouter({
      extensions: ['.vue', '.md'],
      routesFolder: createRoutesFolders(options.roots),
      exclude: ['**/*.adv.md'],
      dts: resolve(options.tempRoot, 'typed-router.d.ts'),
    }),

    // https://github.com/loicduong/vite-plugin-vue-layouts-next
    Layouts({
      layoutsDirs: options.roots.map(root => join(root, 'layouts')),
    }),

    createComponentsPlugin(options, pluginOptions),

    // https://github.com/unplugin/unplugin-vue-markdown/
    Markdown({
      wrapperClasses: 'markdown-body',
      headEnabled: true,
      markdownItSetup(md) {
        // @ts-expect-error - LinkAttributes type mismatch with markdown-exit
        md.use(LinkAttributes, {
          pattern: httpsPattern,
          attrs: {
            target: '_blank',
            rel: 'noopener',
          },
        })
      },
      // avoid conflict with adv
      exclude: ['**/*.adv.md'],
    }),

    // https://github.com/intlify/bundle-tools/tree/main/packages/unplugin-vue-i18n
    pluginOptions.i18n !== false && VueI18n({
      runtimeOnly: true,
      compositionOnly: true,
      include: options.roots.map(root => `${root}/locales/**`),
    }),

    createDevToolsPlugins(options, serverOptions),

    // todo download remote assets
  ]

  if (options.build.singlefile) {
    const { viteSingleFile } = await import('vite-plugin-singlefile')
    plugins.push(viteSingleFile())
  }
  return Promise.all(plugins)
}
