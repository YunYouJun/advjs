import type { ResolvedAdvOptions } from '@advjs/types'
import { resolve } from 'node:path'
import { parseAuthoringGameSettings } from '@advjs/core'
import { describe, expect, it } from 'vitest'
import setupIndexHtml from '../../../packages/advjs/node/setups/indexHtml'

const clientRoot = resolve('packages/client')
const emptyRoot = resolve('demo/exam-world')

function createOptions(gameConfig: Record<string, unknown>): ResolvedAdvOptions {
  return {
    mode: 'build',
    base: '/exam/',
    clientRoot,
    themeRoot: emptyRoot,
    userRoot: emptyRoot,
    data: {
      gameConfig,
    },
  } as unknown as ResolvedAdvOptions
}

describe('share config and indexHtml social meta injection', () => {
  it('injects static title, lang, Open Graph, QQ itemprop, and Twitter tags with escaped attributes', () => {
    const html = setupIndexHtml(createOptions({
      title: '测试游戏',
      description: '默认简介',
      favicon: '/favicon.svg',
      share: {
        url: 'https://play.advjs.org/exam/',
        title: '做题王 "甲卷" & <绝密>',
        description: '漏写「解：」扣 12 分',
        image: './project-assets/abc123.png',
        siteName: 'ADV.JS Play',
        locale: 'zh-CN',
      },
    }))

    expect(html).toContain('<html lang="zh-CN">')
    expect(html).toContain('<title>做题王 &quot;甲卷&quot; &amp; &lt;绝密&gt;</title>')
    expect(html).toContain('<meta name="description" content="漏写「解：」扣 12 分">')
    expect(html).toContain('<meta itemprop="name" content="做题王 &quot;甲卷&quot; &amp; &lt;绝密&gt;">')
    expect(html).toContain('<meta itemprop="image" content="https://play.advjs.org/exam/project-assets/abc123.png">')
    expect(html).toContain('<meta property="og:url" content="https://play.advjs.org/exam/">')
    expect(html).toContain('<meta property="og:site_name" content="ADV.JS Play">')
    expect(html).toContain('<meta property="og:image" content="https://play.advjs.org/exam/project-assets/abc123.png">')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">')
    expect(html).toContain('<meta name="twitter:image" content="https://play.advjs.org/exam/project-assets/abc123.png">')
  })

  it('validates share config in parseAuthoringGameSettings', () => {
    const parsed = parseAuthoringGameSettings(JSON.stringify({
      title: 'Test',
      share: {
        url: 'https://play.advjs.org/exam/',
        title: 'Test Share',
        hashtags: ['ADVJS'],
      },
    }))
    expect(parsed.share).toEqual({
      url: 'https://play.advjs.org/exam/',
      title: 'Test Share',
      hashtags: ['ADVJS'],
    })

    expect(() => parseAuthoringGameSettings(JSON.stringify({
      share: { hashtags: [123] },
    }))).toThrow('ADV_STUDIO_INVALID_GAME_SETTINGS')
    expect(() => parseAuthoringGameSettings(JSON.stringify({
      share: { url: 42 },
    }))).toThrow('ADV_STUDIO_INVALID_GAME_SETTINGS')
  })
})
