import type { InjectionKey, Ref } from 'vue'
import type { SkinId } from '../components/home/data/skin-ids'
import type { Story } from '../components/home/data/skins'
import { inject, onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue'
import { preloadSkin } from '../components/home/data/skin-components'
import { DEFAULT_SKIN, isSkin, SKIN_STORAGE_KEY, SKIN_TRANSITIONS } from '../components/home/data/skin-ids'
import { tramStory } from '../components/home/data/skins'
import { prefersReducedMotion } from './home'

/** Short fade used for reduced motion, and when a new pick interrupts a transition. */
const QUICK_ENTER = 220

export type SkinPhase = 'idle' | 'exit' | 'enter'

export interface HomeSkin {
  skin: Ref<SkinId>
  script: Ref<Story>
  failed: Ref<SkinId | undefined>
  vintage: Ref<boolean>
  /** False until hydration, while SSR markup still shows the default skin. */
  ready: Ref<boolean>
  /** Where a switch is: the old skin leaving, or the new one arriving. */
  phase: Ref<SkinPhase>
  /** The skin on its way in, while the old one exits. */
  incoming: Ref<SkinId | undefined>
  /** Length of the current phase, for CSS. */
  duration: Ref<number>
  set: (id: SkinId) => Promise<void>
  preload: (id: SkinId) => void
}

const key: InjectionKey<HomeSkin> = Symbol('home-skin')

/**
 * The landing page skin. SSR always renders the default; after hydration the page shows the
 * skin the head script picked, without a transition. Later switches play as a scene change:
 * the old skin's exit, then the new skin's entrance. `<html data-adv-skin>` is the single
 * source for skin CSS; `.adv-home[data-phase]` drives the transition.
 */
export function provideHomeSkin(): HomeSkin {
  const skin = ref<SkinId>(DEFAULT_SKIN)
  const script = shallowRef(tramStory)
  const failed = ref<SkinId>()
  const ready = ref(false)
  const phase = ref<SkinPhase>('idle')
  const incoming = ref<SkinId>()
  const duration = ref(0)
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Bumped by every pick, so a stale switch stops where it is. */
  let token = 0

  onMounted(() => {
    const picked = document.documentElement.dataset.advSkin
    if (isSkin(picked) && picked !== DEFAULT_SKIN) {
      void switchTo(picked, true)
    }
    else {
      document.documentElement.dataset.advSkin = DEFAULT_SKIN
      ready.value = true
    }
  })

  onBeforeUnmount(() => {
    token++
    clearTimeout(timer)
  })

  // Load the program alongside the three Vue components. Keep the old player intact
  // until the complete selection is ready, even if another pick wins the race.
  async function switchTo(id: SkinId, initial = false) {
    const mine = ++token
    clearTimeout(timer)
    failed.value = undefined
    const quick = initial || prefersReducedMotion() || phase.value !== 'idle'
    incoming.value = id
    duration.value = quick ? 0 : SKIN_TRANSITIONS[skin.value].exit
    phase.value = quick ? 'idle' : 'exit'
    const exited = quick ? undefined : new Promise(resolve => setTimeout(resolve, duration.value))
    try {
      const [story] = await Promise.all([preloadSkin(id), exited])
      if (mine !== token)
        return
      script.value = story
      skin.value = id
      if (!initial) {
        try {
          localStorage.setItem(SKIN_STORAGE_KEY, id)
        }
        catch {}
        duration.value = quick ? QUICK_ENTER : SKIN_TRANSITIONS[id].enter.duration
        phase.value = 'enter'
        timer = setTimeout(() => {
          phase.value = 'idle'
        }, duration.value)
      }
    }
    catch {
      if (mine === token) {
        failed.value = id
        phase.value = 'idle'
      }
    }
    finally {
      if (mine === token) {
        document.documentElement.dataset.advSkin = skin.value
        incoming.value = undefined
        ready.value = true
      }
    }
  }

  const set = (id: SkinId) => switchTo(id)
  const preload = (id: SkinId) => void preloadSkin(id).catch(() => {})
  const value = { skin, script, failed, vintage: ref(false), ready, phase, incoming, duration, set, preload }
  provide(key, value)
  return value
}

export function useHomeSkin(): HomeSkin {
  return inject(key)!
}
