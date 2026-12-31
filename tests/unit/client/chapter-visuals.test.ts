// @vitest-environment jsdom

import type { CompileDiagnostic } from '@advjs/core'
import type { App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, shallowRef } from 'vue'
import AdvBg from '../../../packages/client/components/scene/AdvBg.vue'
import AdvCg from '../../../packages/client/components/scene/AdvCg.vue'
import TachieCharacter from '../../../packages/client/components/tachie/TachieCharacter.vue'
import { createChapterMedia } from '../../../packages/client/runtime/chapter-media'

let context: ReturnType<typeof setup>
vi.mock('@advjs/client', async () => ({
  ...await import('../../../packages/client/utils/scene'),
  useAdvContext: () => ({ $adv: context }),
  useSettingsStore: () => ({ storage: { animation: { motion: 'full' } } }),
  useAppStore: () => ({ showBg: true }),
}))
vi.mock('../../../packages/client/composables/useAdvMotionPreference', () => ({
  useAdvMotionPreference: () => ({ value: 'none' }),
}))

const size = 64 * 128 * 4
const images: ImageRequest[] = []
class ImageRequest {
  naturalWidth = 64
  naturalHeight = 128
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  released = vi.fn()
  url = ''
  get src() {
    return this.url
  }

  set src(value: string) {
    if (!value) {
      this.released()
      return
    }
    this.url = value
    images.push(this)
  }
}

function setup() {
  const stage = reactive({ background: '', cg: '' })
  const actor = {
    id: 'lin',
    name: 'Lin',
    tachies: {
      default: { src: 'default.webp' },
      smile: { src: 'smile.webp' },
      blink: { src: 'sheet.webp', sprite: { frames: 2, frameWidth: 64, frameHeight: 128, fps: 12 } },
    },
  }
  const items = ['a', 'b', 'c'].map(id => ({ id, title: id, src: `${id}.webp` }))
  return {
    chapterMedia: createChapterMedia(size),
    store: { state: { stage } },
    resources: {
      backgroundCueRef: shallowRef<{ value: { url: string, transition: { name: string, duration: number } } }>(),
      cgCueRef: shallowRef(),
      charactersMap: new Map([[actor.id, actor]]),
    },
    gameConfig: shallowRef({ characters: [actor], gallery: { items }, scenes: items.map(item => ({ ...item, type: 'image' })) }),
    compileDiagnostics: shallowRef<CompileDiagnostic[]>([]),
  }
}

let app: App
let target: HTMLElement

async function tick(ms = 0) {
  await nextTick()
  await vi.advanceTimersByTimeAsync(ms)
  await nextTick()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('Image', ImageRequest)
  context = setup()
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(() => {
  app?.unmount()
  context.chapterMedia.dispose()
  target.remove()
  images.length = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('chapter media in mounted stage layers', () => {
  it('cancels a superseded background and retains the previous one through the transition', async () => {
    const stage = context.store.state.stage
    stage.background = 'a'
    app = createApp(AdvBg)
    app.mount(target)
    expect(images.map(item => item.url)).toEqual(['a.webp'])
    images[0].onload!()
    await tick(100)
    stage.background = 'b'
    await tick()
    stage.background = 'a'
    await tick()
    expect(images[1].released).toHaveBeenCalledOnce()
    expect(images).toHaveLength(2)
    expect(target.querySelector('.is-active')?.getAttribute('style')).toContain('a.webp')
    context.resources.backgroundCueRef.value = { value: { url: 'c', transition: { name: 'crossfade', duration: 200 } } }
    stage.background = 'c'
    await tick()
    images[2].onload!()
    await tick(50)
    expect(context.chapterMedia.stats().pinnedBytes).toBe(2 * size)
    expect(target.querySelector('.is-active')?.getAttribute('style')).toContain('c.webp')
    await tick(300)
    expect(images[0].released).toHaveBeenCalledOnce()
    expect(context.chapterMedia.stats().pinnedBytes).toBe(size)
    stage.background = ''
    await tick()
    expect(context.chapterMedia.stats().pinnedBytes).toBe(0)
  })

  it('keeps a new CG request alive when the previous hide finishes late', async () => {
    const stage = context.store.state.stage
    stage.cg = 'a'
    app = createApp(AdvCg)
    app.mount(target)
    images[0].onload!()
    await tick(100)
    expect(target.querySelector('img')?.getAttribute('src')).toBe('a.webp')
    stage.cg = 'b'
    await tick()
    stage.cg = ''
    await tick()
    expect(images[1].released).toHaveBeenCalledOnce()
    stage.cg = 'c'
    await tick(200)
    expect(images[2].released).not.toHaveBeenCalled()
    images[2].onload!()
    await tick(100)
    expect(target.querySelector('img')?.getAttribute('src')).toBe('c.webp')
    expect(context.chapterMedia.stats().pinnedBytes).toBe(size)
    stage.cg = ''
    await tick(200)
    expect(context.chapterMedia.stats().pinnedBytes).toBe(0)
  })

  it('checks sheets only on selection and falls back without retaining a rejected variant', async () => {
    const tachie = reactive({ status: 'blink' })
    app = createApp({ render: () => h(TachieCharacter, { characterId: 'lin', tachie, instant: true }) })
    app.mount(target)
    expect(images.map(item => item.url)).toEqual(['sheet.webp'])
    images[0].onload!()
    await tick()
    expect(context.compileDiagnostics.value.map(item => item.code)).toEqual(['ADV_RUNTIME_SPRITESHEET_DIMENSION_MISMATCH'])
    expect(images.map(item => item.url)).toEqual(['sheet.webp', 'default.webp'])
    images[1].onload!()
    await tick()
    expect(target.querySelector('img')?.getAttribute('src')).toBe('default.webp')
    expect(images[0].released).toHaveBeenCalledOnce()
    tachie.status = 'smile'
    await tick()
    expect(images[2].url).toBe('smile.webp')
    images[2].onerror!()
    await tick()
    expect(target.querySelector('img')?.getAttribute('src')).toBe('default.webp')
    expect(context.chapterMedia.stats().pinnedBytes).toBe(size)
    expect(images).toHaveLength(3)
  })
})
