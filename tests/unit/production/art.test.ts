import { afterEach, expect, it, vi } from 'vitest'
import { createArtCache } from '../../../demo/star-letter/art'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('aborts late artwork, revokes every URL once and retries without caching failed decodes', async () => {
  vi.useFakeTimers()
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', async (_url: string, { signal }: RequestInit) => {
    signals.push(signal!)
    return new Response('image')
  })
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const created = vi.spyOn(URL, 'createObjectURL')
  let late!: () => void
  let attempts = 0
  const images: { src: string }[] = []
  vi.stubGlobal('Image', class {
    naturalWidth = 2
    naturalHeight = 2
    src = ''

    async decode() {
      images.push(this)
      const id = ++attempts
      if (id === 1)
        await new Promise<void>((resolve) => { late = resolve })
      if (id === 2)
        throw new Error('bad image')
    }
  })
  const cache = createArtCache(10)
  const pending = cache.enter(['a'])
  await vi.advanceTimersByTimeAsync(10)
  expect((await pending).failures.has('a')).toBe(true)
  expect(signals[0].aborted).toBe(true)
  expect(revoke).toHaveBeenCalledTimes(1)
  late()
  expect((await cache.enter(['a'])).failures.has('a')).toBe(true)
  expect(cache.get('a')).toBeUndefined()
  expect((await cache.enter(['a'])).failures.size).toBe(0)
  expect(cache.get('a')).toMatch(/^blob:/)
  cache.dispose()
  expect(images.map(image => image.src)).toEqual(['', '', ''])
  expect(revoke.mock.calls.map(args => args[0])).toEqual(created.mock.results.map(result => result.value))
})
