import type { JsonObject, RuntimeProgram, RuntimeState } from '@advjs/runtime'
import { loadStory } from '../shared-stories'
import { observatory } from '../shared-stories/observatory'

export const stops = ['tram', 'romance', 'book', 'life', 'fantasy', 'scifi', 'letter'] as const
export type Stop = typeof stops[number]
export const names = ['末班电车', '放课后', '小仓鼠的夏天', '人生模拟器', '地图之外', '星海观测站', '回到云乐坊']
export const plugins = [observatory]

export async function chapter(stop: Stop): Promise<{ program: RuntimeProgram, variables: JsonObject }> {
  if (stop !== 'letter')
    return loadStory(stop)
  return { program: (await import('./letter.json')).default as unknown as RuntimeProgram, variables: {} }
}

export const flags = ['bookshop', 'promised', 'echo', 'map', 'rope', 'aligned'] as const
export function remember(index: number, state: Readonly<RuntimeState>) {
  const { variables: v, visited } = state
  return [
    visited.includes('tram#bookshop'),
    Number(v.affection) >= 2,
    state.stage.cg === 'night',
    Array.isArray(v.traits) && v.traits.includes('喜欢看地图'),
    visited.includes('far-bank#around'),
    v.aligned === true,
  ][index]
}

export function letterVariables(memories: boolean[]) {
  return Object.fromEntries(flags.map((key, i) => [key, memories[i] === true]))
}

export const transitions = [
  ['星图背面，写着一所学校的借书地址。', '借书卡上的名字，把你带回放学后的图书室。'],
  ['那只铅笔画的小仓鼠，悄悄从书页里爬了出来。', '你答应明天还来。林夏把一本绘本塞进你怀里。'],
  ['车票上的树荫慢慢铺开，盖住六岁那年的院子。', '敲击声穿过时间。六岁的你推开院门，循声望去。'],
  ['你循着相册里褪色的河岸，走到一处渡口。', '十二岁读过的地图还有半页，藏在河对岸。'],
  ['水里的星星亮了起来，一座观测站浮出水面。', '你把绳索系在门外，推开了 OBS-01 的门。'],
  ['车票背面浮现一行字。请把这封信交给乘务员。', '频道 7 传来报站声。下一站，云乐坊。'],
]
