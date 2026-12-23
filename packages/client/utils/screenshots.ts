import type { Options } from 'modern-screenshot'
import dayjs from 'dayjs'

/**
 * 将 DataUrl 下载为图片
 * @param dataUrl
 */
export function downloadDataUrlAsImage(dataUrl: string, filename: string) {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  link.click()
}

/**
 * 截图
 */
export async function screenshot(el: HTMLElement, options: Partial<Options> = {}) {
  const { domToPng } = await import('modern-screenshot')
  // The default transparent replacement can turn an unreadable scene into a black PNG.
  let missingImage = false
  const png = await domToPng(el, {
    ...options,
    fetch: {
      placeholderImage: () => {
        missingImage = true
        return 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
      },
      ...options.fetch,
    },
  })
  if (missingImage)
    throw new Error('Unable to capture all scene images')
  return png
}

/**
 * 获取游戏视图窗口 DOM
 */
export function getGameViewDom() {
  const advContent = document.querySelector('.adv-game') as HTMLElement
  return advContent
}

/**
 * 游戏截图并下载
 */
export async function screenshotGame(options: Partial<Options> = {}) {
  const advContent = getGameViewDom()
  if (advContent) {
    const dataUrl = await screenshot(advContent, options)
    downloadDataUrlAsImage(dataUrl, `advjs-${dayjs().format('YYYY-MM-DD-HH-mm-ss')}`)
  }
}

/**
 * 获取游戏缩略图
 * @param options
 */
export async function screenshotGameThumb(options: Partial<Options> = {}) {
  const advContent = getGameViewDom()
  const dataUrl = await screenshot(advContent, {
    backgroundColor: '#000',
    scale: 0.2,
    timeout: 10_000,
    ...options,
  })
  return dataUrl
}
