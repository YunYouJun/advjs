import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useVrmStore } from '../../../editor/vrm/src/stores/vrm'

const setup = vi.hoisted(() => vi.fn())
vi.mock('../../../editor/vrm/src/setup', () => ({ setup }))

describe('local VRM model replacement', () => {
  const canvas = {} as HTMLCanvasElement
  const file = new File([], 'character.VRM')

  beforeEach(() => {
    setActivePinia(createPinia())
    setup.mockReset()
  })

  it('accepts an import even when the practice scene failed to start', async () => {
    const open = vi.fn().mockRejectedValueOnce(new Error('No sample')).mockResolvedValueOnce({ id: 'model' })
    setup.mockReturnValue({ open })
    const store = useVrmStore()
    store.mount(canvas)
    await Promise.resolve()
    expect(store.error).toBe('load')
    expect(store.stage).toBeUndefined()
    await store.open(file)
    expect(store.stage).toEqual({ id: 'model' })
    expect(store.fileName).toBe(file.name)
    expect(store.error).toBeUndefined()
  })

  it('keeps the previous scene and allows retrying the same file after an error', async () => {
    const open = vi.fn().mockResolvedValueOnce({ id: 'sample' }).mockResolvedValueOnce({ id: 'original' })
    setup.mockReturnValue({ open })
    const store = useVrmStore()
    store.mount(canvas)
    await Promise.resolve()
    await store.open(file)
    const original = store.stage
    await store.open(new File([], 'invalid.glb'))
    expect(store.error).toBe('format')
    expect(open).toHaveBeenCalledTimes(2)
    const next = new File([], 'next.vrm')
    open.mockRejectedValueOnce(new Error('Invalid VRM')).mockResolvedValueOnce({ id: 'next' })
    await store.open(next)
    expect(store.error).toBe('load')
    expect(store.stage).toBe(original)
    expect(store.fileName).toBe(file.name)
    await store.open(next)
    expect(store.stage).toEqual({ id: 'next' })
    expect(store.error).toBeUndefined()
  })

  it('ignores overlapping drops and stale completions after a remount', async () => {
    const pending = Promise.withResolvers<unknown>()
    const open = vi.fn().mockResolvedValueOnce({ id: 'sample' }).mockReturnValueOnce(pending.promise)
    const dispose = vi.fn()
    setup.mockReturnValueOnce({ open, dispose }).mockReturnValueOnce({ open: async () => ({ id: 'fresh' }) })
    const store = useVrmStore()
    store.mount(canvas)
    await Promise.resolve()
    const first = store.open(file)
    await store.open(file)
    expect(open).toHaveBeenCalledTimes(2)
    expect(store.loading).toBe(true)
    store.dispose()
    store.mount(canvas)
    pending.resolve({ id: 'stale' })
    await first
    expect(dispose).toHaveBeenCalledOnce()
    expect(store.stage).toEqual({ id: 'fresh' })
    expect(store.fileName).toBe('')
    expect(store.loading).toBe(false)
  })

  it('reports unavailable WebGL without attempting an import', async () => {
    setup.mockImplementation(() => {
      throw new Error('WebGL unavailable')
    })
    const store = useVrmStore()
    store.mount(canvas)
    await store.open(file)
    expect(store.error).toBe('webgl')
    expect(store.loading).toBe(false)
  })
})
