import { createChapterCache } from '@advjs/assets'

const bay = 'tram/midnight-bay.751a3236bef3.webp'
export const backgrounds = [
  bay,
  'romance/library.c0b80356f635.webp',
  'book/summer.aa68404d8934.webp',
  'life/courtyard.845403013fd7.webp',
  'fantasy/river.b8c0f4388d34.webp',
  'scifi/orbit.62a3da205bb9.webp',
  bay,
]
export const conductor = 'tram/xiaoyun-conductor.c261863bc688.webp'
export const reader = 'romance/lin-xia.571d52855bec.webp'
export const base = 'https://yunlefun-assets-prod-1325586649.cos.ap-shanghai.myqcloud.com/games/advjs-home/v1/'

export function createArtCache(timeoutMs = 8000) {
  return createChapterCache<string>({
    budget: 48 * 1024 ** 2,
    concurrency: 2,
    timeoutMs,
    estimate: key => key === reader || key === conductor ? 4 * 1024 ** 2 : 10 * 1024 ** 2,
    async load(key, signal) {
      const response = await fetch(base + key, { signal })
      if (!response.ok)
        throw new Error(`Illustration HTTP ${response.status}`)
      const blob = await response.blob()
      signal.throwIfAborted()
      const url = URL.createObjectURL(blob)
      const image = new Image()
      let released = false
      function release() {
        if (released)
          return
        released = true
        // Removing src can leave a detached fallback tree in Blink's viewport listeners.
        image.src = ''
        URL.revokeObjectURL(url)
      }
      signal.addEventListener('abort', release, { once: true })
      try {
        image.src = url
        await image.decode()
        signal.throwIfAborted()
        if (!image.naturalWidth || !image.naturalHeight)
          throw new Error('Empty illustration')
        return { value: url, bytes: image.naturalWidth * image.naturalHeight * 4 + blob.size, release }
      }
      catch (cause) {
        release()
        throw cause
      }
      finally {
        signal.removeEventListener('abort', release)
      }
    },
  })
}
