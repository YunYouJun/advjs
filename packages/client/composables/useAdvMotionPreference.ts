import type { MotionPreference } from '../stores/settings/types'
import { useMediaQuery } from '@vueuse/core'
import { getActivePinia, piniaSymbol } from 'pinia'
import { computed, hasInjectionContext, inject } from 'vue'
import { useSettingsStore } from '../stores'

/** Resolve the game setting while always honoring the operating-system preference. */
export function useAdvMotionPreference() {
  const pinia = hasInjectionContext() ? inject(piniaSymbol, null) : getActivePinia()
  const settings = pinia ? useSettingsStore(pinia) : undefined
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  return computed<MotionPreference>(() => {
    if (prefersReducedMotion.value)
      return 'none'
    return settings?.storage.animation.motion ?? 'full'
  })
}
