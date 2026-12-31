import { createBrowserGalleryController } from '../../packages/client/runtime/gallery'
import { backgrounds, base } from './art'
import { names, stops } from './journey'

const notes = [
  '检票钳咔哒一响，星星就落在了票根上。',
  '图书室里，靠窗的座位还空着。',
  '给笼里那个夏天的回信，是两声轻轻的敲击。',
  '你把一张六岁时的照片夹进车票。',
  '水面合拢，渡口在地图上多了一个点。',
  '频道 7 收到了一段来自很远很远的报站声。',
]

export const prints = [
  ...stops.slice(0, -1).map((id, i) => ({ id, title: names[i], image: backgrounds[i], note: notes[i] })),
  { id: 'tomorrow', title: '明日再会', note: '第一班车的驾驶台上，停着一只纸船。', image: backgrounds[0] },
  { id: 'home', title: '欢迎回来', note: '两张下一班车的车票，落款是小云和你。', image: backgrounds[0] },
]

export function createAlbum() {
  const gallery = createBrowserGalleryController({
    id: 'star-letter',
    items: prints.map(({ id, title, image }) => ({ id, title, src: base + image })),
  })
  function record(index: number, stationComplete: boolean, home: boolean) {
    // Importing a ticket also restores the stamps for its completed stops.
    for (let i = 0; i < Math.min(6, index + Number(stationComplete)); i++)
      gallery.unlock(stops[i])
    if (index === 6 && stationComplete)
      gallery.unlock(home ? 'home' : 'tomorrow')
  }
  return { record, unlocked: gallery.unlocked }
}
