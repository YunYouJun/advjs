import type { SkinId } from '../components/home/data/skin-ids'

// Only expose client-side demo files. Vite loads the text on demand, separately from the component.
const skins = import.meta.glob<string>('../components/home/skins/*/*.{vue,ts}', { query: '?raw', import: 'default' })
const tram = import.meta.glob<string>([
  '../components/home/HomeCity.vue',
  '../components/home/HomeRain.vue',
  '../components/home/data/last-tram.ts',
], { query: '?raw', import: 'default' })
const instruments = import.meta.glob<string>('../../../../demo/shared-stories/observatory.ts', { query: '?raw', import: 'default' })
const shared = import.meta.glob<string>([
  '../components/home/HomeTicket.vue',
  '../components/home/HomeSouvenir.vue',
  '../components/home/HomeChoiceHint.vue',
  '../components/home/HomeTypewriter.vue',
  '../composables/{player,hero,typewriter}.ts',
], { query: '?raw', import: 'default' })

export function demoSources(skin: SkinId) {
  const files = Object.entries(skins)
    .filter(([path]) => path.startsWith(`../components/home/skins/${skin}/`))
    .sort(([a], [b]) => Number(b.endsWith('Stage.vue')) - Number(a.endsWith('Stage.vue')))
  if (skin === 'tram')
    files.push(...Object.entries(tram))
  if (skin === 'scifi')
    files.push(...Object.entries(instruments))
  files.push(...Object.entries(shared))
  return new Map(files.map(([path, load]) => [path.includes('/demo/shared-stories/') ? path.slice(path.indexOf('demo/shared-stories/')) : `theme/${path.slice(3)}`, load]))
}
