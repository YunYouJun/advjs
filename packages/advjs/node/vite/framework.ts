import type { ResolvedAdvOptions } from '@advjs/types'
import type { Plugin, PluginOption } from 'vite'
import type { AdvPluginOptions } from '../options'
import path from 'node:path'
import process from 'node:process'
import { uniq } from '@antfu/utils'
import VueI18n from '@intlify/unplugin-vue-i18n/vite'
import Layouts from 'vite-plugin-vue-layouts-next'
import { createComponentsPlugin } from './components'
import { createConfigPlugin } from './extendConfig'
import { createAdvVirtualLoader } from './loaders'

export function vitePluginAdv(): Plugin {
  return {
    name: 'vite-plugin-adv',
    config() {
      return {
        resolve: {

        },
      }
    },
  }
}

export function advFramework(options: ResolvedAdvOptions, pluginOptions: AdvPluginOptions): PluginOption[] {
  const clientRoot = options.clientRoot || ''
  const themeRoot = options.themeRoot || ''
  const baseRoots = options.roots?.length ? options.roots : [process.cwd()]
  const roots = uniq([clientRoot, themeRoot, ...baseRoots].filter(Boolean))

  const componentDirs = uniq([
    clientRoot ? path.resolve(clientRoot, 'components') : '',
    themeRoot ? path.resolve(themeRoot, 'components') : '',
    path.resolve(process.cwd(), 'src/components'),
    ...(pluginOptions.components?.dirs || []),
  ].filter(Boolean))

  const advVirtualLoader = createAdvVirtualLoader({
    ...options,
    roots,
  }, {})

  return [
    createConfigPlugin(options),
    vitePluginAdv(),
    advVirtualLoader,

    // https://github.com/loicduong/vite-plugin-vue-layouts-next
    Layouts({
      layoutsDirs: roots.map(root => path.join(root, 'layouts')),
    }),

    createComponentsPlugin(options, {
      ...pluginOptions,
      components: {
        ...pluginOptions.components,
        dirs: componentDirs,
      },
    }),

    // https://github.com/intlify/bundle-tools/tree/main/packages/unplugin-vue-i18n
    pluginOptions.i18n !== false && VueI18n({
      runtimeOnly: true,
      compositionOnly: true,
      fullInstall: true,
      include: roots.map(root => path.resolve(root, 'locales/**')),
    }),
  ]
}

export default advFramework
