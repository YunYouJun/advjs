import type { Alias } from 'vite'
import path, { resolve } from 'node:path'

/**
 * monorepo packages folder
 */
export const packagesDir = path.resolve(import.meta.dirname, '../packages')
export const themesDir = path.resolve(import.meta.dirname, '../themes')
export const pluginsDir = path.resolve(import.meta.dirname, '../plugins')

export const defaultThemeFolder = path.resolve(themesDir, 'theme-default')

/**
 * @advjs/client
 */
export const advClientDir = resolve(packagesDir, 'client')

export const commonAlias: Alias[] = [
  { find: 'advjs', replacement: resolve(packagesDir, 'advjs/client/index.ts') },
  { find: '@advjs/template/', replacement: `${resolve(packagesDir, 'advjs/template')}/` },
  { find: '@advjs/examples/', replacement: `${resolve(packagesDir, 'examples')}/` },
  { find: '@advjs/gui/components/', replacement: `${resolve(packagesDir, 'gui/client/components')}/` },
  { find: '@advjs/gui/', replacement: `${resolve(packagesDir, 'gui')}/` },
  { find: '@advjs/gui', replacement: `${resolve(packagesDir, 'gui/client/')}` },
  { find: '@advjs/parser/fs', replacement: `${resolve(packagesDir, 'parser/src')}/fs.ts` },
  { find: '@advjs/plugin-babylon', replacement: `${resolve(pluginsDir, 'plugin-babylon/src')}/` },

  { find: '@advjs/editor-sdk', replacement: resolve(packagesDir, 'editor-sdk/src/index.ts') },
  { find: '@advjs/core/authoring', replacement: `${resolve(packagesDir, 'core/src/authoring.ts')}` },
  { find: '@advjs/core/runtime', replacement: `${resolve(packagesDir, 'core/src/runtime/headless.ts')}` },
  { find: '@advjs/core/compiler', replacement: `${resolve(packagesDir, 'core/src/compiler/index.ts')}` },
  { find: '@advjs/core/project', replacement: `${resolve(packagesDir, 'core/src/project/index.ts')}` },
  { find: '@advjs/core/vite', replacement: `${resolve(packagesDir, 'core/src/compiler/vite.ts')}` },
  { find: '@advjs/core', replacement: `${resolve(packagesDir, 'core/src')}/index.ts` },
  { find: '@advjs/parser', replacement: `${resolve(packagesDir, 'parser/src', 'index.ts')}` },
  { find: '@advjs/runtime/internal', replacement: `${resolve(packagesDir, 'runtime/src/internal.ts')}` },
  { find: '@advjs/runtime', replacement: `${resolve(packagesDir, 'runtime/src/index.ts')}` },
  { find: '@advjs/types', replacement: `${resolve(packagesDir, 'types/src', 'index.ts')}` },

  // themes
  { find: '@advjs/theme-default/', replacement: `${resolve(themesDir, 'theme-default')}/` },
  { find: '@advjs/theme-pominis/', replacement: `${resolve(themesDir, 'theme-pominis')}/` },

  // plugins
  { find: '@advjs/plugin-pominis/', replacement: `${resolve(pluginsDir, 'plugin-pominis/src')}/` },
]

export const commonAliasMap = Object.fromEntries(
  commonAlias.map(({ find, replacement }) => [find, replacement]),
)

/**
 * 组件目录
 *
 * for unplugin-vue-components
 */
export const componentsDirs = [
  resolve(packagesDir, 'client/components'),
  resolve(themesDir, 'theme-default/components'),
  resolve(themesDir, 'theme-pominis/components'),
]
