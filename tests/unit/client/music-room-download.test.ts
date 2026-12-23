// @vitest-environment jsdom

import type { AdvGameAudioAsset, AdvGameConfig } from '@advjs/types'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  buildAudioDownloadFilename,
  downloadAudioAsset,
  resolveDownloadAudioSource,
} from '../../../packages/client/audio/download'
import AdvExtras from '../../../packages/client/components/extras/AdvExtras.vue'
import { injectionAdvContext } from '../../../packages/client/constants'

const wrappers: ReturnType<typeof mount>[] = []

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function createMockExtrasAdv(options: {
  musicRoom?: AdvGameConfig['musicRoom']
  heard?: string[]
  assets?: Record<string, AdvGameAudioAsset>
}) {
  return {
    $audio: {
      playMusic: vi.fn(async () => {}),
    },
    gameConfig: ref<Pick<AdvGameConfig, 'title' | 'audio' | 'musicRoom' | 'endings' | 'achievements' | 'replays' | 'gallery'>>({
      title: 'Music Room Test',
      musicRoom: options.musicRoom ?? {},
      audio: {
        assets: options.assets ?? {
          'bgm/summer': { kind: 'bgm', src: 'https://cdn.example.com/audio/summer.ogg', title: '盛夏日常', mime: 'audio/ogg' },
          'bgm/night': { kind: 'bgm', src: 'https://cdn.example.com/audio/night.mp3', title: '夜风', mime: 'audio/mpeg' },
        },
      },
    }),
    extras: {
      visited: ref<string[]>([]),
      heard: ref<string[]>(options.heard ?? []),
      endings: ref<string[]>([]),
      achievements: ref<string[]>([]),
    },
    loadProgram: vi.fn(async () => undefined),
  }
}

async function mountExtras(adv: ReturnType<typeof createMockExtrasAdv>) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/gallery', component: { template: '<div />' } },
      { path: '/flow-chart', component: { template: '<div />' } },
      { path: '/replay', component: { template: '<div />' } },
    ],
  })
  const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': {}, 'en': {} } })
  const wrapper = mount(AdvExtras, {
    attachTo: document.body,
    global: {
      plugins: [router, i18n],
      provide: {
        [injectionAdvContext as symbol]: adv,
      },
    },
  })
  wrappers.push(wrapper)
  await router.isReady()
  await nextTick()
  return wrapper
}

