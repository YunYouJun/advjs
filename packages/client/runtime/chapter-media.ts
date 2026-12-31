import type { ChapterResource } from '@advjs/assets'
import type { AudioBackend, AudioResolvedAsset } from '@advjs/audio'
import type { Texture } from 'pixi.js'
import type { BrowserAudioBackend } from '../audio/browser'
import { createChapterCache } from '@advjs/assets'

interface VoiceRequest {
  backend: AudioBackend & Partial<Pick<BrowserAudioBackend, 'claimPrefetch'>>
  asset: AudioResolvedAsset
}

interface Visual {
  image?: HTMLImageElement
  texture?: Texture
}

type TextureFactory = (image: HTMLImageElement) => Texture

function visualRequest(key: string) {
  const separator = key.indexOf(':')
  const kind = key.slice(0, separator)
  if (kind === 'image' || kind === 'texture')
    return { kind, src: key.slice(separator + 1) }
}

function loadImage(src: string, signal: AbortSignal, texture?: TextureFactory): Promise<ChapterResource<Visual>> {
  // DOM images can also be read from file: exports and hosts without CORS.
  return new Promise((resolve, reject) => {
    const image = new Image()
    let gpu: Texture | undefined
    function detach() {
      image.onload = image.onerror = null
      signal.removeEventListener('abort', abort)
    }
    function release() {
      gpu?.destroy(true)
      // Removing src can leave a detached fallback tree in Blink's viewport listeners.
      image.src = ''
    }
    function abort() {
      detach()
      release()
      reject(signal.reason)
    }
    image.onload = async () => {
      try {
        await image.decode?.()
        if (signal.aborted)
          return
        detach()
        const bytes = image.naturalWidth * image.naturalHeight * 4
        if (!bytes)
          throw new Error(`Empty image: ${src}`)
        gpu = texture?.(image)
        // Reserve a second RGBA surface for the renderer. This is not a driver allocation counter.
        resolve({ value: { image, texture: gpu }, bytes: gpu ? bytes * 2 : bytes, release })
      }
      catch (error) {
        if (signal.aborted)
          return
        detach()
        release()
        reject(error)
      }
    }
    image.onerror = () => {
      detach()
      release()
      reject(new Error(`Unable to load scene image: ${src}`))
    }
    signal.addEventListener('abort', abort, { once: true })
    if (texture && /^(?:https?:)?\/\//i.test(src))
      image.crossOrigin = 'anonymous'
    image.src = src
  })
}

/** One scheduler per game. Each mounted layer retains its own transition pair. */
export function createChapterMedia(budget = 64 * 1024 * 1024) {
  const layers = new Map<symbol, string[]>()
  let textureFactory: TextureFactory | undefined
  let voice: VoiceRequest | undefined
  let closed = false
  let queued = false
  // Audio can suspend while we wait for the visible layers. Check again at
  // admission and dispatch so a no-op prefetch never becomes a cache hit.
  function voiceKey() {
    if (voice?.backend.isUnlocked())
      return `voice:${voice.asset.assetId}\0${voice.asset.url}`
  }
  const cache = createChapterCache<Visual>({
    budget,
    concurrency: 2,
    estimate(key) {
      const visual = visualRequest(key)
      if (visual)
        return 1920 * 1080 * (visual.kind === 'texture' ? 8 : 4)
      // Unknown-duration streams only warm the browser's own media cache.
      const duration = voice?.asset.duration
      return duration && duration > 0 && duration < 20 ? Math.ceil(duration * 48000 * 2 * 4) : 256 * 1024
    },
    async load(key, signal) {
      const visual = visualRequest(key)
      if (visual)
        return loadImage(visual.src, signal, visual.kind === 'texture' ? textureFactory : undefined)
      const request = voice
      if (!request?.backend.prefetch || voiceKey() !== key)
        throw new Error('Voice prediction superseded')
      await request.backend.prefetch(request.asset, signal)
      const decoded = request.backend.claimPrefetch?.(request.asset)
      return { value: {}, bytes: decoded?.bytes ?? 256 * 1024, release: decoded?.release }
    },
  })

  function schedule(onlyVoice = false) {
    if (closed)
      return
    const required = [...layers.values()].flat()
    const ready = required.every(key => cache.get(key))
    if (onlyVoice && !ready)
      return
    const next = voiceKey()
    // Only predict once the sizes of all visible layers are known.
    void cache.enter(required, next && ready ? [next] : [])
  }

  function queueVoice() {
    if (queued)
      return
    queued = true
    queueMicrotask(() => {
      queued = false
      schedule(true)
    })
  }

  function layer<K extends keyof Visual>(kind: K) {
    const owner = Symbol(kind)
    function clear() {
      if (layers.delete(owner))
        schedule()
    }

    async function show(src?: string, previous?: string): Promise<Visual[K] | undefined> {
      if (closed)
        return
      if (!src) {
        clear()
        return
      }
      const key = `${kind}:${src}`
      const demand = previous && previous !== src ? [key, `${kind}:${previous}`] : [key]
      layers.set(owner, demand)
      const loading = !cache.get(key)
      schedule()
      try {
        const asset = await cache.whenReady(key)
        if (layers.get(owner) === demand)
          return asset?.[kind]
      }
      catch (cause) {
        if (layers.get(owner) !== demand)
          return
        const retained = demand.filter(item => cache.get(item))
        if (retained.length)
          layers.set(owner, retained)
        else
          layers.delete(owner)
        schedule()
        throw cause
      }
      finally {
        if (loading && voice && layers.get(owner) === demand)
          queueVoice()
      }
    }
    function settled(src: string) {
      const demand = layers.get(owner)
      if (demand && demand.length > 1 && demand[0] === `${kind}:${src}`) {
        layers.set(owner, [demand[0]])
        schedule()
      }
    }
    // A hide can interrupt a replacement while the previous image is still fading out.
    function retain(src?: string) {
      const key = `${kind}:${src}`
      if (!src || !cache.get(key)) {
        clear()
        return
      }
      layers.set(owner, [key])
      schedule()
    }
    return { show, clear, settled, retain }
  }

  const background = layer('image')
  return {
    stats: cache.stats,
    async background(src?: string, previous?: string) {
      await background.show(src, previous)
    },
    backgroundSettled: background.settled,
    imageLayer: () => layer('image'),
    textureLayer(create: TextureFactory) {
      textureFactory ??= create
      return layer('texture')
    },
    predict(request?: VoiceRequest) {
      if (closed)
        return
      voice = request
      // A locale change and a fresh request in one tick shouldn't abort a shared load.
      queueVoice()
    },
    dispose() {
      closed = true
      voice = undefined
      layers.clear()
      cache.dispose()
    },
  }
}

export type ChapterMedia = ReturnType<typeof createChapterMedia>
