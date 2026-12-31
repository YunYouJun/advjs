import { describe, expect, it } from 'vitest'
import { SKINS } from '../../../docs/.vitepress/theme/components/home/data/skin-ids'
import { demoSources } from '../../../docs/.vitepress/theme/data/demo-sources'

describe('demo source explorer', () => {
  it.each(SKINS)('loads the %s stage as text alongside shared player logic', async (skin) => {
    const files = demoSources(skin)
    const [stage] = files.keys()
    expect(stage).toContain(`/skins/${skin}/`)
    expect(stage).toMatch(/Stage\.vue$/)
    expect(await files.get(stage!)!()).toContain('<script setup lang="ts">')
    expect(await files.get('theme/composables/player.ts')!()).toContain('function useStoryPlayer')
    expect([...files.keys()].filter(path => path.endsWith('Stage.vue'))).toEqual([stage])
    expect(files.has('theme/components/home/data/last-tram.ts')).toBe(skin === 'tram')
    const plugin = files.get('demo/shared-stories/observatory.ts')
    expect(Boolean(plugin)).toBe(skin === 'scifi')
    if (plugin)
      expect(await plugin()).toContain('defineAdvPlugin')
  })
})
