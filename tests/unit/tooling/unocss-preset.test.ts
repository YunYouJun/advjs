// @vitest-environment node

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { createGenerator } from 'unocss'
import { describe, expect, it, vi } from 'vitest'
import { editorIcon } from '../../../editor/core/app/extensions/icons'
import editorUnocssConfig from '../../../editor/core/uno.config'
import setupUnocss from '../../../packages/advjs/node/setups/unocss'
import { presetAdv } from '../../../packages/unocss/src'

const root = resolve(import.meta.dirname, '../../..')

function read(path: string) {
  return readFileSync(resolve(root, path), 'utf8')
}

describe('@advjs/unocss preset', () => {
  it('generates dynamic editor command, panel and fallback icons without template class literals', async () => {
    const uno = await createGenerator(editorUnocssConfig)
    const { css } = await uno.generate('<button class="agui-button"><span :class="icon"></span>Copy for AI</button>')

    for (const id of ['ri:clipboard-line', 'ri:earth-line', 'unknown:icon']) {
      const icon = editorIcon(id)
      expect(css.includes(`.${icon}`), id).toBe(true)
      expect(uno.config.safelist).toContain(icon)
    }
    expect(css).toContain('data:image/svg+xml')
  })

  it('renders player and title icons when building outside the toolchain repository', async () => {
    const clientRoot = resolve(root, 'packages/client')
    const config = await setupUnocss({ clientRoot, roots: [resolve(root, 'themes/theme-default')] })
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue('/tmp/advjs-external-game')
    try {
      const uno = await createGenerator(config)
      const { css } = await uno.generate('<span i-ri-user-line></span><span i-ri-settings-3-line></span><span i-ri-close-line></span>')

      for (const icon of ['i-ri-user-line', 'i-ri-settings-3-line', 'i-ri-close-line', 'i-ri-play-large-line'])
        expect(css, icon).toContain(icon)
      expect(css).toContain('data:image/svg+xml')
    }
    finally {
      cwd.mockRestore()
    }
  })

  it('exposes only namespaced shared shortcuts', () => {
    const shortcuts = presetAdv().shortcuts as Array<[string, string]>
    const names = shortcuts.map(([name]) => name)

    expect(names).toContain('adv-btn')
    expect(names).not.toContain('btn')
    expect(names).not.toContain('icon-btn')
  })

  it('uses pnpm without unused runtime dependencies', () => {
    const packageJson = JSON.parse(read('packages/unocss/package.json'))

    expect(packageJson.scripts.prepublishOnly).toBe('pnpm run build')
    expect(packageJson.dependencies).toBeUndefined()
    expect(read('packages/unocss/tsdown.config.ts')).not.toContain('defu')
  })

  it('keeps every ADV.JS UnoCSS application on Wind4 without duplicate resets', () => {
    const configs = [
      'apps/studio/uno.config.ts',
      'docs/uno.config.ts',
      'editor/core/uno.config.ts',
      'editor/vrm/unocss.config.ts',
      'packages/client/uno.config.ts',
      'packages/parser/playground/unocss.config.ts',
      'playground/uno.config.ts',
    ]
    const entrypoints = [
      'editor/core/nuxt.config.ts',
      'editor/vrm/src/main.ts',
      'packages/client/setup/main.ts',
      'packages/parser/playground/src/main.ts',
      'playground/src/main.ts',
    ]

    for (const config of configs) {
      expect(read(config), config).toContain('presetWind4')
      expect(read(config), config).not.toContain('presetWind3')
    }
    for (const entrypoint of entrypoints)
      expect(read(entrypoint), entrypoint).not.toContain('@unocss/reset')
  })

  it('ignores data-adv-* attributes in attributify extraction to prevent invalid CSS', async () => {
    const sample = [
      '<div data-adv-ui="game" :data-adv-color-scheme="colorScheme" :data-adv-authoring="authoring" :data-adv-key-controls="keyControls"></div>',
      '<div class="adv-game-content"></div>',
      '_createElementVNode("div", { "data-adv-color-scheme": _unref(colorScheme), "data-adv-ui": "game", style: _normalizeStyle([_unref(themeStyle)]) }, [_createElementVNode("div")])',
    ].join('\n')

    const clientConfig = await setupUnocss({
      clientRoot: resolve(root, 'packages/client'),
      roots: [resolve(root, 'themes/theme-default')],
    })
    const clientUno = await createGenerator(clientConfig)
    const clientResult = await clientUno.generate(sample)

    expect(clientResult.css).not.toContain('data-adv-color-scheme')
    expect(clientResult.css).not.toContain('data-adv-ui')
    expect(clientResult.css).not.toContain('color-scheme:_')

    const editorUno = await createGenerator(editorUnocssConfig)
    const editorResult = await editorUno.generate(sample)

    expect(editorResult.css).not.toContain('data-adv-color-scheme')
    expect(editorResult.css).not.toContain('data-adv-ui')
    expect(editorResult.css).not.toContain('color-scheme:_')
  })
})
