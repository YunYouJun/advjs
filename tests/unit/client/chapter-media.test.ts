import type { AudioBackend } from '@advjs/audio'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createChapterMedia } from '../../../packages/client/runtime/chapter-media'

class Picture {
  static loads: Picture[] = []
  naturalWidth = 512
  naturalHeight = 512
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  released = vi.fn()
  private url = ''
  get src() {
    return this.url
  }

  set src(value: string) {
    if (!value) {
      this.released()
      return
    }
    this.url = value
    Picture.loads.push(this)
  }
}

function setup(budget: number) {
  vi.stubGlobal('Image', Picture)
  const release = vi.fn()
  const prefetch = vi.fn(async () => {})
  const backend = { prefetch, isUnlocked: () => true, claimPrefetch: () => ({ bytes: 1024, release }) } as unknown as AudioBackend
  const voice = { asset: { assetId: 'next', duration: 1, url: '/next.wav' }, backend }
  return { media: createChapterMedia(budget), voice, release, prefetch }
}

const pictureBytes = 512 * 512 * 4

afterEach(() => {
  vi.unstubAllGlobals()
  Picture.loads = []
})

describe('chapter media in the Vue game host', () => {
  it('does not cache a silent prefetch if audio locks while an image is decoding', async () => {
    const { media, voice, prefetch, release } = setup(10 * pictureBytes)
    const ready = media.background('bay')
    media.predict(voice)
    await Promise.resolve()
    voice.backend.isUnlocked = () => false
    Picture.loads[0]!.onload!()
    await ready
    await Promise.resolve()
    expect(prefetch).not.toHaveBeenCalled()
    expect(media.stats()).toMatchObject({ bytes: pictureBytes, reserved: 0, entries: 1 })
    voice.backend.isUnlocked = () => true
    media.predict(voice)
    await vi.waitFor(() => expect(media.stats().entries).toBe(2))
    expect(prefetch).toHaveBeenCalledOnce()
    media.dispose()
    expect(release).toHaveBeenCalledOnce()
  })

  it('defers voice work for the visible image, then rejects it if the real size fills the budget', async () => {
    const { media, voice, prefetch } = setup(pictureBytes)
    media.predict(voice)
    const ready = media.background('a')
    await Promise.resolve()
    expect(prefetch).not.toHaveBeenCalled()
    Picture.loads[0]!.onload!()
    await ready
    expect(media.stats()).toMatchObject({ skippedPredictions: 1, bytes: pictureBytes })
    expect(prefetch).not.toHaveBeenCalled()
    media.dispose()
    expect(Picture.loads[0]!.released).toHaveBeenCalledOnce()
  })

  it('shares a decode across requests and keeps the previous layer through a crossfade', async () => {
    const { media, voice, prefetch, release } = setup(32 * 1024 * 1024)
    const first = media.background('a')
    const repeat = media.background('a')
    media.predict(voice)
    expect(Picture.loads).toHaveLength(1)
    Picture.loads[0]!.onload!()
    await Promise.all([first, repeat])
    await vi.waitFor(() => expect(media.stats().bytes).toBe(pictureBytes + 1024))
    const swapping = media.background('b', 'a')
    Picture.loads[1]!.onload!()
    await swapping
    expect(media.stats().pinnedBytes).toBe(2 * pictureBytes)
    await media.background('b')
    expect(media.stats().pinnedBytes).toBe(pictureBytes)
    media.predict(voice)
    await media.background('a')
    expect(prefetch).toHaveBeenCalledOnce()
    expect(Picture.loads).toHaveLength(2)
    media.dispose()
    expect(media.stats()).toMatchObject({ entries: 0, pending: 0, bytes: 0, reserved: 0 })
    expect(release).toHaveBeenCalledOnce()
    expect(Picture.loads.every(image => image.released.mock.calls.length === 1)).toBe(true)
  })

  it('cancels stale images, retains the last good layer on failure and allows retry', async () => {
    const { media } = setup(pictureBytes)
    const first = media.background('a')
    Picture.loads[0]!.onload!()
    await first
    const next = media.background('b', 'a')
    await media.background('a')
    await next
    expect(Picture.loads[1]!.released).toHaveBeenCalledOnce()
    const failure = media.background('b', 'a')
    Picture.loads[2]!.onerror!()
    await expect(failure).rejects.toThrow('Unable to load scene image: b')
    expect(media.stats().pinnedBytes).toBe(pictureBytes)
    const retry = media.background('b', 'a')
    Picture.loads[3]!.onload!()
    await retry
    await media.background('b')
    expect(Picture.loads[0]!.released).toHaveBeenCalledOnce()
    media.dispose()
  })
})

