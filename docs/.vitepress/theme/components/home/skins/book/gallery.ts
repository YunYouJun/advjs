import type { RuntimeGalleryController } from '@advjs/client/runtime/gallery'
import { createBrowserGalleryController } from '@advjs/client/runtime/gallery'

export const sheet = 'https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/book/summer.aa68404d8934.webp'
export const plates = [
  { id: 'seed', title: '一颗瓜子', en: 'A seed', src: sheet },
  { id: 'night', title: '遥远的回音', en: 'A distant echo', src: sheet },
]

// Only accessed from mounted stages or the user-opened gallery, never during SSR.
let controller: RuntimeGalleryController | undefined
export function summerGallery() {
  controller ??= createBrowserGalleryController({ id: 'home-summer', items: plates })
  return controller
}
