import type { BrowserContext } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const daylight = fileURLToPath(new URL('../../examples/2d-rpg/src/assets/dawn.webp', import.meta.url))
const afternoon = fileURLToPath(new URL('../../examples/2d-rpg/src/assets/afternoon.webp', import.meta.url))
const portrait = fileURLToPath(new URL('../../demo/starter/public/img/characters/xiaoyun.webp', import.meta.url))

/** Use local WebPs for the six stories. The stress set exceeds the 48 MiB game cache. */
export async function offlineArt(context: BrowserContext, origin: string, stress = false) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(origin).origin)
      return route.continue()
    if (url.pathname.endsWith('.webp')) {
      const actor = url.pathname.includes('xiaoyun-conductor') || url.pathname.includes('lin-xia')
      return route.fulfill({
        path: actor ? stress ? afternoon : portrait : daylight,
        contentType: 'image/webp',
        headers: { 'access-control-allow-origin': '*' },
      })
    }
    return route.abort()
  })
}
