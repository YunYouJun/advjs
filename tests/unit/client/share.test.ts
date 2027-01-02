// @vitest-environment jsdom
import {
  copyShareText,
  formatShareText,
  isEmbeddedSocialWebView,
  readSharedPlayerName,
  resolveShareUrl,
  saveSharedPlayerName,
} from '@advjs/client/utils/share'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('share utilities', () => {
  afterEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
    vi.restoreAllMocks()
  })

  it('detects embedded social webviews', () => {
    expect(isEmbeddedSocialWebView('Mozilla/5.0 QQ/9.0.15')).toBe(true)
    expect(isEmbeddedSocialWebView('Mozilla/5.0 MicroMessenger/8.0.50')).toBe(true)
    expect(isEmbeddedSocialWebView('Mozilla/5.0 Weibo__14.0')).toBe(true)
    expect(isEmbeddedSocialWebView('Mozilla/5.0 DingTalk/7.5')).toBe(true)
    expect(isEmbeddedSocialWebView('Mozilla/5.0 AlipayClient/10.5')).toBe(true)
    expect(isEmbeddedSocialWebView('Mozilla/5.0 Safari/605.1.15')).toBe(false)
  })

  it('resolves canonical share URL without hash fragments', () => {
    window.history.replaceState({}, '', '/exam/#/end')
    expect(resolveShareUrl()).toBe(`${window.location.origin}/exam/`)
    expect(resolveShareUrl('https://play.advjs.org/exam/')).toBe('https://play.advjs.org/exam/')
    expect(resolveShareUrl('https://play.advjs.org/exam/', { playerName: '  小云同学  ', paramName: 'p' }))
      .toBe('https://play.advjs.org/exam/?p=%E5%B0%8F%E4%BA%91%E5%90%8C%E5%AD%A6')
  })

  it('reads player name from search, hash query, and localStorage with length cap', () => {
    const key = 'test:share:name'
    saveSharedPlayerName('一二三四五六七八九十一二三四五六七八九十多余字符', key)
    expect(readSharedPlayerName('name', key)).toBe('一二三四五六七八九十一二三四五六七八九十')

    window.history.replaceState({}, '', '/exam/#/end?name=HashUser')
    expect(readSharedPlayerName('name', key)).toBe('HashUser')

    window.history.replaceState({}, '', '/exam/?name=SearchUser#/end?name=HashUser')
    expect(readSharedPlayerName('name', key)).toBe('SearchUser')
  })

  it('formats compact QQ/WeChat share copy text', () => {
    const text = formatShareText({
      title: '如果全世界都是做题王',
      subtitle: '2027 全国生活能力摸底考',
      playerName: '卷王小王',
      scoreText: '138/150 分',
      endingTitle: '痛失“解：”字',
      highlight: '阅卷老师边笑边打叉',
      url: 'https://play.advjs.org/exam/',
      hashtags: ['如果全世界都是做题王', '#ADVJS'],
    })

    expect(text).toContain('【2027 全国生活能力摸底考】')
    expect(text).toContain('卷王小王在《如果全世界都是做题王》，考了 138/150 分，达成结局《痛失“解：”字》（阅卷老师边笑边打叉）')
    expect(text).toContain('来试试你能拿什么结局：https://play.advjs.org/exam/')
    expect(text).toContain('#如果全世界都是做题王 #ADVJS')
  })

  it('copies share text via Clipboard API and falls back to execCommand', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    expect(await copyShareText('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')

    writeText.mockRejectedValueOnce(new Error('blocked'))
    const execCommand = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    })

    expect(await copyShareText('fallback')).toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
  })
})