it('does not delay a ready background behind a slow actor and holds voice predictions until both sizes are known', async () => {
  const { media, voice, prefetch } = setup(2 * pictureBytes)
  const actor = media.imageLayer()
  const other = media.imageLayer()
  const pending = actor.show('lin')
  const also = other.show('lin')
  const ready = media.background('library')
  media.predict(voice)
  expect(Picture.loads).toHaveLength(2)
  Picture.loads[1]!.onload!()
  await ready
  expect(media.stats().pending).toBe(1)
  expect(prefetch).not.toHaveBeenCalled()
  Picture.loads[0]!.onload!()
  expect(await pending).toBe(Picture.loads[0])
  expect(await also).toBe(Picture.loads[0])
  expect(prefetch).not.toHaveBeenCalled()
  expect(media.stats().pinnedBytes).toBe(2 * pictureBytes)
  actor.clear()
  expect(media.stats().pinnedBytes).toBe(2 * pictureBytes)
  other.clear()
  await vi.waitFor(() => expect(prefetch).toHaveBeenCalledOnce())
  expect(media.stats().pinnedBytes).toBe(pictureBytes)
  media.dispose()
})

it('settles only the matching transition and rejects no-longer-current portrait decodes', async () => {
  const { media } = setup(0)
  const layer = media.imageLayer()
  const portrait = layer.show('a')
  Picture.loads[0]!.onload!()
  await portrait
  const pending = layer.show('b', 'a')
  const replacement = layer.show('c', 'a')
  expect(await pending).toBeUndefined()
  await vi.waitFor(() => expect(Picture.loads).toHaveLength(3))
  Picture.loads[2]!.onload!()
  await replacement
  layer.settled('b')
  expect(media.stats().pinnedBytes).toBe(2 * pictureBytes)
  layer.settled('c')
  expect(media.stats().pinnedBytes).toBe(pictureBytes)
  expect(Picture.loads[0]!.released).toHaveBeenCalledOnce()
  layer.clear()
  expect(media.stats().entries).toBe(0)
  media.dispose()
})

it('shares a private Pixi texture, budgets its image and renderer surfaces, then destroys it once', async () => {
  const { media, prefetch, voice } = setup(2 * pictureBytes)
  const destroy = vi.fn()
  const create = vi.fn(() => ({ destroy }) as unknown as import('pixi.js').Texture)
  const a = media.textureLayer(create)
  const b = media.textureLayer(create)
  media.predict(voice)
  const x = a.show('https://example.test/actor.webp')
  const y = b.show('https://example.test/actor.webp')
  expect(Picture.loads).toHaveLength(1)
  expect(Picture.loads[0]).toHaveProperty('crossOrigin', 'anonymous')
  Picture.loads[0]!.onload!()
  expect(await x).toBe(await y)
  expect(create).toHaveBeenCalledOnce()
  expect(media.stats().pinnedBytes).toBe(2 * pictureBytes)
  expect(prefetch).not.toHaveBeenCalled()
  a.clear()
  expect(destroy).not.toHaveBeenCalled()
  b.clear()
  await vi.waitFor(() => expect(destroy).toHaveBeenCalledWith(true))
  media.dispose()
  expect(destroy).toHaveBeenCalledOnce()
  expect(Picture.loads[0]!.released).toHaveBeenCalledOnce()
})

it('releases a cancelled decode before it can create a stale GPU texture', async () => {
  const { media } = setup(pictureBytes)
  const create = vi.fn()
  const layer = media.textureLayer(create)
  const pending = layer.show('late')
  const decode = Promise.withResolvers<void>()
  const image = Object.assign(Picture.loads[0]!, { decode: () => decode.promise })
  image.onload!()
  layer.clear()
  expect(await pending).toBeUndefined()
  decode.resolve()
  await Promise.resolve()
  expect(create).not.toHaveBeenCalled()
  expect(image.released).toHaveBeenCalledOnce()
  media.dispose()
})