describe('audio download helpers', () => {
  it('resolves the best downloadable source with variant fallbacks', () => {
    expect(resolveDownloadAudioSource({
      kind: 'bgm',
      src: 'https://cdn.example.com/master.flac',
      mime: 'audio/flac',
      variants: {
        aac: { src: 'https://cdn.example.com/track.m4a', mime: 'audio/mp4' },
        opus: { src: 'https://cdn.example.com/track.webm', mime: 'audio/webm' },
      },
    })).toEqual({ src: 'https://cdn.example.com/master.flac', mime: 'audio/flac' })

    expect(resolveDownloadAudioSource({
      kind: 'bgm',
      src: '   ',
      variants: {
        aac: { src: 'https://cdn.example.com/track.m4a' },
        opus: { src: 'https://cdn.example.com/track.webm' },
      },
    })).toEqual({ src: 'https://cdn.example.com/track.m4a', mime: 'audio/mp4' })

    expect(resolveDownloadAudioSource({
      kind: 'bgm',
      src: '',
      variants: {
        opus: { src: 'https://cdn.example.com/track.webm' },
      },
    })).toEqual({ src: 'https://cdn.example.com/track.webm', mime: 'audio/webm' })

    expect(resolveDownloadAudioSource({ kind: 'bgm', src: '  ' })).toBeUndefined()
    expect(resolveDownloadAudioSource(undefined)).toBeUndefined()
  })

  it('builds safe download filenames from title, id, URL, and MIME', () => {
    expect(buildAudioDownloadFilename({
      id: 'bgm/summer',
      title: '盛夏日常',
      src: 'https://cdn.example.com/audio/summer.ogg?v=1#hash',
      blobMime: 'application/octet-stream',
    })).toBe('盛夏日常.ogg')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme: Dawn/Dusk?',
      src: 'https://cdn.example.com/audio/stream',
      blobMime: 'audio/mpeg; charset=binary',
    })).toBe('Theme- Dawn-Dusk.mp3')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme.ogg',
      src: 'https://cdn.example.com/audio/theme.ogg',
    })).toBe('Theme.ogg')

    expect(buildAudioDownloadFilename({
      id: 'bgm/fallback-id',
      title: '   ...///   ',
      src: 'blob:https://example.com/1234',
      mime: 'audio/mp4',
    })).toBe('bgm-fallback-id.m4a')

    expect(buildAudioDownloadFilename({
      id: ':::',
      title: '',
      src: 'https://cdn.example.com/audio/unknown',
    })).toBe('bgm')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme.html',
      src: 'https://cdn.example.com/media/42',
      blobMime: 'application/octet-stream',
    })).toBe('Theme.html.audio')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme',
      src: 'https://cdn.example.com/theme.mp4',
      blobMime: 'video/mp4',
    })).toBe('Theme.mp4')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme',
      src: 'https://cdn.example.com/media/mp4',
      blobMime: 'video/mp4',
    })).toBe('Theme.mp4')

    expect(buildAudioDownloadFilename({
      id: 'bgm/theme',
      title: 'Theme',
      src: 'https://cdn.example.com/media/webm',
      blobMime: 'video/webm',
    })).toBe('Theme.webm')
  })

  it('downloads via Blob anchor click for audio, octet-stream, and empty MIME responses', async () => {
    vi.useFakeTimers()
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const clicked: Array<{ href: string, download: string, rel: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download, rel: this.rel })
    })

    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'audio/ogg' } }))
    const result = await downloadAudioAsset({
      id: 'bgm/summer',
      title: '盛夏日常',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/summer.ogg', mime: 'audio/ogg' },
      fetch: fetchMock as unknown as typeof fetch,
      revokeDelayMs: 500,
    })

    expect(result).toEqual({ mode: 'blob', filename: '盛夏日常.ogg' })
    expect(fetchMock).toHaveBeenCalledWith('https://cdn.example.com/summer.ogg', { mode: 'cors' })
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
    expect(clicked).toEqual([{ href: 'blob:mock-audio', download: '盛夏日常.ogg', rel: 'noopener' }])
    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(500)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-audio')

    const octetResult = await downloadAudioAsset({
      id: 'bgm/bin',
      title: 'Bin Track',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/track.mp3' },
      fetch: vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })) as unknown as typeof fetch,
      revokeDelayMs: 0,
    })
    expect(octetResult).toEqual({ mode: 'blob', filename: 'Bin Track.mp3' })

    const emptyMimeResult = await downloadAudioAsset({
      id: 'bgm/nomime',
      title: 'No Mime',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/track.ogg' },
      fetch: vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })) as unknown as typeof fetch,
      revokeDelayMs: 0,
    })
    expect(emptyMimeResult).toEqual({ mode: 'blob', filename: 'No Mime.ogg' })
  })

  it('returns fallback target on http(s) fetch rejection and rethrows on blob rejection', async () => {
    const networkFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })

    const result = await downloadAudioAsset({
      id: 'bgm/summer',
      title: '盛夏日常',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/summer.ogg?v=1' },
      fetch: networkFetch as unknown as typeof fetch,
    })

    expect(result).toEqual({
      mode: 'fallback',
      url: 'https://cdn.example.com/summer.ogg?v=1',
      filename: '盛夏日常.ogg',
    })

    await expect(downloadAudioAsset({
      id: 'bgm/blob',
      title: 'Local',
      asset: { kind: 'bgm', src: 'blob:https://example.com/1234', mime: 'audio/ogg' },
      fetch: networkFetch as unknown as typeof fetch,
    })).rejects.toThrow('Failed to fetch')
  })

  it('rejects HTTP errors, empty bodies, non-audio responses, and disallowed protocols', async () => {
    await expect(downloadAudioAsset({
      id: 'bgm/missing',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/missing.ogg' },
      fetch: vi.fn(async () => new Response('missing', { status: 404 })) as unknown as typeof fetch,
    })).rejects.toThrow('HTTP 404')

    await expect(downloadAudioAsset({
      id: 'bgm/empty-204',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/empty.ogg' },
      fetch: vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch,
    })).rejects.toThrow('Empty audio download response')

    await expect(downloadAudioAsset({
      id: 'bgm/empty-body',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/zero.ogg' },
      fetch: vi.fn(async () => new Response(new Uint8Array(0), { status: 200, headers: { 'Content-Type': 'audio/ogg' } })) as unknown as typeof fetch,
    })).rejects.toThrow('Empty audio download response')

    await expect(downloadAudioAsset({
      id: 'bgm/json',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/error.ogg' },
      fetch: vi.fn(async () => new Response('{"error":"denied"}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
    })).rejects.toThrow('Unexpected content type for audio download: application/json')

    await expect(downloadAudioAsset({
      id: 'bgm/html',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/login.ogg' },
      fetch: vi.fn(async () => new Response('<html>login</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })) as unknown as typeof fetch,
    })).rejects.toThrow('Unexpected content type for audio download: text/html')

    await expect(downloadAudioAsset({
      id: 'bgm/text',
      asset: { kind: 'bgm', src: 'https://cdn.example.com/note.ogg' },
      fetch: vi.fn(async () => new Response('not audio', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })) as unknown as typeof fetch,
    })).rejects.toThrow('Unexpected content type for audio download: text/plain')

    await expect(downloadAudioAsset({
      id: 'bgm/bad',
      asset: { kind: 'bgm', src: 'javascript:alert(1)' },
    })).rejects.toThrow('Unsupported audio download URL protocol')
  })
})

describe('advExtras music room downloads', () => {
  it('hides play/download for unheard tracks and preserves focus with aria-disabled while downloading', async () => {
    let resolveFetch!: (value: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve
    }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:track')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const wrapper = await mountExtras(createMockExtrasAdv({ heard: ['bgm/summer'] }))
    const items = wrapper.findAll('.adv-extras__entry')
    expect(items).toHaveLength(2)

    expect(items[1].find('.adv-extras__actions').exists()).toBe(false)
    expect(items[1].findAll('button')).toHaveLength(0)

    const downloadButton = items[0].get('button[aria-label="下载 盛夏日常"]')
    expect(downloadButton.text()).toBe('下载')

    ;(downloadButton.element as HTMLButtonElement).focus()
    expect(document.activeElement).toBe(downloadButton.element)

    await downloadButton.trigger('click')
    await nextTick()
    expect(downloadButton.text()).toBe('下载中…')
    expect(downloadButton.attributes('disabled')).toBeUndefined()
    expect(downloadButton.attributes('aria-disabled')).toBe('true')
    expect(downloadButton.attributes('aria-busy')).toBe('true')
    expect(document.activeElement).toBe(downloadButton.element)

    // Duplicate click while in flight is ignored
    await downloadButton.trigger('click')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveFetch(new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'audio/ogg' } }))
    await vi.waitFor(() => {
      expect(downloadButton.text()).toBe('下载')
      expect(downloadButton.attributes('aria-disabled')).toBeUndefined()
      expect(downloadButton.attributes('aria-busy')).toBeUndefined()
    })
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(document.activeElement).toBe(downloadButton.element)
  })

  it('renders a user-activated fallback link when fetch fails with network/CORS error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    const adv = createMockExtrasAdv({ heard: ['bgm/summer'] })
    const wrapper = await mountExtras(adv)
    const downloadButton = wrapper.get('button[aria-label="下载 盛夏日常"]')

    await downloadButton.trigger('click')
    await vi.waitFor(() => {
      const status = wrapper.get('[role="status"]')
      expect(status.text()).toContain('无法直接下载该音频。')
      const link = status.get('a')
      expect(link.text()).toBe('打开音频文件')
      expect(link.attributes('href')).toBe('https://cdn.example.com/audio/summer.ogg')
      expect(link.attributes('download')).toBe('盛夏日常.ogg')
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    })

    // Disabling downloads invalidates the fallback link immediately
    adv.gameConfig.value = {
      ...adv.gameConfig.value,
      musicRoom: { allowDownload: false },
    }
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)

    // Re-enabling downloads does not resurrect the old fallback link; replacing src invalidates a new one too
    adv.gameConfig.value = {
      ...adv.gameConfig.value,
      musicRoom: { allowDownload: true },
    }
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)

    await wrapper.get('button[aria-label="下载 盛夏日常"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.get('[role="status"] a').attributes('href')).toBe('https://cdn.example.com/audio/summer.ogg')
    })

    adv.gameConfig.value = {
      ...adv.gameConfig.value,
      audio: {
        assets: {
          ...adv.gameConfig.value.audio!.assets,
          'bgm/summer': { kind: 'bgm', src: 'https://cdn.example.com/audio/summer-v2.ogg', title: '盛夏日常', mime: 'audio/ogg' },
        },
      },
    }
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('ignores stale in-flight download results after track source changes', async () => {
    let rejectFetch!: (reason: unknown) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((_resolve, reject) => {
      rejectFetch = reject
    })))
    const adv = createMockExtrasAdv({ heard: ['bgm/summer'] })
    const wrapper = await mountExtras(adv)
    const downloadButton = wrapper.get('button[aria-label="下载 盛夏日常"]')

    await downloadButton.trigger('click')
    await nextTick()
    expect(downloadButton.attributes('aria-disabled')).toBe('true')

    adv.gameConfig.value = {
      ...adv.gameConfig.value,
      audio: {
        assets: {
          ...adv.gameConfig.value.audio!.assets,
          'bgm/summer': { kind: 'bgm', src: 'https://cdn.example.com/audio/summer-v2.ogg', title: '盛夏日常', mime: 'audio/ogg' },
        },
      },
    }
    await nextTick()
    expect(downloadButton.attributes('aria-disabled')).toBeUndefined()

    rejectFetch(new TypeError('Failed to fetch'))
    await Promise.resolve()
    await nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('shows inline error status when a track download fails with HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('error', { status: 500 })))
    const wrapper = await mountExtras(createMockExtrasAdv({ heard: ['bgm/summer'] }))
    const downloadButton = wrapper.get('button[aria-label="下载 盛夏日常"]')

    await downloadButton.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.get('[role="status"]').text()).toBe('下载失败，请重试。')
      expect(downloadButton.attributes('aria-disabled')).toBeUndefined()
    })
  })

  it('handles prototype-key track IDs without spurious errors or disabled state', async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'audio/ogg' } }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proto-track')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const wrapper = await mountExtras(createMockExtrasAdv({
      heard: ['constructor', 'toString'],
      assets: {
        constructor: { kind: 'bgm', src: 'https://cdn.example.com/constructor.ogg', title: '构造曲', mime: 'audio/ogg' },
        toString: { kind: 'bgm', src: 'https://cdn.example.com/tostring.ogg', title: '字符串曲', mime: 'audio/ogg' },
      },
    }))

    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    const constructorBtn = wrapper.get('button[aria-label="下载 构造曲"]')
    const toStringBtn = wrapper.get('button[aria-label="下载 字符串曲"]')
    expect(constructorBtn.attributes('aria-disabled')).toBeUndefined()
    expect(toStringBtn.attributes('aria-disabled')).toBeUndefined()

    await constructorBtn.trigger('click')
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('https://cdn.example.com/constructor.ogg', { mode: 'cors' })
    })
  })

  it('respects room-level and per-track allowDownload settings', async () => {
    const wrapper = await mountExtras(createMockExtrasAdv({
      heard: ['bgm/summer', 'bgm/night'],
      musicRoom: {
        allowDownload: false,
        tracks: [
          { id: 'bgm/summer', allowDownload: true },
          { id: 'bgm/night' },
        ],
      },
    }))
    const items = wrapper.findAll('.adv-extras__entry')
    expect(items[0].find('button[aria-label="下载 盛夏日常"]').exists()).toBe(true)
    expect(items[1].find('button[aria-label="下载 夜风"]').exists()).toBe(false)
    expect(items[1].get('button').text()).toBe('播放')

    const wrapperOverride = await mountExtras(createMockExtrasAdv({
      heard: ['bgm/summer', 'bgm/night'],
      musicRoom: {
        tracks: [
          { id: 'bgm/summer', allowDownload: false },
          { id: 'bgm/night' },
        ],
      },
    }))
    const overrideItems = wrapperOverride.findAll('.adv-extras__entry')
    expect(overrideItems[0].find('button[aria-label="下载 盛夏日常"]').exists()).toBe(false)
    expect(overrideItems[1].find('button[aria-label="下载 夜风"]').exists()).toBe(true)
  })
})
