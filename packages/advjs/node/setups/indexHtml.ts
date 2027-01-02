import type { ResolvedAdvOptions } from '@advjs/types'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { uniq } from '@antfu/utils'
import { toAtFS } from '../resolver'

const headPattern = /<head>([\s\S]*?)<\/head>/i
const bodyPattern = /<body>([\s\S]*?)<\/body>/i

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

function resolveShareImageUrl(rawImage: string, shareUrl: string): string {
  if (!rawImage || rawImage.startsWith('data:'))
    return ''
  if (/^https?:\/\//i.test(rawImage))
    return rawImage
  if (shareUrl && /^https?:\/\//i.test(shareUrl)) {
    try {
      return new URL(rawImage, shareUrl).href
    }
    catch {
      return rawImage
    }
  }
  return rawImage
}

export default function setupIndexHtml({ mode, data, themeRoot, userRoot, clientRoot, base }: ResolvedAdvOptions): string {
  let main = readFileSync(join(clientRoot, 'index.html'), 'utf-8')
  let head = ''
  let body = ''

  const gameConfig = data.gameConfig
  const share = gameConfig?.share
  const title = share?.title || gameConfig?.title || ''
  const description = share?.description || gameConfig?.description || ''
  const shareUrl = share?.url || ''
  const siteName = share?.siteName || ''
  const locale = share?.locale || ''
  const resolvedImage = resolveShareImageUrl(share?.image || '', shareUrl)

  head += `<link rel="icon" href="${escapeHtmlAttr(gameConfig?.favicon || '/favicon.svg')}">`

  const metaTags: string[] = []
  if (description)
    metaTags.push(`<meta name="description" content="${escapeHtmlAttr(description)}">`)
  if (title)
    metaTags.push(`<meta itemprop="name" content="${escapeHtmlAttr(title)}">`)
  if (description)
    metaTags.push(`<meta itemprop="description" content="${escapeHtmlAttr(description)}">`)
  if (resolvedImage)
    metaTags.push(`<meta itemprop="image" content="${escapeHtmlAttr(resolvedImage)}">`)

  metaTags.push('<meta property="og:type" content="website">')
  if (title)
    metaTags.push(`<meta property="og:title" content="${escapeHtmlAttr(title)}">`)
  if (description)
    metaTags.push(`<meta property="og:description" content="${escapeHtmlAttr(description)}">`)
  if (shareUrl)
    metaTags.push(`<meta property="og:url" content="${escapeHtmlAttr(shareUrl)}">`)
  if (siteName)
    metaTags.push(`<meta property="og:site_name" content="${escapeHtmlAttr(siteName)}">`)
  if (resolvedImage)
    metaTags.push(`<meta property="og:image" content="${escapeHtmlAttr(resolvedImage)}">`)

  metaTags.push(`<meta name="twitter:card" content="${resolvedImage ? 'summary_large_image' : 'summary'}">`)
  if (title)
    metaTags.push(`<meta name="twitter:title" content="${escapeHtmlAttr(title)}">`)
  if (description)
    metaTags.push(`<meta name="twitter:description" content="${escapeHtmlAttr(description)}">`)
  if (resolvedImage)
    metaTags.push(`<meta name="twitter:image" content="${escapeHtmlAttr(resolvedImage)}">`)

  head += `\n${metaTags.join('\n')}`

  const roots = uniq([
    themeRoot,
    userRoot,
  ])

  for (const root of roots) {
    const path = join(root, 'index.html')
    if (!existsSync(path))
      continue

    const index = readFileSync(path, 'utf-8')

    head += `\n${(index.match(headPattern)?.[1] || '').trim()}`
    body += `\n${(index.match(bodyPattern)?.[1] || '').trim()}`
  }

  const baseInDev = mode === 'dev' && base ? base.slice(0, -1) : ''
  if (locale)
    main = main.replace('<html lang="en">', `<html lang="${escapeHtmlAttr(locale)}">`)
  if (title)
    main = main.replace('<title>ADV.JS</title>', `<title>${escapeHtmlAttr(title)}</title>`)
  main = main
    .replace('__ENTRY__', baseInDev + toAtFS(join(clientRoot, 'main.ts')))
    .replace('<!-- head -->', head)
    .replace('<!-- body -->', body)

  return main
}
